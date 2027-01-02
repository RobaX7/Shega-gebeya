/**
 * What a buyer may see.
 *
 * A seller product starts as `pending` until an admin approves it. It must not
 * appear in any buyer list before that: not on Home, not in search, not in a
 * seller's offer list. Older catalogue rows have no status at all (null) and
 * stay visible, so this check never hides products that were imported before
 * the review flow existed.
 */
export function isPublicProduct(p: { approval_status?: string | null } | null | undefined): boolean {
  if (!p) return false;
  const status = p.approval_status;
  return !status || status === 'approved';
}

/** Same rule for a whole list. */
export function publicProducts<T extends { approval_status?: string | null }>(list: T[] | null | undefined): T[] {
  return (Array.isArray(list) ? list : []).filter(isPublicProduct);
}
