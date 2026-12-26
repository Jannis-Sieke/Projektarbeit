import { expect, test } from "vitest";
import { site } from "../worker/site.ts";

test("Eingebaute Oberfläche: Dateien, Unterseiten, Schutzkopfzeilen", async () => {
  const files = { "/index.html": { type: "text/html", body: btoa("Start") }, "/assets/a-1.js": { type: "text/javascript", body: btoa("x") } };
  const get = (path: string, method = "GET") => site(files, { "X-Content-Type-Options": "nosniff" }, new Request(`https://club.test${path}`, { method }));
  for (const p of ["/", "/kasse", "/index.html"]) expect(await get(p).text()).toBe("Start");
  expect(["/fehlt.js", "/assets/b.js", "/.env"].map((p) => get(p).status)).toEqual([404, 404, 404]);
  expect(get("/", "POST").status).toBe(405);
  expect(await get("/", "HEAD").text()).toBe("");
  expect(get("/assets/a-1.js").headers.get("cache-control")).toContain("immutable");
  expect(["cache-control", "content-type", "x-content-type-options"].map((h) => get("/").headers.get(h))).toEqual(["no-cache", "text/html", "nosniff"]);
});
