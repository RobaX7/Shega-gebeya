/**
 * Product reviews are hidden for now. Review rows, tables and columns are kept
 * intact; every review UI entry point reads this flag, and the database has a
 * matching `reviews_enabled` feature flag that rejects new writes while off.
 */
export const REVIEWS_ENABLED = false;
