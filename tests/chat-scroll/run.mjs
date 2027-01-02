// Checks the rules that decide the chat scroll behaviour.
//
// Pure functions, no browser: the same import the chat room uses.
//
//   node tests/chat-scroll/run.mjs

import {
  NEAR_BOTTOM_PX,
  distanceFromBottom,
  isNearBottom,
  nextUnseen,
  unseenLabel,
} from '../../src/lib/chatScroll.ts';

let passed = 0;
const failures = [];
function check(name, ok, proof) {
  if (ok) { passed += 1; console.log(`PASS  ${name} — ${proof}`); }
  else { failures.push(name); console.log(`FAIL  ${name} — ${proof}`); }
}

const box = (scrollTop, scrollHeight = 2000, clientHeight = 600) => ({
  scrollTop, scrollHeight, clientHeight,
});

// --- distance and threshold ------------------------------------------------
check('bottom (scrollTop + box = content)', distanceFromBottom(box(1400)) === 0,
  `gap ${distanceFromBottom(box(1400))}`);

check('a little above the bottom still counts as bottom',
  isNearBottom(box(1400 - NEAR_BOTTOM_PX)), `threshold ${NEAR_BOTTOM_PX}px`);

check('one pixel past the threshold is not bottom',
  !isNearBottom(box(1400 - NEAR_BOTTOM_PX - 1)), 'just beyond the threshold');

check('reading the history is not bottom', !isNearBottom(box(400)), 'gap 1000');

check('a thread shorter than the box is at the bottom',
  isNearBottom({ scrollTop: 0, scrollHeight: 220, clientHeight: 600 }), 'no scroll range');

check('an empty thread is at the bottom',
  isNearBottom({ scrollTop: 0, scrollHeight: 0, clientHeight: 600 }), 'zero content');

check('scrollTop beyond the end never reports a negative gap',
  distanceFromBottom(box(1500)) === 0, 'clamped to 0');

check('a broken measurement does not throw',
  distanceFromBottom({ scrollTop: NaN, scrollHeight: NaN, clientHeight: NaN }) === 0,
  'NaN treated as 0');

// --- the new-message badge -------------------------------------------------
check('at the bottom, new messages add no badge',
  nextUnseen(0, 1, true) === 0, 'stays at the bottom');

check('up the history, every new message counts',
  nextUnseen(2, 3, false) === 5, '2 + 3');

check('scrolled up but nothing new keeps the count',
  nextUnseen(4, 0, false) === 4, 'unchanged');

check('coming back to the bottom clears the badge',
  nextUnseen(4, 1, true) === 0, 'cleared');

check('a negative count never leaks', nextUnseen(0, 0, false) === 0, '0');

check('one message says one', unseenLabel(1) === '1 new message', unseenLabel(1));
check('many messages say many', unseenLabel(7) === '7 new messages', unseenLabel(7));
check('nothing waiting says nothing', unseenLabel(0) === '', 'empty label');

console.log(`\n${passed} passed, ${failures.length} failed`);
if (failures.length) {
  console.log(`failed: ${failures.join(', ')}`);
  process.exit(1);
}
