/**
 * Text folding shared by Dig's dedupe, taste signals and ranking, the brief
 * cache key and the library match: lowercase, no Latin accents, "&" → "and",
 * punctuation → single spaces. Letters and digits of every script are kept
 * ("東京" and "大阪" stay apart), and recomposed after the accents go, so
 * Japanese kana keep their marks ("ガ" isn't "カ"). Pure.
 * Key export: `foldText`.
 */
export function foldText(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .normalize("NFC")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}
