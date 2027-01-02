/**
 * The five USDT networks this app supports, and nothing else.
 *
 * One source of truth for the client, the verification service and the tests.
 * No imports here, so Deno (edge functions), Node (tests) and Vite all read
 * the same table.
 */
export type UsdtNetwork = 'trc20' | 'erc20' | 'bep20' | 'spl' | 'polygon';

export interface ChainInfo {
  id: UsdtNetwork;
  /** Short name shown in the selector. */
  label: string;
  /** Full name shown under the label. */
  name: string;
  /** Official USDT token contract / mint on this network. */
  contract: string;
  decimals: number;
  /** Confirmations needed before a transfer is final. */
  confirmations: number;
  /** Shape of a receiving address on this network. */
  addressPattern: RegExp;
  /** Shape of a transaction id on this network. */
  txPattern: RegExp;
  /** EVM addresses compare without case; other chains compare exactly. */
  caseInsensitive: boolean;
  hint: string;
}

export const USDT_NETWORKS: Record<UsdtNetwork, ChainInfo> = {
  trc20: {
    id: 'trc20',
    label: 'TRC20',
    name: 'Tron',
    contract: 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t',
    decimals: 6,
    confirmations: 19,
    addressPattern: /^T[1-9A-HJ-NP-Za-km-z]{33}$/,
    txPattern: /^[0-9a-fA-F]{64}$/,
    caseInsensitive: false,
    hint: 'Starts with T, 34 characters',
  },
  erc20: {
    id: 'erc20',
    label: 'ERC20',
    name: 'Ethereum',
    contract: '0xdAC17F958D2ee523a2206206994597C13D831ec7',
    decimals: 6,
    confirmations: 12,
    addressPattern: /^0x[0-9a-fA-F]{40}$/,
    txPattern: /^0x[0-9a-fA-F]{64}$/,
    caseInsensitive: true,
    hint: 'Starts with 0x, 42 characters',
  },
  bep20: {
    id: 'bep20',
    label: 'BEP20',
    name: 'BNB Smart Chain',
    contract: '0x55d398326f99059fF775485246999027B3197955',
    decimals: 18,
    confirmations: 15,
    addressPattern: /^0x[0-9a-fA-F]{40}$/,
    txPattern: /^0x[0-9a-fA-F]{64}$/,
    caseInsensitive: true,
    hint: 'Starts with 0x, 42 characters',
  },
  spl: {
    id: 'spl',
    label: 'SPL',
    name: 'Solana',
    contract: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
    decimals: 6,
    confirmations: 32,
    addressPattern: /^[1-9A-HJ-NP-Za-km-z]{32,44}$/,
    txPattern: /^[1-9A-HJ-NP-Za-km-z]{64,90}$/,
    caseInsensitive: false,
    hint: 'Base58 address, 32 to 44 characters',
  },
  polygon: {
    id: 'polygon',
    label: 'Polygon',
    name: 'Polygon PoS',
    contract: '0xc2132D05D31c914a87C6611C10748AEb04B58e8F',
    decimals: 6,
    confirmations: 128,
    addressPattern: /^0x[0-9a-fA-F]{40}$/,
    txPattern: /^0x[0-9a-fA-F]{64}$/,
    caseInsensitive: true,
    hint: 'Starts with 0x, 42 characters',
  },
};

/** Fixed order for the selector. */
export const NETWORK_ORDER: UsdtNetwork[] = ['trc20', 'erc20', 'bep20', 'spl', 'polygon'];

export const isUsdtNetwork = (value: unknown): value is UsdtNetwork =>
  typeof value === 'string' && (NETWORK_ORDER as string[]).includes(value);

export function isValidUsdtAddress(network: UsdtNetwork, address: string): boolean {
  return !!address && USDT_NETWORKS[network].addressPattern.test(address.trim());
}

export function isValidTxHash(network: UsdtNetwork, txHash: string): boolean {
  return !!txHash && USDT_NETWORKS[network].txPattern.test(txHash.trim());
}

export const sameAddress = (network: UsdtNetwork, a: string, b: string): boolean =>
  USDT_NETWORKS[network].caseInsensitive
    ? a.trim().toLowerCase() === b.trim().toLowerCase()
    : a.trim() === b.trim();

export const sameContract = (network: UsdtNetwork, a: string): boolean =>
  sameAddress(network, a, USDT_NETWORKS[network].contract);
