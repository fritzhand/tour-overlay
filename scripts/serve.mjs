/* A tiny static server for the examples: node scripts/serve.mjs <dir> [port].
   Serves <dir> at / and the repo's dist/ at /dist/. Local use only. */
import { createServer } from "node:http";
import { existsSync, readFileSync, statSync } from "node:fs";
import { extname, join, normalize, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));
const dir = resolve(process.argv[2] || "examples/basic");
const port = Number(process.argv[3] || 5174);
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".json": "application/json", ".mp3": "audio/mpeg", ".svg": "image/svg+xml", ".map": "application/json" };

createServer((req, res) => {
  const url = new URL(req.url, "http://localhost");
  let path = decodeURIComponent(url.pathname);
  const base = path.startsWith("/dist/") ? ROOT : dir;
  let file = normalize(join(base, path));
  if (!file.startsWith(base)) return res.writeHead(403).end();
  if (existsSync(file) && statSync(file).isDirectory()) file = join(file, "index.html");
  if (!existsSync(file)) return res.writeHead(404).end("not found");
  res.writeHead(200, { "content-type": TYPES[extname(file)] || "application/octet-stream", "cache-control": "no-store" });
  res.end(readFileSync(file));
}).listen(port, "127.0.0.1", () => console.log(`serving ${dir} at http://localhost:${port}/`));
