/**
 * Pure USDT transfer verification rules.
 *
 * The explorer adapters fetch a normalised ChainTx. These functions decide the
 * result. No network calls and no clock reads inside, so every case is covered
 * by tests/usdt-verify/run.mjs.
 */
import {
  USDT_NETWORKS,
  type UsdtNetwork,
  isValidUsdtAddress,
  isValidTxHash,
  sameAddress,
  sameContract,
} from './usdtChains.ts';

export type VerifyStatus = 'verified' | 'pending' | 'failed';

export type VerifyCode =
  | 'invalid_address'
  | 'invalid_txid'
  | 'tx_not_found'
  | 'wrong_network'
  | 'tx_failed'
  | 'wrong_token'
  | 'wrong_recipient'
  | 'insufficient_amount'
  | 'amount_mismatch'
  | 'tx_too_old'
  | 'txid_reused'
  | 'reorg_risk'
  | 'insufficient_confirmations'
  | 'verified'
  | 'timed_out';

export interface VerifyInput {
  network: UsdtNetwork;
  txHash: string;
  /** Address the buyer gave in the settlement form. */
  expectedAddress: string;
  /** Exact USDT amount in the settlement form. */
  expectedAmountUsdt: number;
  /** ISO time the buyer accepted the offer. A valid tx must be newer. */
  acceptedAt: string;
  /** ISO time of this check. */
  now: string;
  /** Rounding allowance in USDT. Default 0.01. */
  toleranceUsdt?: number;
  /** Override the network's finality depth (tests only). */
  minConfirmations?: number;
  /** The txid was already used by another verified submission. */
  txidAlreadyUsed?: boolean;
  /** This tx was verified before; a lower count now means a reorg. */
  previouslyVerified?: boolean;
}

/** A transfer as the explorer adapter found it. All optional on purpose. */
export interface ChainTx {
  found: boolean;
  /** Chain the explorer queried. If it differs from the input: wrong network. */
  network?: string;
  status?: 'success' | 'failed' | 'pending';
  tokenAddress?: string | null;
  to?: string | null;
  amountUsdt?: number | null;
  /** ISO time of the block. */
  timestamp?: string | null;
  confirmations?: number | null;
}

export interface VerifyOutcome {
  status: VerifyStatus;
  code: VerifyCode;
  reason: string;
  confirmations?: number;
  amountUsdt?: number;
  to?: string;
  tokenAddress?: string;
  timestamp?: string;
}

const fail = (code: VerifyCode, reason: string, extra: Partial<VerifyOutcome> = {}): VerifyOutcome => ({
  status: 'failed', code, reason, ...extra,
});

const round = (n: number) => Math.round(n * 1e6) / 1e6;

/**
 * Apply every rule, in the order a support agent would read them:
 * shape, existence, chain, token, recipient, amount, time, finality.
 */
export function verifyUsdtTransfer(input: VerifyInput, tx: ChainTx | null | undefined): VerifyOutcome {
  const chain = USDT_NETWORKS[input.network];
  if (!chain) return fail('wrong_network', 'This network is not supported.');

  if (!isValidUsdtAddress(input.network, input.expectedAddress)) {
    return fail('invalid_address', `That is not a valid ${chain.label} address.`);
  }
  if (!isValidTxHash(input.network, input.txHash)) {
    return fail('invalid_txid', `That is not a valid ${chain.label} transaction id.`);
  }
  if (!tx || !tx.found) {
    return fail('tx_not_found', 'No transaction with this id was found on the network.');
  }
  if (tx.network && tx.network !== input.network) {
    return fail('wrong_network', `This transaction is on ${tx.network}, not ${chain.label}.`);
  }
  if (tx.status === 'failed') {
    return fail('tx_failed', 'The transaction failed on chain.');
  }
  if (tx.status === 'pending') {
    return {
      status: 'pending',
      code: 'insufficient_confirmations',
      reason: 'The transaction is not in a block yet. It is being re-checked.',
      confirmations: 0,
    };
  }

  const token = String(tx.tokenAddress ?? '');
  if (!token || !sameContract(input.network, token)) {
    return fail('wrong_token', `This transaction is not a ${chain.name} USDT transfer.`);
  }

  const to = String(tx.to ?? '');
  if (!sameAddress(input.network, to, input.expectedAddress)) {
    return fail('wrong_recipient', 'The USDT went to a different address.');
  }

  const amount = Number(tx.amountUsdt);
  const expected = Number(input.expectedAmountUsdt);
  const tolerance = Math.max(0, Number(input.toleranceUsdt ?? 0.01));
  if (!Number.isFinite(amount)) {
    return fail('insufficient_amount', 'The transferred amount could not be read.');
  }
  if (amount < expected - tolerance) {
    return fail(
      'insufficient_amount',
      `The transfer sent ${round(amount)} USDT, less than the agreed ${round(expected)} USDT.`,
      { amountUsdt: round(amount) },
    );
  }
  if (amount > expected + tolerance) {
    return fail(
      'amount_mismatch',
      `The transfer sent ${round(amount)} USDT, more than the agreed ${round(expected)} USDT.`,
      { amountUsdt: round(amount) },
    );
  }

  const acceptedMs = Date.parse(input.acceptedAt);
  const txMs = tx.timestamp ? Date.parse(tx.timestamp) : NaN;
  if (!Number.isFinite(txMs)) {
    return fail('tx_too_old', 'The transaction time is missing.');
  }
  if (Number.isFinite(acceptedMs) && txMs < acceptedMs) {
    return fail('tx_too_old', 'This transaction is older than the offer acceptance.');
  }

  const confirmations = Math.max(0, Math.floor(Number(tx.confirmations ?? 0)));
  const needed = Math.max(1, Math.floor(Number(input.minConfirmations ?? chain.confirmations)));
  if (input.previouslyVerified && confirmations < needed) {
    return fail(
      'reorg_risk',
      `Confirmations dropped to ${confirmations} (need ${needed}). A reorg is possible.`,
      { confirmations },
    );
  }
  if (confirmations < needed) {
    return {
      status: 'pending',
      code: 'insufficient_confirmations',
      reason: `${confirmations} of ${needed} confirmations. The transfer is being re-checked.`,
      confirmations,
      amountUsdt: round(amount),
    };
  }

  // Last gate: the same txid may settle only one order, ever.
  if (input.txidAlreadyUsed) {
    return fail('txid_reused', 'This transaction id was already used for another settlement.');
  }

  return {
    status: 'verified',
    code: 'verified',
    reason: `${round(amount)} USDT to ${to} on ${chain.label} with ${confirmations} confirmations.`,
    confirmations,
    amountUsdt: round(amount),
    to,
    tokenAddress: token,
    timestamp: tx.timestamp ?? undefined,
  };
}

/** Has the pending order waited longer than the allowed window? */
export function isTimedOut(startedAt: string, now: string, timeoutHours: number): boolean {
  const start = Date.parse(startedAt);
  const end = Date.parse(now);
  if (!Number.isFinite(start) || !Number.isFinite(end)) return false;
  return end - start >= Math.max(1, timeoutHours) * 3600_000;
}
