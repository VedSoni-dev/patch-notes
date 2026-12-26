import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { api } from "./api.ts";
import { baseId, bundle, ERA } from "./compile.ts";

const root = fileURLToPath(new URL("..", import.meta.url));
const prod = process.env.NODE_ENV === "production";
const port = Number(process.env.PORT ?? 5190);
const mime: Record<string, string> = {
  ".html": "text/html", ".js": "text/javascript", ".css": "text/css",
  ".woff2": "font/woff2", ".woff": "font/woff", ".svg": "image/svg+xml",
};

type Next = (req: IncomingMessage, res: ServerResponse) => void;

const assets: Next = prod
  ? async (req, res) => {
      const path = normalize(new URL(req.url ?? "/", "http://x").pathname).replace(/^(\.\.[/\\])+/, "");
      const file = join(root, "dist", path === "/" ? "index.html" : path);
      try {
        const body = await readFile(file);
        res.setHeader("content-type", mime[extname(file)] ?? "application/octet-stream");
        res.end(body);
      } catch {
        res.statusCode = 404;
        res.end("not found");
      }
    }
  : (await (await import("vite")).createServer({ root, server: { middlewareMode: true } })).middlewares;

createServer(async (req, res) => {
  if (req.url?.startsWith("/api/")) return void api(req, res).catch((e) => (console.error(e), res.end()));
  if (req.url?.startsWith("/game.json")) {
    res.setHeader("content-type", "application/json");
    res.setHeader("cache-control", "no-store");
    try {
      res.end(JSON.stringify({ ...(await bundle()), base: await baseId(), era: ERA }));
    } catch (e) {
      res.statusCode = 500;
      res.end(JSON.stringify({ error: String(e) }));
    }
    return;
  }
  if (/^\/play(\?|$)/.test(req.url ?? "")) req.url = req.url!.replace("/play", "/play.html");
  assets(req, res);
}).listen(port, "127.0.0.1", () => console.log(`PATCH NOTES on http://127.0.0.1:${port}`));
