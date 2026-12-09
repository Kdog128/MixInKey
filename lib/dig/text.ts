/**
 * Text folding shared by Dig's dedupe, taste signals and ranking: lowercase,
 * no accents, "&" → "and", punctuation → single spaces. Pure.
 * Key export: `foldText`.
 */
export function foldText(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}
