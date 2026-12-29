// Read one USDT transfer from a public chain explorer and return it in the
// normal form src/lib/usdtVerify.ts expects.
//
// Provider choice (wired here):
//   ERC20 / BEP20 / Polygon -> Etherscan V2 multichain API, one key for all
//     three chains (chainid 1, 56, 137). Key: ETHERSCAN_API_KEY.
//   TRC20 -> TronGrid. Key: TRON_API_KEY (optional; the public endpoint works).
//   SPL   -> Solana JSON-RPC (api.mainnet-beta.solana.com). Key not needed;
//     set SOLANA_RPC_URL to use a paid endpoint.
//
// Nothing here decides pass or fail. It only reports what the chain says.

import { USDT_NETWORKS, type UsdtNetwork } from '../../../src/lib/usdtChains.ts';
import type { ChainTx } from '../../../src/lib/usdtVerify.ts';

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export interface ExplorerKeys {
  etherscan?: string;
  tron?: string;
  solanaRpc?: string;
}

const ETHERSCAN_CHAIN_ID: Record<string, number> = { erc20: 1, bep20: 56, polygon: 137 };

const ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';

const hexToBytes = (hex: string): Uint8Array => {
  const clean = hex.replace(/^0x/, '');
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i += 1) out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  return out;
};

const bytesToHex = (bytes: Uint8Array): string =>
  [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');

function hexToBase58(hex: string): string {
  let num = BigInt(`0x${hex || '0'}`);
  let out = '';
  while (num > 0n) {
    out = ALPHABET[Number(num % 58n)] + out;
    num /= 58n;
  }
  return out || '1';
}

async function sha256(bytes: Uint8Array): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
}

/** Tron addresses are base58check of a 21-byte payload that starts with 0x41. */
async function tronAddress(hex41: string): Promise<string> {
  const payload = hexToBytes(hex41);
  const first = await sha256(payload);
  const second = await sha256(first);
  const full = new Uint8Array(payload.length + 4);
  full.set(payload);
  full.set(second.slice(0, 4), payload.length);
  return hexToBase58(bytesToHex(full));
}

const iso = (seconds: unknown): string | null => {
  const n = Number(seconds);
  return Number.isFinite(n) && n > 0 ? new Date(n * 1000).toISOString() : null;
};

/* ---------------------------------------------------------------- EVM ----- */

async function evmTransfer(
  network: UsdtNetwork,
  txHash: string,
  keys: ExplorerKeys,
  fetchImpl: FetchLike,
): Promise<ChainTx> {
  const chainId = ETHERSCAN_CHAIN_ID[network];
  const key = keys.etherscan ?? '';
  if (!key) {
    throw new Error('ETHERSCAN_API_KEY is not set. The verification service cannot read the chain.');
  }
  const base = 'https://api.etherscan.io/v2/api';
  const get = async (params: Record<string, string>) => {
    const url = `${base}?${new URLSearchParams({ chainid: String(chainId), apikey: key, ...params })}`;
    const res = await fetchImpl(url);
    if (!res.ok) throw new Error(`Explorer HTTP ${res.status}`);
    return (await res.json()) as { status?: string; result?: unknown };
  };

  const receipt = await get({ module: 'proxy', action: 'eth_getTransactionReceipt', txhash: txHash });
  const rc = receipt.result as { status?: string; blockNumber?: string } | null;
  if (!rc) return { found: false, network };

  const tokenRes = await get({ module: 'account', action: 'tokentx', txhash: txHash });
  const rows = Array.isArray(tokenRes.result)
    ? (tokenRes.result as Array<Record<string, string>>)
    : [];
  const wanted = USDT_NETWORKS[network].contract.toLowerCase();
  // A USDT row wins, even when it went to the wrong address, so a wrong
  // recipient is reported as such instead of "not found".
  const row = rows.find((r) => String(r.contractAddress ?? '').toLowerCase() === wanted) ?? rows[0];

  const head = await get({ module: 'proxy', action: 'eth_blockNumber' });
  const headBlock = parseInt(String(head.result ?? '0x0'), 16);
  const block = row?.blockNumber ? parseInt(row.blockNumber, 10) : parseInt(rc.blockNumber ?? '0x0', 16);

  return {
    found: true,
    network,
    status: rc.status === '0x1' ? 'success' : 'failed',
    tokenAddress: row?.contractAddress ?? null,
    to: row?.to ?? null,
    amountUsdt: row ? Number(row.value) / 10 ** Number(row.tokenDecimal ?? USDT_NETWORKS[network].decimals) : null,
    timestamp: iso(row?.timeStamp),
    confirmations: Math.max(0, headBlock - block),
  };
}

/* --------------------------------------------------------------- Tron ----- */

