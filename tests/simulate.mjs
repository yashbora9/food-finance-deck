const base = process.env.BASE || "http://127.0.0.1:8787";
const key = process.env.PRESENTER_KEY || "local-presenter";

async function api(body) {
  const res = await fetch(base + "/api/live", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || res.status);
  return data;
}

const created = await api({ action: "create", key });
const code = created.code;
const devices = ["deviceaaa1", "devicebbb2", "deviceccc3"];
for (const deviceId of devices) {
  await api({ action: "join", code, deviceId, nick: deviceId.slice(-1) });
}
await api({
  action: "control", code, key, op: "open",
  question: { id: "poll-test", type: "poll", title: "Favourite dish?", options: [{ label: "Pasta" }, { label: "Pizza" }, { label: "Curry" }] }
});
await api({ action: "answer", code, deviceId: devices[0], value: 0 });
await api({ action: "answer", code, deviceId: devices[1], value: 1 });
await api({ action: "answer", code, deviceId: devices[2], value: 1 });
await api({ action: "answer", code, deviceId: devices[0], value: 2 });
const results = await api({ action: "results", code, key });
if (results.participants !== 3) throw new Error("participants " + results.participants);
if (results.results.counts[1] !== 2 || results.results.counts[2] !== 1) throw new Error("counts " + results.results.counts);
await api({
  action: "control", code, key, op: "open",
  question: { id: "words-test", type: "text", title: "What would you save for?" }
});
await api({ action: "answer", code, deviceId: devices[0], value: "a bike" });
let blocked = false;
try { await api({ action: "answer", code, deviceId: devices[1], value: "shit" }); }
catch { blocked = true; }
if (!blocked) throw new Error("filter missed");
const words = await api({ action: "results", code, key });
if (!words.results.words.length) throw new Error("no words");
console.log(JSON.stringify({ ok: true, code, counts: results.results.counts, words: words.results.words }, null, 2));
