import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { handleLive, nodeHandler } from "./lib/handler.js";

const root = path.dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.PORT || 8787);
const api = nodeHandler(handleLive);

const types = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon"
};

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost");
  if (url.pathname === "/api/live") return api(req, res);
  if (url.pathname === "/favicon.ico") { res.writeHead(204); res.end(); return; }
  let file = url.pathname === "/" ? "/index.html" : url.pathname;
  if (file.startsWith("/join")) file = "/audience.html";
  const full = path.normalize(path.join(root, file));
  if (!full.startsWith(root)) { res.writeHead(403); res.end("No"); return; }
  fs.readFile(full, (err, data) => {
    if (err) { res.writeHead(404); res.end("Not found"); return; }
    res.writeHead(200, { "Content-Type": types[path.extname(full)] || "application/octet-stream" });
    res.end(data);
  });
});

server.listen(port, "127.0.0.1", () => {
  console.log("Finance and Food live on http://127.0.0.1:" + port);
});
