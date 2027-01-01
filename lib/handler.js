import { cleanNick, moderateText, cleanText } from "./filter.js";
import {
  storageKind, getMeta, putMeta, putPerson, listPeople,
  putAnswer, getAnswer, listAnswers, clearAnswers
} from "./store.js";

const CODE_ALPH = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" }
  });
}

function presenterKey() {
  return process.env.PRESENTER_KEY || "local-presenter";
}

function isPresenter(key) {
  return !!key && key === presenterKey();
}

function makeCode() {
  let s = "";
  for (let i = 0; i < 4; i++) s += CODE_ALPH[Math.floor(Math.random() * CODE_ALPH.length)];
  return s;
}

function publicQuestion(q) {
  if (!q) return null;
  return {
    id: q.id,
    type: q.type,
    title: q.title,
    sub: q.sub || "",
    options: q.options || [],
    max: q.max,
    placeholder: q.placeholder || "",
    status: q.status || "open",
    item: q.item || null
  };
}

async function readBody(req) {
  if (req && typeof req.json === "function") {
    try { return await req.json(); } catch { return {}; }
  }
  if (req && req.body && typeof req.body === "object" && !Buffer.isBuffer(req.body) && !req.body.getReader) return req.body;
  return {};
}

function deviceOk(id) {
  return typeof id === "string" && /^[A-Za-z0-9_-]{8,64}$/.test(id);
}

async function sessionOr404(code) {
  const meta = await getMeta(String(code || "").toUpperCase());
  if (!meta) return null;
  return meta;
}

function tally(question, answers, people) {
  const nick = Object.fromEntries(people.map(p => [p.deviceId, p.nick || "Guest"]));
  if (!question) return { count: answers.length };
  if (question.type === "poll" || question.type === "quiz") {
    const counts = (question.options || []).map(() => 0);
    answers.forEach(a => { if (counts[a.value] != null) counts[a.value]++; });
    const board = [];
    if (question.type === "quiz") {
      const scores = {};
      answers.forEach(a => {
        const name = nick[a.deviceId] || "Guest";
        scores[a.deviceId] = scores[a.deviceId] || { nick: name, score: 0 };
      });
      // score is computed by caller across quiz questions when requested
    }
    return { counts, total: answers.length, board };
  }
  if (question.type === "price") {
    const guesses = answers.map(a => ({
      nick: nick[a.deviceId] || "Guest",
      value: Number(a.value)
    })).filter(g => Number.isFinite(g.value));
    let closest = null;
    if (question.answer != null && guesses.length) {
      closest = guesses.slice().sort((a, b) => Math.abs(a.value - question.answer) - Math.abs(b.value - question.answer))[0];
    }
    return { guesses, total: guesses.length, closest, answer: question.reveal ? question.answer : null };
  }
  if (question.type === "text") {
    const words = answers.filter(a => a.value).map(a => ({
      nick: nick[a.deviceId] || "Guest",
      text: a.value
    }));
    return { words, total: words.length };
  }
  return { total: answers.length };
}

async function quizBoard(meta, people) {
  const nick = Object.fromEntries(people.map(p => [p.deviceId, p.nick || "Guest"]));
  const scores = {};
  for (const q of meta.quiz || []) {
    const answers = await listAnswers(meta.code, q.id);
    answers.forEach(a => {
      scores[a.deviceId] = scores[a.deviceId] || { nick: nick[a.deviceId] || "Guest", score: 0 };
      if (a.value === q.correct) scores[a.deviceId].score++;
    });
  }
  return Object.values(scores).sort((a, b) => b.score - a.score || a.nick.localeCompare(b.nick)).slice(0, 12);
}

