import { createPublicClient, createWalletClient, http } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { polkadotHubTestnet } from "./config";

export const publicClient = createPublicClient({
  chain: polkadotHubTestnet,
  transport: http(),
});

export function getWalletClient(privateKey: `0x${string}`) {
  const account = privateKeyToAccount(privateKey);
  return createWalletClient({
    account,
    chain: polkadotHubTestnet,
    transport: http(),
  });
}
