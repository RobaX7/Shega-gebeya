import { windowRef as domWindow } from './dom-setup';
import React from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import DealDetailsSheet from '@/components/DealDetailsSheet';

const dom = { window: domWindow };
void React;

const deal = {
  id: '56090077-6f1e-4c1e-8f0a-2f0b9d6a1d31',
  title: 'Telegram channel · hauiola',
  amount: 12000,
  status: 'released',
  buyer_id: 'buyer-1',
  seller_id: 'seller-1',
  created_at: '2026-12-26T10:00:00.000Z',
};

const transfer = {
  method: 'telegram_channel',
  asset_ref: '@hauiola',
  asset_chat_title: 'hauiola',
  asset_chat_id: -1001234567890,
  buyer_telegram_id: 8975463635,
  buyer_tg_username: 'YaraXP',
  seller_telegram_id: 5550001,
  ownership_verified_at: '2026-12-26T11:00:00.000Z',
  transfer_verified_at: '2026-12-27T09:00:00.000Z',
  review_started_at: '2026-12-27T09:00:00.000Z',
  bot_removed_at: null,
  last_check: null,
};

let copied = '';
const clipboard = { writeText: async (text: string) => { copied = text; } };
Object.defineProperty(dom.window.navigator, 'clipboard', { value: clipboard });

const container = dom.window.document.getElementById('root')!;
const root = createRoot(container);
flushSync(() => {
  root.render(
    React.createElement(DealDetailsSheet, {
      deal,
      transfer,
      chat: { title: 'hauiola', link: 'https://t.me/hauiola', photo_url: '', joined: true, buyer_locked: true },
      audit: [{ id: 1, action: 'status: released', detail: { reason: 'Ownership confirmed.' }, created_at: '2026-12-27T09:00:00.000Z' }],
      busy: false,
      me: 'buyer-1',
      peerName: 'Yara',
      onCopy: (text: string) => { void clipboard.writeText(text); },
      onClose: () => {},
    } as never),
  );
});

const body = dom.window.document.body;
const text = body.textContent?.replace(/\s+/g, ' ').trim() ?? '';
const copyButton = [...body.querySelectorAll('button')].find((b) => b.textContent?.includes('Copy'));
copyButton?.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));

const checks: Array<[string, boolean]> = [
  ['popup renders in the page', body.querySelectorAll('[role="dialog"]').length === 1],
  ['short deal id #56090077 is shown', text.includes('#56090077')],
  ['full id is not printed', !text.includes('56090077-6f1e-4c1e')],
  ['Copy button exists', !!copyButton],
  ['Channel box', text.includes('Channel')],
  ['Payment box', text.includes('Payment')],
  ['Buyer and seller box', text.includes('Buyer and seller')],
  ['Timeline box', text.includes('Timeline')],
  ['green complete label in the header', text.includes('Released — deal complete')],
  ['four boxes', body.querySelectorAll('.rounded-2xl.bg-surface2\\/50').length === 4],
];

setTimeout(() => {
  checks.push(['Copy copies the full id', copied === deal.id]);
  let failed = 0;
  for (const [name, ok] of checks) {
    if (!ok) failed++;
    console.log(ok ? 'PASS' : 'FAIL', name);
  }
  console.log(failed === 0 ? `ALL ${checks.length} PASS` : `${failed} FAILED`);
  process.exit(failed === 0 ? 0 : 1);
}, 50);
