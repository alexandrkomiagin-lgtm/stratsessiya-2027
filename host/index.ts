// Раздаёт три лендинга: какой именно, решает адрес (stratsession1, 2, 3). Без адреса из списка: ?site=1..3 или /1/, /2/, /3/
import { readdirSync, statSync } from "fs";
const T: Record<string, string> = { html: "text/html; charset=utf-8", js: "text/javascript; charset=utf-8", jpg: "image/jpeg", webp: "image/webp", avif: "image/avif", woff2: "font/woff2", svg: "image/svg+xml", txt: "text/plain; charset=utf-8" };
type F = { raw: Uint8Array; gz?: Uint8Array; type: string; tag: string; ext: string };
const files = new Map<string, F>();
async function load(dir: string, key: string) {
  for (const n of readdirSync(dir)) {
    const p = dir + "/" + n;
    if (statSync(p).isDirectory()) { await load(p, key + "/" + n); continue; }
    const ext = n.split(".").pop()!, raw = new Uint8Array(await Bun.file(p).arrayBuffer());
    files.set(key + "/" + n, { raw, gz: ["html", "js", "svg", "txt"].includes(ext) ? Bun.gzipSync(raw, { level: 9 }) : undefined, type: T[ext] || "application/octet-stream", tag: `"${Bun.hash(raw).toString(36)}"`, ext });
  }
}
for (const s of ["1", "2", "3"]) await load(import.meta.dir + "/s" + s, s);
Bun.serve({ port: +(process.env.PORT || 3000), fetch(req) {
  const u = new URL(req.url), host = (req.headers.get("x-forwarded-host") || req.headers.get("host") || "").toLowerCase();
  if (u.pathname === "/health") return new Response("ok");
  let path = decodeURIComponent(u.pathname), site = host.match(/^stratsession([123])\./)?.[1];
  if (!site) { const m = path.match(/^\/([123])(\/.*)?$/); if (m && !m[2]) return new Response(null, { status: 302, headers: { Location: path + "/" + u.search } }); site = m ? m[1] : "3"; if (m) path = m[2]; }
  if (path.endsWith("/")) path += "index.html";
  const f = files.get(site + path);
  if (!f) return new Response(null, { status: 302, headers: { Location: "/" } });
  const h: Record<string, string> = { "Content-Type": f.type, ETag: f.tag, "Cache-Control": f.ext === "html" || f.ext === "js" ? "no-cache" : "public, max-age=86400", Vary: "Accept-Encoding", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "strict-origin-when-cross-origin" };
  if (req.headers.get("if-none-match")?.replace(/^W\//, "") === f.tag) return new Response(null, { status: 304, headers: h });
  if (f.gz && /gzip/.test(req.headers.get("accept-encoding") || "")) return new Response(req.method === "HEAD" ? null : f.gz, { headers: { ...h, "Content-Encoding": "gzip" } });
  return new Response(req.method === "HEAD" ? null : f.raw, { headers: h });
} });
console.log("Сайтов загружено:", files.size, "файлов");
