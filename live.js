(function(){
  const U = window.COPY.ui;
  const params = new URLSearchParams(location.search);
  const storedKey = sessionStorage.ffPresent || "";
  let key = params.get("present") || storedKey;
  if (params.get("present")) sessionStorage.ffPresent = key;
  const presenter = !!key;
  let code = sessionStorage.ffSession || "";
  let timer = 0;
  let lastQ = "";

  const bar = document.createElement("div");
  bar.id = "livebar";
  bar.innerHTML = '<span class="lp"></span><span class="lq"></span><button type="button" data-op="qr"></button><button type="button" data-op="open"></button><button type="button" data-op="close"></button><button type="button" data-op="reset"></button><button type="button" data-op="mod"></button><button type="button" data-op="new"></button>';
  document.body.appendChild(bar);

  const overlay = document.createElement("div");
  overlay.id = "qroverlay";
  overlay.hidden = true;
  overlay.innerHTML = '<div class="qrcard"><canvas id="qrcanvas" width="280" height="280"></canvas><p class="qrcode"></p><p class="qrurl"></p><button type="button" class="btn ghost qrclose"></button></div>';
  document.body.appendChild(overlay);

  const unlock = document.createElement("div");
  unlock.id = "unlock";
  unlock.hidden = true;
  unlock.innerHTML = '<form class="qrcard"><label></label><input type="password" autocomplete="off"><button class="btn" type="submit"></button></form>';
  document.body.appendChild(unlock);

  function $(s, r=document){ return r.querySelector(s); }
  function joinUrl(){ return location.origin + "/audience.html?s=" + code; }

  function drawQr(text){
    const canvas = $("#qrcanvas");
    if (!canvas || !window.qrcode) return;
    const qr = qrcode(0, "M");
    qr.addData(text);
    qr.make();
    const n = qr.getModuleCount();
    const ctx = canvas.getContext("2d");
    const size = canvas.width;
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, size, size);
    const cell = Math.floor((size - 16) / n);
    const off = Math.floor((size - cell * n) / 2);
    ctx.fillStyle = "#1F4D3A";
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) ctx.fillRect(off + c * cell, off + r * cell, cell, cell);
    document.querySelectorAll(".joinqr").forEach(cv => {
      cv.width = 280; cv.height = 280;
      cv.getContext("2d").drawImage(canvas, 0, 0);
    });
    document.querySelectorAll(".joincode").forEach(el => { el.textContent = code; });
    document.querySelectorAll(".joinurl").forEach(el => { el.textContent = joinUrl(); });
    $(".qrcode", overlay).textContent = code;
    $(".qrurl", overlay).textContent = joinUrl();
  }

  async function api(payload){
    const res = await fetch("/api/live", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || "Live room unavailable");
    return data;
  }

  function slideQuestion(){
    const i = window.__deck ? window.__deck.cur : 0;
    const s = window.COPY.slides[i];
    if (!s) return null;
    if (s.type === "poll") return { id: "poll-" + i, type: "poll", title: s.title, sub: s.sub, options: s.options };
    if (s.type === "words") return { id: "words-" + i, type: "text", title: s.title, sub: s.sub, placeholder: s.placeholder };
    if (s.type === "quiz") {
      const box = document.querySelector(".slide.active .quiz");
      const qi = box && box.dataset.qi != null ? +box.dataset.qi : 0;
      const q = s.qs[qi];
      if (!q) return null;
      return { id: "quiz-" + qi, type: "quiz", title: q.q, options: q.a.map(label => ({ label })), correct: q.c };
    }
    if (s.type === "price") {
      const on = document.querySelector(".slide.active .pdots button.on");
      const k = on ? +on.dataset.k : 0;
      const it = s.items[k];
      return { id: "price-" + k, type: "price", title: s.title + " — " + it.name, sub: s.sub, max: it.max, answer: it.price, item: it.name };
    }
    return null;
  }

  function paintResults(data){
    $(".lp", bar).textContent = (data.participants || 0) + " · " + code;
    const q = data.question;
    $(".lq", bar).textContent = q ? ((q.status === "open" ? U.live : U.closed) + " · " + q.title) : "";
    const slide = document.querySelector(".slide.active");
    if (!slide || !data.results) return;
    if (slide.classList.contains("t-poll") && data.results.counts) {
      const max = Math.max(1, ...data.results.counts);
      slide.querySelectorAll(".poll-opt").forEach((b, k) => {
        const n = data.results.counts[k] || 0;
        b.querySelector(".fill").style.width = (n / max * 100) + "%";
        b.querySelector(".pc").textContent = n;
        b.classList.toggle("lead", n === max && n > 0);
      });
      const total = slide.querySelector(".total");
      if (total) total.textContent = data.results.total + " phone answers · " + data.participants + " joined";
    }
    let wall = slide.querySelector(".livewall");
    if (!wall && (slide.classList.contains("t-words") || slide.classList.contains("t-quiz") || slide.classList.contains("t-price"))) {
      wall = document.createElement("div");
      wall.className = "livewall";
      slide.appendChild(wall);
    }
    if (!wall) return;
    if (slide.classList.contains("t-words")) {
      wall.innerHTML = (data.results.words || []).map(w => '<span class="wordchip"><b>' + escapeHtml(w.nick) + "</b> " + escapeHtml(w.text) + "</span>").join("") || "<p>Waiting for ideas…</p>";
    } else if (slide.classList.contains("t-quiz")) {
      const counts = data.results.counts || [];
      const board = (data.results.board || []).map(r => "<li><b>" + escapeHtml(r.nick) + "</b> · " + r.score + "</li>").join("");
      wall.innerHTML = "<p>" + (data.results.total || 0) + " answers</p><ol>" + board + "</ol><p>" + counts.map((n, i) => (i + 1) + ": " + n).join(" · ") + "</p>";
    } else if (slide.classList.contains("t-price")) {
      const c = data.results.closest;
      wall.innerHTML = c ? ("<p>" + U.closest + ": <b>" + escapeHtml(c.nick) + "</b> · €" + Number(c.value).toFixed(2) + "</p><p>" + (data.results.total || 0) + " guesses</p>") : "<p>Waiting for guesses…</p>";
    }
  }

  function escapeHtml(s){ return String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c])); }

  async function refresh(){
    if (!presenter || !code) return;
    try {
      const data = await api({ action: "results", code, key });
      paintResults(data);
      if (code) drawQr(joinUrl());
    } catch (e) {
      $(".lq", bar).textContent = e.message;
    }
  }

  async function ensureSession(fresh){
    if (!presenter) return;
    if (!fresh && code) {
      try { await api({ action: "results", code, key }); drawQr(joinUrl()); return; } catch (_) { code = ""; }
    }
    const data = await api({ action: "create", key });
    code = data.code;
    sessionStorage.ffSession = code;
    drawQr(joinUrl());
  }

  async function openCurrent(){
    const q = slideQuestion();
    if (!q || !code) return;
    await api({ action: "control", code, key, op: "open", question: q });
    refresh();
  }

  async function syncSlide(){
    if (!presenter || !window.__deck) return;
    const i = window.__deck.cur;
    const q = slideQuestion();
    const stamp = i + ":" + (q ? q.id : "none");
    if (stamp === lastQ) return;
    lastQ = stamp;
    try {
      await api({ action: "control", code, key, op: "slide", slide: i, clearQuestion: !q });
      if (q) await openCurrent();
      else refresh();
    } catch (e) { $(".lq", bar).textContent = e.message; }
  }

  function showQr(on){
    overlay.hidden = !on;
    if (on && code) drawQr(joinUrl());
  }

  bar.addEventListener("click", async e => {
    const op = e.target.closest("button") && e.target.closest("button").dataset.op;
    if (!op) return;
    try {
      if (op === "qr") showQr(overlay.hidden);
      if (!presenter) { unlock.hidden = false; return; }
      if (op === "open") await openCurrent();
      if (op === "close") await api({ action: "control", code, key, op: "close" });
      if (op === "reset") await api({ action: "control", code, key, op: "reset" });
      if (op === "mod") {
        const cur = await api({ action: "results", code, key });
        await api({ action: "control", code, key, op: "moderate", on: !cur.moderate });
      }
      if (op === "new") { await ensureSession(true); lastQ = ""; await syncSlide(); }
      refresh();
    } catch (err) { $(".lq", bar).textContent = err.message; }
  });
  $(".qrclose", overlay).textContent = U.hideQr;
  $(".qrclose", overlay).onclick = () => showQr(false);
  overlay.addEventListener("click", e => { if (e.target === overlay) showQr(false); });

  $("label", unlock).textContent = U.presenterKey;
  $("button", unlock).textContent = U.unlock;
  $("form", unlock).onsubmit = e => {
    e.preventDefault();
    key = $("input", unlock).value.trim();
    sessionStorage.ffPresent = key;
    unlock.hidden = true;
    boot();
  };

  document.addEventListener("keydown", e => {
    if (e.key === "q" || e.key === "Q") {
      if (e.target && (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA")) return;
      showQr(overlay.hidden);
    }
  });

  async function boot(){
    bar.hidden = false;
    $("[data-op=qr]", bar).textContent = U.showQr;
    $("[data-op=open]", bar).textContent = U.openQ;
    $("[data-op=close]", bar).textContent = U.closeQ;
    $("[data-op=reset]", bar).textContent = U.resetQ;
    $("[data-op=mod]", bar).textContent = U.moderation;
    $("[data-op=new]", bar).textContent = U.newSession;
    if (!presenter) {
      bar.classList.add("guest");
      return;
    }
    bar.classList.add("on");
    try {
      await ensureSession(false);
      await syncSlide();
      clearInterval(timer);
      timer = setInterval(() => { syncSlide(); refresh(); }, 1200);
    } catch (e) {
      $(".lq", bar).textContent = e.message;
      unlock.hidden = false;
    }
  }

  window.__live = { syncSlide, showQr, get code(){ return code; } };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
