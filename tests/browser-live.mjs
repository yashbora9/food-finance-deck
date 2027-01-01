import { chromium } from "playwright-core";

const base = "http://127.0.0.1:8787";
const browser = await chromium.launch({ executablePath: "/usr/bin/google-chrome", headless: true, args: ["--no-sandbox"] });
const errors = [];

const presenter = await browser.newPage({ viewport: { width: 1280, height: 800 } });
presenter.on("pageerror", e => errors.push("presenter " + e));
presenter.on("console", m => { if (m.type() === "error") errors.push("presenter console " + m.text()); });
await presenter.goto(base + "/?present=local-presenter", { waitUntil: "networkidle" });
await presenter.waitForFunction(() => window.__live && window.__live.code, null, { timeout: 8000 });
const code = await presenter.evaluate(() => window.__live.code);
await presenter.evaluate(() => window.__deck.go(1));
await presenter.waitForTimeout(1500);
const qr = await presenter.evaluate(() => {
  const c = document.querySelector(".joinqr");
  const ctx = c.getContext("2d");
  const data = ctx.getImageData(0, 0, c.width, c.height).data;
  let dark = 0;
  for (let i = 0; i < data.length; i += 4) if (data[i] < 80) dark++;
  return { dark, code: document.querySelector(".joincode")?.textContent, url: document.querySelector(".joinurl")?.textContent };
});

async function phone(nick, choice) {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  page.on("pageerror", e => errors.push(nick + " " + e));
  page.on("console", m => { if (m.type() === "error") errors.push(nick + " console " + m.text()); });
  await page.goto(base + "/audience.html?s=" + code, { waitUntil: "networkidle" });
  await page.fill("#nick", nick);
  await page.click("#go");
  await page.waitForSelector("#play:not([hidden])");
  return page;
}

// open dish poll
await presenter.evaluate(() => window.__deck.go(2));
await presenter.waitForTimeout(1600);
const phones = [];
for (const [nick, idx] of [["Mina", 0], ["Omar", 2], ["Lea", 2]]) {
  const page = await phone(nick);
  await page.waitForSelector("button.opt", { timeout: 8000 });
  await page.locator("button.opt").nth(idx).click();
  await page.waitForTimeout(400);
  phones.push(page);
}
await presenter.waitForTimeout(1800);
const poll = await presenter.evaluate(() => [...document.querySelectorAll(".slide.active .pc")].map(n => n.textContent));
const joined = await presenter.evaluate(() => document.querySelector("#livebar .lp")?.textContent);

// change answer
await phones[0].locator("button.opt").nth(1).click();
await presenter.waitForTimeout(1800);
const poll2 = await presenter.evaluate(() => [...document.querySelectorAll(".slide.active .pc")].map(n => n.textContent));

console.log(JSON.stringify({ code, qr, poll, poll2, joined, errors }, null, 2));
await browser.close();
if (errors.length) process.exit(1);
if (qr.dark < 50) process.exit(2);
