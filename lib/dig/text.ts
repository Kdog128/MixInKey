/**
 * Text folding shared by Dig's dedupe, taste signals, ranking and Festival
 * Match: lowercase, no Latin accents, "&" → "and", punctuation → single
 * spaces. Letters and digits of every script are kept (山田太郎, Мурат,
 * कबीर), so non-Latin names don't all fold to "" and collide. Pure.
 * Key export: `foldText`.
 */
export function foldText(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, " ")
    .trim();
}
