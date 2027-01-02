import React from 'react';
import ReactDOM from 'react-dom/client';
import '../src/index.css';
import DealCard from '@/components/DealCard';
import DealDetailsSheet from '@/components/DealDetailsSheet';
import { dealStep } from '@/lib/dealStep';
import { ToastProvider } from '@/context/ToastContext';
import type { ChatInfo, TransferRow } from '@/lib/transfer';

// Preview only: the real card, fed fixed rows, one state per URL.
const deal = {
  id: '56090077-6f1e-4c1e-8f0a-2f0b9d6a1d31',
  title: 'Telegram channel · hauiola',
  amount: 12000,
  status: 'paid',
  note: null,
};

const transfer: TransferRow = {
  id: 't1',
  deal_id: deal.id,
  seller_user: 'seller',
  buyer_user: 'buyer',
  asset_type: 'telegram_channel',
  asset_label: null,
  asset_ref: '@hauiola',
  proof_note: null,
  proof_url: null,
  method: 'telegram_channel',
  risk: 'standard',
  status: 'transfer_pending',
  ownership_deadline: null,
  transfer_deadline: new Date(Date.now() + (23 * 60 + 59) * 60000).toISOString(),
  review_deadline: new Date(Date.now() + 47 * 3600000).toISOString(),
  ownership_verified_at: new Date(Date.now() - 3600000).toISOString(),
  transfer_verified_at: null,
  review_started_at: null,
  last_check: null,
  last_check_at: null,
  risk_ack_seller: true,
  risk_ack_buyer: true,
  admin_note: null,
  asset_chat_title: 'hauiola',
  buyer_telegram_id: 8975463635,
  buyer_tg_username: 'YaraXP',
  buyer_tg_name: 'Yara',
  buyer_locked_at: new Date(Date.now() - 3600000).toISOString(),
};

const chat: ChatInfo = {
  title: 'hauiola',
  link: 'https://t.me/hauiola',
  photo_url: '',
  joined: true,
  buyer_locked: true,
};

const facts = (
  <div className="space-y-1 text-[10.5px] text-muted">
    <p>Deal ID <span className="font-mono text-fg">{deal.id}</span></p>
    <p>Channel <span className="font-semibold text-fg">hauiola · @hauiola</span></p>
    <p>Buyer <span className="font-semibold text-fg">You @YaraXP</span></p>
    <p>Buyer Telegram ID <span className="font-semibold text-fg">8975463635</span></p>
    <p>Status <span className="font-semibold text-fg">Funded in escrow</span></p>
  </div>
);

const STATES = {
  'seller-offer': {
    side: 'seller', isCreator: true,
    deal: { ...deal, status: 'pending' },
    transfer: { ...transfer, status: 'ownership_verified' },
  },
  'seller-owner': {
    side: 'seller', isCreator: true,
    deal: { ...deal, status: 'pending' },
    transfer: { ...transfer, status: 'ownership_pending', ownership_verified_at: null },
  },
  'seller-transfer': {
    side: 'seller', isCreator: true,
    deal: { ...deal, status: 'paid' },
    transfer,
  },
  'seller-review': {
    side: 'seller', isCreator: true,
    deal: { ...deal, status: 'delivered' },
    transfer: {
      ...transfer, status: 'review_window',
      transfer_verified_at: new Date().toISOString(),
      review_started_at: new Date().toISOString(),
    },
  },
  'seller-done': {
    side: 'seller', isCreator: true,
    deal: { ...deal, status: 'released' },
    transfer: { ...transfer, status: 'released' },
  },
  'buyer-telegram': {
    side: 'buyer', isCreator: false,
    deal: { ...deal, status: 'pending' },
    transfer: { ...transfer, status: 'ownership_verified', buyer_locked_at: null },
  },
  'buyer-pay': {
    side: 'buyer', isCreator: false,
    deal: { ...deal, status: 'pending' },
    transfer: { ...transfer, status: 'ownership_verified' },
  },
  'buyer-wait': {
    side: 'buyer', isCreator: false,
    deal: { ...deal, status: 'paid' },
    transfer,
  },
  'buyer-confirmed': {
    side: 'buyer', isCreator: false,
    deal: { ...deal, status: 'delivered' },
    transfer: {
      ...transfer, status: 'review_window',
      transfer_verified_at: new Date().toISOString(),
      review_started_at: new Date().toISOString(),
    },
  },
  'buyer-done': {
    side: 'buyer', isCreator: false,
    deal: { ...deal, status: 'released' },
    transfer: { ...transfer, status: 'released' },
  },
} as const;

