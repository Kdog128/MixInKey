/**
 * A small streaming XML tag scanner: enough XML for Rekordbox's
 * `rekordbox.xml` (elements and attributes; text content, processing
 * instructions, comments, CDATA and a DOCTYPE are skipped). It reports each
 * tag to callbacks instead of building a tree, so a 10 000-track collection
 * with its cue points doesn't become a million DOM nodes, and it runs the
 * same in the browser, in Node (Vitest) and on the server — no DOMParser.
 *
 * Checks well-formedness of the tags it sees (every close matches its open,
 * nothing left open, one root) and throws `XmlError` with the line otherwise.
 * Attribute values are entity-decoded (`&amp;`, `&lt;`, `&gt;`, `&quot;`,
 * `&apos;`, `&#…;`, `&#x…;`).
 *
 * `escapeXml` is the writing side: attribute-safe text for `serialize.ts`
 * and the export's HTML buy list.
 *
 * Used by `lib/rekordbox/parse.ts`, `lib/rekordbox/serialize.ts` and
 * `lib/export/`. Key exports: `scanXml`, `decodeEntities`, `escapeXml`,
 * `XmlError`, `XmlHandlers`.
 */

export class XmlError extends Error {
  constructor(message: string, readonly line: number) {
    super(`${message} (line ${line})`);
    this.name = "XmlError";
  }
}

export interface XmlHandlers {
  open: (name: string, attributes: Record<string, string>, selfClosing: boolean) => void;
  close?: (name: string) => void;
}

const NAMED: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

export function decodeEntities(value: string): string {
  if (!value.includes("&")) return value;
  return value.replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z]+);/gi, (whole, body: string) => {
    if (body[0] !== "#") return NAMED[body.toLowerCase()] ?? whole;
    const code = body[1] === "x" || body[1] === "X" ? Number.parseInt(body.slice(2), 16) : Number.parseInt(body.slice(1), 10);
    return Number.isFinite(code) && code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
  });
}

const ESCAPES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;", "\t": "&#9;", "\n": "&#10;", "\r": "&#13;" };

/**
 * Text safe inside a quoted attribute (and element content): `& < > " '` as
 * entities; tab, LF and CR as character references, so attribute-value
 * normalisation doesn't turn them into spaces; characters XML 1.0 forbids
 * (C0 controls, lone surrogates, U+FFFE/U+FFFF) removed.
 */
export function escapeXml(value: string): string {
  return value.replace(/[&<>"'\t\n\r]|[\uD800-\uDBFF][\uDC00-\uDFFF]|[\x00-\x08\x0B\x0C\x0E-\x1F\uD800-\uDFFF\uFFFE\uFFFF]/g, (c) =>
    c.length === 2 ? c : (ESCAPES[c] ?? "")
  );
}

/** One token: a tag (open/close/self-closing) or something to skip. Attribute values may hold ">" when quoted. */
const TOKEN =
  /<(\/?)([A-Za-z_][\w.:-]*)((?:\s+[^\s=/>]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|<\?[\s\S]*?\?>|<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<!DOCTYPE(?:[^>[]|\[[\s\S]*?\])*>/g;
const ATTRIBUTE = /([^\s=/>]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;

export function scanXml(text: string, handlers: XmlHandlers): void {
  const stack: string[] = [];
  let roots = 0;
  let last = 0;
  const lineAt = (index: number) => text.slice(0, index).split("\n").length;
  TOKEN.lastIndex = 0;
  for (let match = TOKEN.exec(text); match; match = TOKEN.exec(text)) {
    if (text.slice(last, match.index).includes("<")) throw new XmlError("Malformed tag", lineAt(text.indexOf("<", last)));
    last = TOKEN.lastIndex;
    const [, closing, name, rawAttributes, selfClosing] = match;
    if (!name) continue;
    if (closing) {
      if (rawAttributes.trim() || selfClosing) throw new XmlError(`Malformed closing tag </${name}>`, lineAt(match.index));
      const open = stack.pop();
      if (open !== name) throw new XmlError(open ? `</${name}> closes <${open}>` : `</${name}> has no opening tag`, lineAt(match.index));
      handlers.close?.(name);
      continue;
    }
    if (stack.length === 0 && ++roots > 1) throw new XmlError("More than one root element", lineAt(match.index));
    const attributes: Record<string, string> = {};
    ATTRIBUTE.lastIndex = 0;
    for (let a = ATTRIBUTE.exec(rawAttributes); a; a = ATTRIBUTE.exec(rawAttributes)) attributes[a[1]] = decodeEntities(a[2] ?? a[3] ?? "");
    handlers.open(name, attributes, Boolean(selfClosing));
    if (selfClosing) handlers.close?.(name);
    else stack.push(name);
  }
  if (text.slice(last).includes("<")) throw new XmlError("Malformed tag", lineAt(text.indexOf("<", last)));
  if (stack.length > 0) throw new XmlError(`<${stack[stack.length - 1]}> is never closed`, lineAt(text.length));
  if (roots === 0) throw new XmlError("No XML elements", 1);
}
