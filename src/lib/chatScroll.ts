/**
 * Chat scroll rules.
 *
 * The thread is one scrolling box. Everything that decides "is the reader at
 * the bottom?" goes through here, so the answer never depends on one fragile
 * `scrollTop` comparison: the threshold is a distance in pixels from the real
 * bottom of the content, and a thread shorter than its box counts as bottom.
 *
 * Pure functions only — no DOM — so they can be tested without a browser.
 */

/** Distance from the bottom, in pixels, that still counts as "at the bottom". */
export const NEAR_BOTTOM_PX = 120;

export interface ScrollMetrics {
  scrollTop: number;
  scrollHeight: number;
  clientHeight: number;
}

/** Pixels between the bottom edge of the viewport and the end of the content. */
export function distanceFromBottom(m: ScrollMetrics): number {
  const gap = m.scrollHeight - m.scrollTop - m.clientHeight;
  if (!Number.isFinite(gap)) return 0;
  return Math.max(0, Math.round(gap));
}

/**
 * True when the reader is close enough to the end that a new message should
 * follow them down. A thread that fits in the box is always at the bottom.
 */
export function isNearBottom(m: ScrollMetrics, threshold = NEAR_BOTTOM_PX): boolean {
  if (m.scrollHeight <= m.clientHeight) return true;
  return distanceFromBottom(m) <= threshold;
}

/**
 * The new badge count after `added` messages arrive. A reader at the bottom
 * never accumulates a badge; a reader up the history gets every one of them.
 */
export function nextUnseen(count: number, added: number, nearBottom: boolean): number {
  if (nearBottom) return 0;
  if (added <= 0) return Math.max(0, count);
  return Math.max(0, count + added);
}

/** Label for the jump-to-bottom pill. Empty when nothing is waiting. */
export function unseenLabel(count: number): string {
  if (count <= 0) return '';
  return count === 1 ? '1 new message' : `${count} new messages`;
}
