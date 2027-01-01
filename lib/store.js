const TTL_MS = 8 * 60 * 60 * 1000;
const mem = globalThis.__ffLiveStore || (globalThis.__ffLiveStore = new Map());

function now() { return Date.now(); }

function expired(meta) {
  return !meta || !meta.createdAt || now() - meta.createdAt > TTL_MS;
}

function redisEnv() {
  const url = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;
  return url && token ? { url: url.replace(/\/$/, ""), token } : null;
}

async function redis(cmd) {
  const cfg = redisEnv();
  const res = await fetch(cfg.url, {
    method: "POST",
    headers: { Authorization: "Bearer " + cfg.token, "Content-Type": "application/json" },
    body: JSON.stringify(cmd)
  });
  if (!res.ok) throw new Error("redis " + res.status);
  const data = await res.json();
  if (data.error) throw new Error(data.error);
  return data.result;
}

async function blobApi() {
  return import("@vercel/blob");
}

async function blobRead(pathname) {
  const blob = await blobApi();
  try {
    if (typeof blob.get === "function") {
      const result = await blob.get(pathname, { access: "private", useCache: false });
      if (!result || result.statusCode !== 200 || !result.stream) return null;
      const text = await new Response(result.stream).text();
      try { return JSON.parse(text); } catch { return null; }
    }
    const meta = await blob.head(pathname);
    const token = process.env.BLOB_READ_WRITE_TOKEN;
    const res = await fetch(meta.url, { headers: token ? { Authorization: "Bearer " + token } : {} });
    if (!res.ok) return null;
    return await res.json();
  } catch (err) {
    if (err && (err.name === "BlobNotFoundError" || /not found/i.test(String(err.message || err)))) return null;
    throw err;
  }
}

async function blobWrite(pathname, value) {
  const { put } = await blobApi();
  await put(pathname, JSON.stringify(value), {
    access: "private",
    addRandomSuffix: false,
    allowOverwrite: true,
    contentType: "application/json",
    cacheControlMaxAge: 60
  });
}

async function blobList(prefix) {
  const { list } = await blobApi();
  const out = [];
  let cursor;
  do {
    const page = await list({ prefix, cursor, limit: 1000 });
    out.push(...(page.blobs || []));
    cursor = page.cursor;
  } while (cursor);
  return out;
}

async function blobDeletePrefix(prefix) {
  const { del } = await blobApi();
  const blobs = await blobList(prefix);
  if (blobs.length) await del(blobs.map(b => b.url));
}

function backend() {
  if (redisEnv()) return "redis";
  if (process.env.BLOB_READ_WRITE_TOKEN || process.env.BLOB_STORE_ID) return "blob";
  return "memory";
}

function memGet(code) {
  const row = mem.get(code);
  if (!row || expired(row.meta)) {
    mem.delete(code);
    return null;
  }
  return row;
}

function memEnsure(code) {
  let row = memGet(code);
  if (!row) {
    row = { meta: null, people: {}, answers: {} };
    mem.set(code, row);
  }
  return row;
}

export function storageKind() {
  return backend();
}

export async function getMeta(code) {
  const kind = backend();
  if (kind === "memory") {
    const row = memGet(code);
    return row ? row.meta : null;
  }
  if (kind === "redis") {
    const raw = await redis(["GET", "ff:" + code + ":meta"]);
    if (!raw) return null;
    const meta = typeof raw === "string" ? JSON.parse(raw) : raw;
    return expired(meta) ? null : meta;
  }
  const meta = await blobRead("ff/" + code + "/meta.json");
  return expired(meta) ? null : meta;
}

export async function putMeta(code, meta) {
  const kind = backend();
  if (kind === "memory") {
    const row = memEnsure(code);
    row.meta = meta;
    return;
  }
  if (kind === "redis") {
    await redis(["SET", "ff:" + code + ":meta", JSON.stringify(meta), "EX", 28800]);
    return;
  }
  await blobWrite("ff/" + code + "/meta.json", meta);
}

export async function putPerson(code, deviceId, person) {
  const kind = backend();
  if (kind === "memory") {
    memEnsure(code).people[deviceId] = person;
    return;
  }
  if (kind === "redis") {
    await redis(["HSET", "ff:" + code + ":people", deviceId, JSON.stringify(person)]);
    await redis(["EXPIRE", "ff:" + code + ":people", 28800]);
    return;
  }
  await blobWrite("ff/" + code + "/people/" + deviceId + ".json", person);
}

export async function listPeople(code) {
  const kind = backend();
  if (kind === "memory") {
    const row = memGet(code);
    return row ? Object.values(row.people) : [];
  }
  if (kind === "redis") {
    const raw = await redis(["HGETALL", "ff:" + code + ":people"]);
    if (!raw) return [];
    const vals = Array.isArray(raw) ? raw.filter((_, i) => i % 2 === 1) : Object.values(raw);
    return vals.map(v => (typeof v === "string" ? JSON.parse(v) : v));
  }
  const blobs = await blobList("ff/" + code + "/people/");
  const people = [];
  for (const b of blobs) {
    const row = await blobRead(b.pathname);
    if (row) people.push(row);
  }
  return people;
}

export async function putAnswer(code, qid, deviceId, answer) {
  const kind = backend();
  if (kind === "memory") {
    const row = memEnsure(code);
    row.answers[qid] = row.answers[qid] || {};
    row.answers[qid][deviceId] = answer;
    return;
  }
  if (kind === "redis") {
    await redis(["HSET", "ff:" + code + ":ans:" + qid, deviceId, JSON.stringify(answer)]);
    await redis(["EXPIRE", "ff:" + code + ":ans:" + qid, 28800]);
    return;
  }
  await blobWrite("ff/" + code + "/ans/" + qid + "/" + deviceId + ".json", answer);
}

export async function getAnswer(code, qid, deviceId) {
  const kind = backend();
  if (kind === "memory") {
    const row = memGet(code);
    return row && row.answers[qid] ? row.answers[qid][deviceId] || null : null;
  }
  if (kind === "redis") {
    const raw = await redis(["HGET", "ff:" + code + ":ans:" + qid, deviceId]);
    if (!raw) return null;
    return typeof raw === "string" ? JSON.parse(raw) : raw;
  }
  return blobRead("ff/" + code + "/ans/" + qid + "/" + deviceId + ".json");
}

export async function listAnswers(code, qid) {
  const kind = backend();
  if (kind === "memory") {
    const row = memGet(code);
    return row && row.answers[qid] ? Object.values(row.answers[qid]) : [];
  }
  if (kind === "redis") {
    const raw = await redis(["HGETALL", "ff:" + code + ":ans:" + qid]);
    if (!raw) return [];
    const vals = Array.isArray(raw) ? raw.filter((_, i) => i % 2 === 1) : Object.values(raw);
    return vals.map(v => (typeof v === "string" ? JSON.parse(v) : v));
  }
  const blobs = await blobList("ff/" + code + "/ans/" + qid + "/");
  const answers = [];
  for (const b of blobs) {
    const row = await blobRead(b.pathname);
    if (row) answers.push(row);
  }
  return answers;
}

export async function clearAnswers(code, qid) {
  const kind = backend();
  if (kind === "memory") {
    const row = memGet(code);
    if (row) delete row.answers[qid];
    return;
  }
  if (kind === "redis") {
    await redis(["DEL", "ff:" + code + ":ans:" + qid]);
    return;
  }
  await blobDeletePrefix("ff/" + code + "/ans/" + qid + "/");
}

export async function listAllAnswers(code, qids) {
  const out = {};
  for (const qid of qids) out[qid] = await listAnswers(code, qid);
  return out;
}
