/**
 * The ONE place that decides what an offer looks like from the viewer's side.
 *
 * Roles come only from the offer itself — creator_id, payer_id, payee_id and
 * the signed-in user. Never from who opened the DM, and never from the words
 * "buyer"/"seller". The chat header, the inbox and the deal card all read the
 * same row, so both participants get the same offer with their own buttons.
 */
export interface OfferLike {
  amount: number | string | null;
  status: string;
  buyer_id?: string | null;
  seller_id?: string | null;
  created_by?: string | null;
  payer_id?: string | null;
  payee_id?: string | null;
}

export type OfferAction =
  | 'accept_pay' // payer, not the creator: accept and fund from my wallet
  | 'topup' // payer whose balance is short
  | 'accept' // payee, not the creator: accept (the payer's funds are held)
  | 'counter'
  | 'decline'
  | 'waiting' // creator: waiting for the other side
  | 'cancel';

export interface OfferView {
  payerId: string;
  payeeId: string;
  creatorId: string;
  isPayer: boolean;
  isPayee: boolean;
  isCreator: boolean;
  /** "You pay ETB X" / "You receive ETB X" / null when not a participant. */
  moneyLabel: string | null;
  actions: OfferAction[];
}

export function offerView(deal: OfferLike, me: string, balance = 0): OfferView {
  // Legacy rows (no payer/payee/created_by) were seller-created, buyer-paid.
  const payerId = deal.payer_id || deal.buyer_id || '';
  const payeeId = deal.payee_id || deal.seller_id || '';
  const creatorId = deal.created_by || deal.payee_id || deal.seller_id || '';

  const isPayer = !!me && payerId === me;
  const isPayee = !!me && payeeId === me;
  const isCreator = !!me && creatorId === me;

  const actions: OfferAction[] = [];
  if (deal.status === 'pending' && (isPayer || isPayee)) {
    if (isCreator) {
      actions.push('waiting', 'cancel');
    } else if (isPayer) {
      actions.push('accept_pay');
      if (Number(balance) < Number(deal.amount ?? 0)) actions.push('topup');
      actions.push('counter', 'decline');
    } else if (isPayee) {
      actions.push('accept', 'counter', 'decline');
    }
  }

  const moneyLabel = isPayer
    ? 'pay'
    : isPayee
      ? 'receive'
      : null;

  return { payerId, payeeId, creatorId, isPayer, isPayee, isCreator, moneyLabel, actions };
}
