import { isDemo } from "./api.ts";

// Merkt sich je Gerät, was schon gezeigt wurde. Im Entwurf nur bis zum Neuladen, damit man es wieder ansehen kann.
const memory = new Map<string, string[]>();
/** null, solange auf diesem Gerät noch nichts gemerkt ist. */
export function seenIds(key: string): string[] | null {
  if (!memory.has(key) && !isDemo) try { const x: unknown = JSON.parse(localStorage.getItem(key) ?? "null"); if (Array.isArray(x)) memory.set(key, x.map(String)); } catch { /* Speicher gesperrt */ }
  return memory.get(key) ?? null;
}
export function setSeen(key: string, ids: string[]) {
  memory.set(key, ids);
  if (!isDemo) try { localStorage.setItem(key, JSON.stringify(ids)); } catch { /* Dann gilt es nur bis zum Neuladen */ }
}
