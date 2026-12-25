// Erzeugt die PNG-Symbole aus public/icon.svg. Braucht Playwright.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright");
const svg = readFileSync("public/icon.svg", "utf8");
const b = await chromium.launch();
for (const n of [180, 192, 512]) {
  const p = await b.newPage({ viewport: { width: n, height: n } });
  await p.setContent(`<body style="margin:0">${svg.replace("<svg", `<svg style="display:block" width="${n}" height="${n}"`)}</body>`);
  await p.screenshot({ path: `public/icon-${n}.png` });
}
await b.close();
