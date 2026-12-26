// Baut die fertige Oberfläche aus dist in das Serverprogramm ein. Nützlich, wo Cloudflares eigener
// Datei-Upload nicht geht, zum Beispiel hinter einem Proxy, der den Zugangsschlüssel selbst einsetzt.
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { extname, join } from "node:path";

const types = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".webp": "image/webp", ".png": "image/png", ".woff2": "font/woff2", ".webmanifest": "application/manifest+json" };
const files = {};
for (const e of readdirSync("dist", { recursive: true, withFileTypes: true })) {
  if (!e.isFile() || e.name === "_headers") continue;
  const path = join(e.parentPath, e.name), type = types[extname(e.name)];
  if (!type) throw new Error(`Unbekannte Dateiart: ${path}`);
  files[path.slice("dist".length).replaceAll("\\", "/")] = { type, body: readFileSync(path).toString("base64") };
}
if (!files["/index.html"]) throw new Error("Erst bauen: npm run build");
const headers = Object.fromEntries(readFileSync("dist/_headers", "utf8").split("\n").filter((l) => /^\s+\S/.test(l)).map((l) => { const i = l.indexOf(":"); return [l.slice(0, i).trim(), l.slice(i + 1).trim()]; }));

const { assets: _, $schema: __, ...config } = JSON.parse(readFileSync("wrangler.jsonc", "utf8").replace(/^\s*\/\/.*$/gm, ""));
for (const db of config.d1_databases) db.migrations_dir = "../migrations";
mkdirSync(".embed", { recursive: true });
writeFileSync(".embed/site.json", JSON.stringify({ files, headers }));
writeFileSync(".embed/wrangler.json", JSON.stringify({ ...config, main: "index.ts" }, null, 2));
writeFileSync(".embed/index.ts", `import api, { type Env } from "../worker/index.ts";
import { site } from "../worker/site.ts";
import { files, headers } from "./site.json";
export default { fetch: (req: Request, env: Env) => new URL(req.url).pathname.startsWith("/api/") ? api.fetch(req, env) : site(files, headers, req) };
`);
