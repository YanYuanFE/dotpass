import "dotenv/config";
import { serve } from "@hono/node-server";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { logger } from "hono/logger";
import {
  createPublicClient,
  createWalletClient,
  http,
  defineChain,
  formatEther,
  type Hex,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";

// --- Config ---

const RELAYER_KEY = process.env.RELAYER_PRIVATE_KEY as Hex;
const FACTORY_ADDRESS = process.env.FACTORY_ADDRESS as Hex;
const PORT = Number(process.env.PORT ?? 3001);

if (!RELAYER_KEY) throw new Error("RELAYER_PRIVATE_KEY not set in .env");
if (!FACTORY_ADDRESS) throw new Error("FACTORY_ADDRESS not set in .env");

const polkadotHubTestnet = defineChain({
  id: 420420417,
  name: "Polkadot Hub Testnet",
  nativeCurrency: { name: "PAS", symbol: "PAS", decimals: 18 },
  rpcUrls: { default: { http: ["https://eth-rpc-testnet.polkadot.io/"] } },
  blockExplorers: {
    default: { name: "Blockscout", url: "https://blockscout-testnet.polkadot.io" },
  },
  testnet: true,
});

const account = privateKeyToAccount(RELAYER_KEY);

const publicClient = createPublicClient({
  chain: polkadotHubTestnet,
  transport: http(),
});

const walletClient = createWalletClient({
  account,
  chain: polkadotHubTestnet,
  transport: http(),
});

// --- ABIs ---

const walletFactoryAbi = [
  {
    inputs: [
      { name: "pubKeyX", type: "uint256" },
      { name: "pubKeyY", type: "uint256" },
      { name: "credentialId", type: "bytes32" },
    ],
    name: "createWallet",
    outputs: [{ name: "wallet", type: "address" }],
    stateMutability: "nonpayable",
    type: "function",
  },
  {
    inputs: [{ name: "credentialId", type: "bytes32" }],
    name: "getWalletByCredential",
    outputs: [{ name: "", type: "address" }],
    stateMutability: "view",
    type: "function",
  },
] as const;

const passKeyWalletAbi = [
  {
    inputs: [
      {
        components: [
          { name: "target", type: "address" },
          { name: "value", type: "uint256" },
          { name: "data", type: "bytes" },
        ],
        name: "call",
        type: "tuple",
      },
      {
        components: [
          { name: "authenticatorData", type: "bytes" },
          { name: "clientDataJSON", type: "string" },
          { name: "challengeIndex", type: "uint256" },
          { name: "typeIndex", type: "uint256" },
          { name: "r", type: "uint256" },
          { name: "s", type: "uint256" },
        ],
        name: "auth",
        type: "tuple",
      },
    ],
    name: "execute",
    outputs: [],
    stateMutability: "nonpayable",
    type: "function",
  },
  {
    inputs: [],
    name: "getNonce",
    outputs: [{ name: "", type: "uint256" }],
    stateMutability: "view",
    type: "function",
  },
] as const;

// --- Hono App ---

const app = new Hono();

app.use("*", cors());
app.use("*", logger());

// Health check
app.get("/", (c) =>
  c.json({
    service: "DotPass Relayer",
    relayer: account.address,
    factory: FACTORY_ADDRESS,
    chain: "Polkadot Hub Testnet (420420417)",
  })
);

// Get relayer status
app.get("/status", async (c) => {
  const balance = await publicClient.getBalance({ address: account.address });
  return c.json({
    relayer: account.address,
    balance: formatEther(balance),
    factory: FACTORY_ADDRESS,
  });
});

// Deploy a new wallet
app.post("/deploy", async (c) => {
  try {
    const { pubKeyX, pubKeyY, credentialId } = await c.req.json<{
      pubKeyX: string;
      pubKeyY: string;
      credentialId: string;
    }>();

    if (!pubKeyX || !pubKeyY || !credentialId) {
      return c.json({ error: "Missing pubKeyX, pubKeyY, or credentialId" }, 400);
    }

    console.log(`[deploy] Creating wallet for credential ${credentialId.slice(0, 18)}...`);

    const hash = await walletClient.writeContract({
      address: FACTORY_ADDRESS,
      abi: walletFactoryAbi,
      functionName: "createWallet",
      args: [BigInt(pubKeyX), BigInt(pubKeyY), credentialId as Hex],
    });

    console.log(`[deploy] TX submitted: ${hash}`);
    const receipt = await publicClient.waitForTransactionReceipt({ hash });

    // Parse wallet address from WalletCreated event
    const walletAddress = receipt.logs[0]?.topics?.[1]
      ? `0x${receipt.logs[0].topics[1].slice(26)}`
      : null;

    console.log(`[deploy] Wallet deployed: ${walletAddress}`);

    return c.json({
      txHash: hash,
      walletAddress,
      explorer: `https://blockscout-testnet.polkadot.io/tx/${hash}`,
    });
  } catch (e: any) {
    console.error("[deploy] Error:", e.message);
    return c.json({ error: e.shortMessage ?? e.message }, 500);
  }
});

// Relay a signed transaction
app.post("/relay", async (c) => {
  try {
    const body = await c.req.json<{
      walletAddress: string;
      call: {
        target: string;
        value: string;
        data: string;
      };
      auth: {
        authenticatorData: string;
        clientDataJSON: string;
        challengeIndex: number;
        typeIndex: number;
        r: string;
        s: string;
      };
    }>();

    const { walletAddress, call, auth } = body;

    if (!walletAddress || !call || !auth) {
      return c.json({ error: "Missing walletAddress, call, or auth" }, 400);
    }

    console.log(`[relay] Relaying tx for wallet ${walletAddress}`);
    console.log(`[relay] Target: ${call.target}, Value: ${call.value}`);

    const hash = await walletClient.writeContract({
      address: walletAddress as Hex,
      abi: passKeyWalletAbi,
      functionName: "execute",
      args: [
        {
          target: call.target as Hex,
          value: BigInt(call.value),
          data: (call.data || "0x") as Hex,
        },
        {
          authenticatorData: auth.authenticatorData as Hex,
          clientDataJSON: auth.clientDataJSON,
          challengeIndex: BigInt(auth.challengeIndex),
          typeIndex: BigInt(auth.typeIndex),
          r: BigInt(auth.r),
          s: BigInt(auth.s),
        },
      ],
    });

    console.log(`[relay] TX submitted: ${hash}`);
    const receipt = await publicClient.waitForTransactionReceipt({ hash });
    console.log(`[relay] TX confirmed in block ${receipt.blockNumber}`);

    return c.json({
      txHash: hash,
      blockNumber: receipt.blockNumber.toString(),
      explorer: `https://blockscout-testnet.polkadot.io/tx/${hash}`,
    });
  } catch (e: any) {
    console.error("[relay] Error:", e.message);
    return c.json({ error: e.shortMessage ?? e.message }, 500);
  }
});

// Get wallet nonce (helper for frontend)
app.get("/nonce/:walletAddress", async (c) => {
  try {
    const walletAddress = c.req.param("walletAddress") as Hex;
    const nonce = await publicClient.readContract({
      address: walletAddress,
      abi: passKeyWalletAbi,
      functionName: "getNonce",
    });
    return c.json({ nonce: nonce.toString() });
  } catch (e: any) {
    return c.json({ error: e.message }, 500);
  }
});

// --- Start ---

serve({ fetch: app.fetch, port: PORT }, (info) => {
  console.log(`
  ╔═══════════════════════════════════════╗
  ║       DotPass Relayer Running         ║
  ╠═══════════════════════════════════════╣
  ║  URL:     http://localhost:${info.port}       ║
  ║  Relayer: ${account.address.slice(0, 10)}...${account.address.slice(-8)}  ║
  ║  Factory: ${FACTORY_ADDRESS.slice(0, 10)}...${FACTORY_ADDRESS.slice(-8)}  ║
  ║  Chain:   Polkadot Hub Testnet        ║
  ╚═══════════════════════════════════════╝
  `);
});
