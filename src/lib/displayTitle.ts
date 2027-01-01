/**
 * Product names from sellers often start with an emoji or a symbol
 * ("🤶 Claude API…", "♦️Telegram…", "〰️ Hostinger…"). On desktop fonts those
 * leading glyphs render as empty boxes ("tofu"). This strips the leading
 * symbols and keeps the readable words. The stored name never changes.
 */
const LEADING = /^[\s\u200B-\u200D\uFE0F\u20E3]+/;
/** Replacement glyphs and empty boxes that some imported titles carry. */
const TOFU = /[\uFFFD\u25A1\u25A0\u2610]/g;

export function displayTitle(name?: string | null): string {
  const raw = typeof name === 'string' ? name : '';
  let out = raw.replace(TOFU, '').replace(/\s+/g, ' ').trim();
  let prev = '';
  while (out !== prev) {
    prev = out;
    out = out.replace(LEADING, '');
    // Strip a leading run of non-word characters (emoji, symbols, punctuation).
    out = out.replace(/^[^\p{L}\p{N}]+/u, '');
  }
  return out.trim() || raw.replace(TOFU, '').trim();
}

export default displayTitle;