const key = new URLSearchParams(location.search).get('state') ?? 'seller-transfer';
const s = (STATES as Record<string, (typeof STATES)[key]>)[key] ?? STATES['seller-transfer'];
const amountLabel = new Intl.NumberFormat('en-ET', { style: 'currency', currency: 'ETB' }).format(deal.amount);

const step = dealStep({
  deal: { ...s.deal, id: deal.id, title: deal.title, amount: deal.amount },
  transfer: s.transfer as TransferRow,
  chat,
  side: s.side,
  isCreator: s.isCreator,
  amountLabel,
});

const label = s.deal.status === 'pending' ? 'New offer'
  : s.deal.status === 'paid' ? 'In escrow'
    : s.deal.status === 'delivered' ? 'In review'
      : 'Deal complete ✓';

// Which part to show: the full card, the compact finished card, or the
// details popup. ?theme=dark renders the dark palette.
const view = new URLSearchParams(location.search).get('view') ?? 'card';
if (new URLSearchParams(location.search).get('theme') === 'dark') {
  document.documentElement.setAttribute('data-theme', 'dark');
}

const completedDeal = {
  id: '56090077-6f1e-4c1e-8f0a-2f0b9d6a1d31',
  title: deal.title,
  amount: deal.amount,
  status: 'released',
  buyer_id: 'buyer',
  seller_id: 'seller',
  created_at: new Date(Date.now() - 3 * 86400000).toISOString(),
};
const declinedDeal = { ...completedDeal, status: 'declined', title: 'Custom deal · declined twice' };

const auditRows = [
  { id: 1, action: 'status: ownership_verified', detail: { reason: 'Seller code confirmed in Telegram' }, created_at: new Date(Date.now() - 2 * 86400000).toISOString() },
  { id: 2, action: 'buyer_joined', detail: { note: 'Buyer joined with @YaraXP' }, created_at: new Date(Date.now() - 2 * 86400000).toISOString() },
  { id: 3, action: 'status: released', detail: { reason: 'Ownership confirmed. Money paid to the seller.' }, created_at: new Date(Date.now() - 86400000).toISOString() },
];

const body = view === 'details' ? (
  <DealDetailsSheet
    deal={completedDeal}
    transfer={transfer}
    chat={chat}
    audit={auditRows}
    busy={false}
    me="buyer"
    peerName="Yara"
    onCopy={() => {}}
    onClose={() => {}}
  />
) : view === 'compact' ? (
  <div className="min-h-[300px] bg-canvas pt-6 pb-6 space-y-2">
    <DealCard
      title={completedDeal.title}
      amount={amountLabel}
      statusLabel="Deal complete ✓"
      step={{ heading: 'Deal complete', tone: 'good', done: true }}
      channel={{ name: 'hauiola', photo: null }}
      compact
      complete
      onOpen={() => {}}
    />
    <DealCard
      title={declinedDeal.title}
      amount={amountLabel}
      statusLabel="Declined"
      step={{ heading: 'Deal closed', tone: 'normal' }}
      channel={{ name: 'Custom deal · declined twice', photo: null }}
      compact
      onOpen={() => {}}
    />
  </div>
) : (
  <div className="min-h-[844px] bg-canvas pb-6">
    <DealCard
      title={deal.title}
      amount={amountLabel}
      statusLabel={label}
      step={step}
      channel={{ name: 'hauiola', photo: null }}
      onAction={() => {}}
      details={facts}
    />
  </div>
);

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ToastProvider>{body}</ToastProvider>
  </React.StrictMode>
);
