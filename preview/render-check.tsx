import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import DealCard from '@/components/DealCard';
import { ToastProvider } from '@/context/ToastContext';

const deal = {
  id: '56090077-6f1e-4c1e-8f0a-2f0b9d6a1d31',
  title: 'Telegram channel · hauiola',
  amount: 12000,
  status: 'released',
  buyer_id: 'buyer-1',
  seller_id: 'seller-1',
  created_at: '2026-12-26T10:00:00.000Z',
};

const tree = (
  <ToastProvider>
    <div>
      <DealCard
        title={deal.title}
        amount="ETB 12,000.00"
        statusLabel="Released — deal complete"
        step={{ heading: 'Deal complete', tone: 'good', done: true }}
        compact
        complete
        onOpen={() => {}}
      />
      <DealCard
        title="Custom deal"
        amount="ETB 900.00"
        statusLabel="Declined"
        step={{ heading: 'Deal closed', tone: 'normal' }}
        compact
        onOpen={() => {}}
      />
    </div>
  </ToastProvider>
);

const html = renderToStaticMarkup(tree);
const text = html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
const checks: Array<[string, boolean]> = [
  ['green "Deal complete ✓" text', /Deal complete ✓/.test(text)],
  ['completed card has the green accent class', /bg-accent\/\[0\.07\]/.test(html) && /ring-accent\/25/.test(html)],
  ['one green label only', (text.match(/Deal complete ✓/g) || []).length === 1],
  ['declined card stays gray', /Declined/.test(text) && !/Deal complete/.test(html.split('Custom deal')[1] ?? '') && !/bg-accent\/\[0\.07\]/.test(html.split('Custom deal')[1] ?? '')],
];
let failed = 0;
for (const [name, ok] of checks) {
  if (!ok) failed++;
  console.log(ok ? 'PASS' : 'FAIL', name);
}
console.log(failed === 0 ? `ALL ${checks.length} PASS` : `${failed} FAILED`);
process.exit(failed === 0 ? 0 : 1);
