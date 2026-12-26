/** Kleiner Excel-Schreiber ohne Zusatzpaket: mehrere Blätter, Text, Zahlen, Euro-Beträge und Datum. */
export type Cell = string | number | null | { eur: number } | { date: string };
export interface Sheet { name: string; /** Spaltenbreiten in Zeichen. */ widths: number[]; /** Zeilennummern in fetter Schrift, ab 1. */ bold: number[]; /** Kopfzeile, die stehen bleibt und Filter bekommt. */ head: number; rows: Cell[][] }

// In XML verbotene Steuerzeichen fallen weg, sonst öffnet Excel die Datei nicht.
const esc = (t: string) => t.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const col = (i: number): string => (i < 26 ? "" : col(Math.floor(i / 26) - 1)) + String.fromCharCode(65 + (i % 26));

function cell(c: Cell, at: string, bold: boolean) {
  if (c === null || c === "") return "";
  // Text steht als reiner Text in der Datei. Ein "=" am Anfang wird so nie zur Formel.
  if (typeof c === "string") return `<c r="${at}" t="inlineStr" s="${bold ? 1 : 0}"><is><t xml:space="preserve">${esc(c)}</t></is></c>`;
  if (typeof c === "number") return `<c r="${at}" s="${bold ? 1 : 0}"><v>${c}</v></c>`;
  if ("eur" in c) return `<c r="${at}" s="${bold ? 4 : 2}"><v>${c.eur / 100}</v></c>`;
  return `<c r="${at}" s="3"><v>${Math.round((Date.parse(c.date) - Date.UTC(1899, 11, 30)) / 864e5)}</v></c>`;
}

function sheetXml({ widths, bold, head, rows }: Sheet) {
  const body = rows.map((r, y) => `<row r="${y + 1}">${r.map((c, x) => cell(c, `${col(x)}${y + 1}`, bold.includes(y + 1))).join("")}</row>`).join("");
  return `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="${head}" topLeftCell="A${head + 1}" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join("")}</cols><sheetData>${body}</sheetData><autoFilter ref="A${head}:${col(widths.length - 1)}${Math.max(head, rows.length)}"/></worksheet>`;
}

const table = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
const crc = (d: Uint8Array) => { let c = 0xffffffff; for (const b of d) c = table[(c ^ b) & 255]! ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };

/** Packt die Teile unkomprimiert in ein ZIP, mehr braucht das Format nicht. */
function zip(files: [string, string][]): Uint8Array<ArrayBuffer> {
  const enc = new TextEncoder(), parts: Uint8Array[] = [], index: Uint8Array[] = [];
  let at = 0;
  const bytes = (...f: [size: 2 | 4, value: number][]) => { const v = new DataView(new ArrayBuffer(f.reduce((n, [s]) => n + s, 0))); let o = 0; for (const [s, x] of f) { if (s === 2) v.setUint16(o, x, true); else v.setUint32(o, x, true); o += s; } return new Uint8Array(v.buffer); };
  for (const [name, text] of files) {
    const n = enc.encode(name), d = enc.encode(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n${text}`);
    const info: [2 | 4, number][] = [[2, 20], [2, 0], [2, 0], [2, 0], [2, 0x21], [4, crc(d)], [4, d.length], [4, d.length], [2, n.length], [2, 0]];
    parts.push(bytes([4, 0x04034b50], ...info), n, d);
    index.push(bytes([4, 0x02014b50], [2, 20], ...info, [2, 0], [2, 0], [2, 0], [4, 0], [4, at]), n);
    at += 30 + n.length + d.length;
  }
  const size = index.reduce((s, p) => s + p.length, 0);
  const all = [...parts, ...index, bytes([4, 0x06054b50], [2, 0], [2, 0], [2, files.length], [2, files.length], [4, size], [4, at], [2, 0])];
  const out = new Uint8Array(at + size + 22);
  let o = 0;
  for (const p of all) { out.set(p, o); o += p.length; }
  return out;
}

export function workbook(sheets: Sheet[]) {
  const main = "http://schemas.openxmlformats.org/spreadsheetml/2006/main", rel = "http://schemas.openxmlformats.org/officeDocument/2006/relationships", pkg = "http://schemas.openxmlformats.org/package/2006", type = "application/vnd.openxmlformats-officedocument.spreadsheetml";
  const font = (b: string) => `<font>${b}<sz val="11"/><name val="Calibri"/></font>`, xf = (num: number, f: number) => `<xf numFmtId="${num}" fontId="${f}" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1"/>`;
  return zip([
    ["[Content_Types].xml", `<Types xmlns="${pkg}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${type}.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="${type}.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="${type}.worksheet+xml"/>`).join("")}</Types>`],
    ["_rels/.rels", `<Relationships xmlns="${pkg}/relationships"><Relationship Id="rId1" Type="${rel}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ["xl/workbook.xml", `<workbook xmlns="${main}" xmlns:r="${rel}"><sheets>${sheets.map((s, i) => `<sheet name="${esc(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets></workbook>`],
    ["xl/_rels/workbook.xml.rels", `<Relationships xmlns="${pkg}/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${rel}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}<Relationship Id="rId${sheets.length + 1}" Type="${rel}/styles" Target="styles.xml"/></Relationships>`],
    ["xl/styles.xml", `<styleSheet xmlns="${main}"><numFmts count="2"><numFmt numFmtId="164" formatCode="#,##0.00\\ &quot;€&quot;"/><numFmt numFmtId="165" formatCode="dd\\.mm\\.yyyy"/></numFmts><fonts count="2">${font("")}${font("<b/>")}</fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="5">${xf(0, 0)}${xf(0, 1)}${xf(164, 0)}${xf(165, 0)}${xf(164, 1)}</cellXfs></styleSheet>`],
    ...sheets.map((s, i): [string, string] => [`xl/worksheets/sheet${i + 1}.xml`, sheetXml(s)]),
  ]);
}
