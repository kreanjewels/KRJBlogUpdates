// Runs the web app locally: `node serve.mjs`, then open http://localhost:8080
import "./build.mjs";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { join, extname } from "node:path";
import { fileURLToPath } from "node:url";

const dist = fileURLToPath(new URL("./dist/", import.meta.url));
const types = { ".html": "text/html", ".css": "text/css", ".js": "text/javascript", ".json": "application/json", ".svg": "image/svg+xml", ".webmanifest": "application/manifest+json" };
const port = Number(process.env.PORT) || 8080;

createServer(async (req, res) => {
  const name = new URL(req.url, "http://localhost").pathname.slice(1) || "index.html";
  // Only flat files inside dist/ exist, so anything with a path separator is rejected.
  try {
    if (!/^[\w.-]+$/.test(name) || name.startsWith(".")) throw new Error("bad path");
    const body = await readFile(join(dist, name));
    res.writeHead(200, { "content-type": (types[extname(name)] || "application/octet-stream") + "; charset=utf-8" }).end(body);
  } catch {
    res.writeHead(404).end("Not found");
  }
}).listen(port, "127.0.0.1", () => console.log(`http://localhost:${port}`));