async function tronTransfer(
  txHash: string,
  keys: ExplorerKeys,
  fetchImpl: FetchLike,
): Promise<ChainTx> {
  const network: UsdtNetwork = 'trc20';
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (keys.tron) headers['TRON-PRO-API-KEY'] = keys.tron;

  const post = async (path: string, body: unknown) => {
    const res = await fetchImpl(`https://api.trongrid.io${path}`, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
    });
    if (!res.ok) throw new Error(`TronGrid HTTP ${res.status}`);
    return res.json();
  };

  const info = (await post('/wallet/gettransactioninfobyid', { value: txHash })) as {
    blockNumber?: number;
    blockTimeStamp?: number;
    receipt?: { result?: string };
    log?: Array<{ address?: string; topics?: string[]; data?: string }>;
  };
  if (!info?.blockNumber) return { found: false, network };

  const usdtHex = USDT_NETWORKS.trc20.contract;
  const log = (info.log ?? []).find(
    (l) => String(l.topics?.[0] ?? '').toLowerCase().endsWith('ddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef'),
  );

  let to: string | null = null;
  let amount: number | null = null;
  if (log?.topics?.[2]) {
    to = await tronAddress(`41${log.topics[2].slice(24)}`);
    amount = Number(BigInt(`0x${log.data ?? '0'}`)) / 10 ** USDT_NETWORKS.trc20.decimals;
  }

  // Contract address from the log is a hex 21-byte payload; compare in hex.
  const contractHex = log?.address ? log.address.toLowerCase() : '';
  const expectedHex = ((await tronHex(usdtHex)) ?? '').toLowerCase();

  const head = (await post('/wallet/getnowblock', {})) as {
    block_header?: { raw_data?: { number?: number } };
  };
  const headBlock = head?.block_header?.raw_data?.number ?? info.blockNumber;

  return {
    found: true,
    network,
    status: info.receipt?.result && info.receipt.result !== 'SUCCESS' ? 'failed' : 'success',
    // Report a stable identifier the core can compare to the known contract.
    tokenAddress: contractHex && contractHex === expectedHex ? USDT_NETWORKS.trc20.contract : (contractHex || null),
    to,
    amountUsdt: amount,
    timestamp: iso(info.blockTimeStamp ? info.blockTimeStamp / 1000 : null),
    confirmations: Math.max(0, headBlock - info.blockNumber),
  };
}

/** USDT TRC20 contract as hex (41 + 20 bytes), for the log comparison. */
async function tronHex(base58: string): Promise<string | null> {
  // Decode base58check: 25 bytes, last 4 are the checksum.
  let num = 0n;
  for (const ch of base58) {
    const idx = ALPHABET.indexOf(ch);
    if (idx < 0) return null;
    num = num * 58n + BigInt(idx);
  }
  let hex = num.toString(16);
  if (hex.length % 2) hex = `0${hex}`;
  const bytes = hexToBytes(hex);
  const payload = bytes.slice(0, bytes.length - 4);
  return bytesToHex(payload);
}

/* ------------------------------------------------------------- Solana ----- */

async function solanaTransfer(
  txHash: string,
  expectedAddress: string,
  keys: ExplorerKeys,
  fetchImpl: FetchLike,
): Promise<ChainTx> {
  const network: UsdtNetwork = 'spl';
  const rpcUrl = keys.solanaRpc || 'https://api.mainnet-beta.solana.com';
  const rpc = async (method: string, params: unknown[]) => {
    const res = await fetchImpl(rpcUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    });
    if (!res.ok) throw new Error(`Solana RPC HTTP ${res.status}`);
    return res.json() as Promise<{ result?: any; error?: { message?: string } }>;
  };

  const tx = await rpc('getTransaction', [
    txHash,
    { encoding: 'jsonParsed', maxSupportedTransactionVersion: 0, commitment: 'confirmed' },
  ]);
  if (!tx.result) return { found: false, network };

  const slot = Number(tx.result.slot ?? 0);
  const head = await rpc('getSlot', [{ commitment: 'finalized' }]);
  const confirmations = Math.max(0, Number(head.result ?? slot) - slot);

  const meta = tx.result.meta ?? {};
  const pre = (meta.preTokenBalances ?? []) as Array<any>;
  const post = (meta.postTokenBalances ?? []) as Array<any>;
  const usdtMint = USDT_NETWORKS.spl.contract;

  const deltaFor = (balance: any) => {
    const before = pre.find((p) => p.accountIndex === balance.accountIndex);
    return Number(balance.uiTokenAmount?.uiAmountString ?? 0)
      - Number(before?.uiTokenAmount?.uiAmountString ?? 0);
  };

  const usdtGains = post
    .filter((p) => p.mint === usdtMint)
    .map((p) => ({ owner: String(p.owner ?? ''), amount: deltaFor(p) }))
    .filter((p) => p.amount > 0);
  const mine = usdtGains.find((g) => g.owner === expectedAddress);
  const other = usdtGains[0];

  const anyMint = post.find((p) => String(p.owner ?? '') === expectedAddress)?.mint ?? null;

  return {
    found: true,
    network,
    status: meta.err ? 'failed' : 'success',
    tokenAddress: mine ? usdtMint : (other ? usdtMint : anyMint),
    to: mine ? expectedAddress : (other?.owner ?? null),
    amountUsdt: mine ? mine.amount : null,
    timestamp: iso(tx.result.blockTime),
    confirmations,
  };
}

/* -------------------------------------------------------------- entry ----- */

export async function fetchChainTx(
  network: UsdtNetwork,
  txHash: string,
  expectedAddress: string,
  keys: ExplorerKeys,
  fetchImpl: FetchLike = fetch,
): Promise<ChainTx> {
  switch (network) {
    case 'trc20':
      return tronTransfer(txHash, keys, fetchImpl);
    case 'spl':
      return solanaTransfer(txHash, expectedAddress, keys, fetchImpl);
    case 'erc20':
    case 'bep20':
    case 'polygon':
      return evmTransfer(network, txHash, keys, fetchImpl);
    default:
      return { found: false };
  }
}
