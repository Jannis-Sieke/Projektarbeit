/** Datei der Oberfläche, Inhalt als Base64. */
export type Files = Record<string, { type: string; body: string }>;

const decode = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

/** Liefert die eingebaute Oberfläche aus. Unbekannte Seiten zeigen die App, fehlende Dateien ergeben 404. */
export function site(files: Files, headers: Record<string, string>, req: Request): Response {
  if (req.method !== "GET" && req.method !== "HEAD") return new Response("Nicht erlaubt", { status: 405, headers });
  const { pathname } = new URL(req.url);
  const path = Object.hasOwn(files, pathname) ? pathname : /\.\w+$/.test(pathname) ? "" : "/index.html";
  const file = files[path];
  if (!file) return new Response("Nicht gefunden", { status: 404, headers });
  return new Response(req.method === "HEAD" ? null : decode(file.body), { headers: {
    ...headers, "content-type": file.type,
    // Dateien unter assets tragen eine Prüfsumme im Namen und ändern sich nie.
    "cache-control": path.startsWith("/assets/") ? "public, max-age=31536000, immutable" : "no-cache",
  } });
}
