import { defineChain } from "viem";

export const CHAIN_ID = 420420417;

export const polkadotHubTestnet = defineChain({
  id: CHAIN_ID,
  name: "Polkadot Hub Testnet",
  nativeCurrency: { name: "PAS", symbol: "PAS", decimals: 18 },
  rpcUrls: {
    default: { http: ["https://eth-rpc-testnet.polkadot.io/"] },
  },
  blockExplorers: {
    default: { name: "Blockscout", url: "https://blockscout-testnet.polkadot.io" },
  },
  testnet: true,
});

export const EXPLORER_URL = "https://blockscout-testnet.polkadot.io";

export const FACTORY_ADDRESS: `0x${string}` =
  (import.meta.env.VITE_FACTORY_ADDRESS as `0x${string}`) ??
  "0x0000000000000000000000000000000000000000";

export const RELAYER_URL =
  import.meta.env.VITE_RELAYER_URL ?? "http://localhost:3002";

export const STORAGE_KEYS = {
  wallet: "dotpass_wallet",
} as const;

export interface StoredWallet {
  credentialId: string;
  credentialIdRaw: string;
  walletAddress: string;
  pubKeyX: string;
  pubKeyY: string;
}