export async function handleLive(req) {
  const url = new URL(req.url, "http://local");
  const body = req.method === "GET" ? Object.fromEntries(url.searchParams) : await readBody(req);
  const action = body.action || url.searchParams.get("action") || "ping";

  if (action === "ping") {
    return json({ ok: true, storage: storageKind() });
  }

  if (action === "create") {
    if (!isPresenter(body.key)) return json({ error: "Presenter key needed" }, 401);
    let code = makeCode();
    for (let i = 0; i < 8 && await getMeta(code); i++) code = makeCode();
    const meta = {
      code,
      createdAt: Date.now(),
      question: null,
      quiz: [],
      moderate: true,
      slide: 0
    };
    await putMeta(code, meta);
    return json({ ok: true, code, storage: storageKind(), expiresInHours: 8 });
  }

  const code = String(body.code || "").toUpperCase();
  const meta = await sessionOr404(code);
  if (!meta && action !== "create") return json({ error: "Session not found or expired" }, 404);

  if (action === "join") {
    if (!deviceOk(body.deviceId)) return json({ error: "Bad device" }, 400);
    const nick = cleanNick(body.nick) || "Guest";
    await putPerson(code, body.deviceId, { deviceId: body.deviceId, nick, joinedAt: Date.now() });
    const people = await listPeople(code);
    return json({ ok: true, nick, participants: people.length, question: publicQuestion(meta.question) });
  }

  if (action === "state") {
    const people = await listPeople(code);
    const q = meta.question;
    let mine = null;
    if (q && deviceOk(body.deviceId)) mine = await getAnswer(code, q.id, body.deviceId);
    return json({
      ok: true,
      code,
      participants: people.length,
      question: publicQuestion(q),
      mine: mine ? mine.value : null,
      moderate: !!meta.moderate
    });
  }

  if (action === "answer") {
    if (!deviceOk(body.deviceId)) return json({ error: "Bad device" }, 400);
    const q = meta.question;
    if (!q || q.status !== "open") return json({ error: "Question is closed" }, 409);
    const people = await listPeople(code);
    if (!people.find(p => p.deviceId === body.deviceId)) {
      await putPerson(code, body.deviceId, { deviceId: body.deviceId, nick: cleanNick(body.nick) || "Guest", joinedAt: Date.now() });
    }
    let value = body.value;
    if (q.type === "poll" || q.type === "quiz") {
      value = Number(value);
      if (!Number.isInteger(value) || value < 0 || value >= (q.options || []).length) return json({ error: "Bad choice" }, 400);
    } else if (q.type === "price") {
      value = Math.round(Number(value) * 10) / 10;
      if (!Number.isFinite(value) || value < 0 || value > (q.max || 100)) return json({ error: "Bad guess" }, 400);
    } else if (q.type === "text") {
      const mod = moderateText(value, meta.moderate !== false);
      if (mod.blocked) return json({ error: "Please try a kinder word" }, 400);
      if (!mod.text) return json({ error: "Write a short idea" }, 400);
      value = mod.text;
    } else {
      return json({ error: "Unknown question" }, 400);
    }
    await putAnswer(code, q.id, body.deviceId, { deviceId: body.deviceId, value, at: Date.now() });
    return json({ ok: true, value });
  }

  if (action === "results" || action === "control") {
    if (!isPresenter(body.key)) return json({ error: "Presenter key needed" }, 401);
  }

  if (action === "control") {
    const op = body.op;
    if (op === "open") {
      const q = body.question || {};
      if (!q.id || !q.type) return json({ error: "Question needed" }, 400);
      meta.question = {
        id: cleanText(q.id, 40),
        type: q.type,
        title: cleanText(q.title, 140),
        sub: cleanText(q.sub || "", 180),
        options: Array.isArray(q.options) ? q.options.slice(0, 8).map(o => ({ e: cleanText(o.e || "", 8), label: cleanText(o.label || o, 60) })) : [],
        max: q.max,
        placeholder: cleanText(q.placeholder || "", 60),
        status: "open",
        answer: q.answer,
        correct: q.correct,
        reveal: false,
        item: q.item || null
      };
      if (q.type === "quiz") {
        meta.quiz = meta.quiz || [];
        if (!meta.quiz.find(x => x.id === meta.question.id)) meta.quiz.push({ id: meta.question.id, correct: q.correct });
      }
    } else if (op === "close") {
      if (meta.question) meta.question.status = "closed";
    } else if (op === "reveal") {
      if (meta.question) { meta.question.status = "closed"; meta.question.reveal = true; }
    } else if (op === "reset") {
      if (meta.question) await clearAnswers(code, meta.question.id);
    } else if (op === "moderate") {
      meta.moderate = !!body.on;
    } else if (op === "slide") {
      meta.slide = Number(body.slide) || 0;
      if (body.clearQuestion) meta.question = null;
    } else {
      return json({ error: "Unknown control" }, 400);
    }
    await putMeta(code, meta);
  }

  if (action === "results" || action === "control") {
    const people = await listPeople(code);
    const q = meta.question;
    const answers = q ? await listAnswers(code, q.id) : [];
    const results = tally(q, answers, people);
    if (q && q.type === "quiz") results.board = await quizBoard(meta, people);
    return json({
      ok: true,
      code,
      participants: people.length,
      question: q ? { ...publicQuestion(q), reveal: !!q.reveal, correct: q.type === "quiz" ? q.correct : undefined } : null,
      results,
      moderate: !!meta.moderate,
      storage: storageKind()
    });
  }

  return json({ error: "Unknown action" }, 400);
}

export function nodeHandler(handler) {
  return async (req, res) => {
    const host = req.headers.host || "localhost";
    const url = "http://" + host + req.url;
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const raw = Buffer.concat(chunks).toString("utf8");
    let body;
    try { body = raw ? JSON.parse(raw) : {}; } catch { body = {}; }
    const request = new Request(url, {
      method: req.method,
      headers: req.headers,
      body: req.method === "GET" || req.method === "HEAD" ? undefined : JSON.stringify(body)
    });
    const response = await handler(request);
    res.statusCode = response.status;
    response.headers.forEach((v, k) => res.setHeader(k, v));
    res.end(await response.text());
  };
}
