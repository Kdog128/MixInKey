/**
 * CSV per RFC 4180, both ways. `toCsv(rows)` ends every record with CRLF
 * and quotes a field holding `"`, `,`, CR or LF, or leading/trailing spaces
 * (inner quotes doubled). `parseCsv(text)` reads quoted fields with commas,
 * quotes and line breaks, CRLF or LF records, and skips a leading
 * byte-order mark.
 *
 * Spreadsheet formula injection: a cell starting with `=`, `+`, `-`, `@`, a
 * tab or a CR gets a leading `'` so Excel, Numbers and Google Sheets show it
 * as text instead of running it (OWASP's advice); plain numbers ("-3",
 * "+4.5") are left alone. `parseCsv` keeps the `'`.
 *
 * No value imports and only erasable TypeScript, so Node runs it straight
 * from the source (the e2e tests import it with type stripping).
 *
 * Used by the set and buy-list CSV exports (`formats.ts`, `buy-list.ts`) and
 * the e2e tests. Key exports: `toCsv`, `parseCsv`.
 */

const FORMULA = /^[=+\-@\t\r]/;
const NUMBER = /^[+-]?(\d+\.?\d*|\.\d+)$/;
const NEEDS_QUOTES = /[",\r\n]|^\s|\s$/;

function field(value: string): string {
  const safe = FORMULA.test(value) && !NUMBER.test(value) ? `'${value}` : value;
  return NEEDS_QUOTES.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function toCsv(rows: readonly (readonly string[])[]): string {
  return rows.map((row) => `${row.map(field).join(",")}\r\n`).join("");
}

export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let value = "";
  let quoted = false;
  let fieldStart = true;
  for (let i = text.charCodeAt(0) === 0xfeff ? 1 : 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') value += c;
      else if (text[i + 1] === '"') value += text[i++];
      else quoted = false;
    } else if (c === '"' && fieldStart) {
      quoted = true;
      fieldStart = false;
    } else if (c === "," || c === "\n" || c === "\r") {
      row.push(value);
      value = "";
      fieldStart = true;
      if (c === ",") continue;
      if (c === "\r" && text[i + 1] === "\n") i++;
      rows.push(row);
      row = [];
    } else {
      value += c;
      fieldStart = false;
    }
  }
  if (!fieldStart || row.length > 0) rows.push([...row, value]);
  return rows;
}
