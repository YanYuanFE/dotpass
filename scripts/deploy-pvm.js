/**
 * Deploy DotPass contracts as PVM (PolkaVM RISC-V) bytecode to Polkadot Hub Testnet.
 * Uses WASM-based resolc compiler to generate PVM bytecode, then deploys via viem.
 *
 * Usage: PRIVATE_KEY=0x... node scripts/deploy-pvm.js
 */

const path = require("path");
const fs = require("fs");
const {
  createPublicClient,
  createWalletClient,
  http,
  defineChain,
  formatEther,
  encodeDeployData,
  getContractAddress,
} = require("viem");
const { privateKeyToAccount } = require("viem/accounts");

// --- Config ---
const PRIVATE_KEY = process.env.PRIVATE_KEY;
if (!PRIVATE_KEY) {
  console.error("ERROR: Set PRIVATE_KEY env var");
  process.exit(1);
}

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

const account = privateKeyToAccount(PRIVATE_KEY);
const publicClient = createPublicClient({ chain: polkadotHubTestnet, transport: http() });
const walletClient = createWalletClient({ account, chain: polkadotHubTestnet, transport: http() });

// --- Compile with resolc WASM ---
function compileToPolkaVM() {
  console.log("Compiling contracts with resolc (WASM) → PVM bytecode...\n");

  const resolcModule = require(path.join(__dirname, "../node_modules/@parity/resolc/dist/resolc/resolc.js"));
  const soljson = require(path.join(__dirname, "../node_modules/solc/soljson.js"));

  function readSol(filePath) {
    return fs.readFileSync(path.join(__dirname, "..", filePath), "utf8");
  }

  const m = resolcModule();
  m.soljson = soljson;

  const input = JSON.stringify({
    language: "Solidity",
    sources: {
      "contracts/interfaces/IPassKeyWallet.sol": { content: readSol("contracts/interfaces/IPassKeyWallet.sol") },
      "contracts/libraries/WebAuthnLib.sol": { content: readSol("contracts/libraries/WebAuthnLib.sol") },
      "contracts/PassKeyWallet.sol": { content: readSol("contracts/PassKeyWallet.sol") },
      "contracts/WalletFactory.sol": { content: readSol("contracts/WalletFactory.sol") },
    },
    settings: {
      optimizer: { enabled: true, runs: 200, mode: "z" },
      outputSelection: {
        "*": { "*": ["abi", "evm.bytecode"] },
      },
    },
  });

  m.writeToStdin(input);
  m.callMain(["--standard-json"]);

  const err = m.readFromStderr();
  if (err) {
    console.error("Compiler stderr:", err);
  }

  const output = JSON.parse(m.readFromStdout());

  if (output.errors) {
    const errors = output.errors.filter((e) => e.severity === "error");
    if (errors.length) {
      console.error("Compilation errors:");
      errors.forEach((e) => console.error("  ", e.formattedMessage || e.message));
      process.exit(1);
    }
  }

  const walletFactory = output.contracts["contracts/WalletFactory.sol"].WalletFactory;
  const passKeyWallet = output.contracts["contracts/PassKeyWallet.sol"].PassKeyWallet;

  console.log("PassKeyWallet PVM bytecode:", passKeyWallet.evm.bytecode.object.length / 2, "bytes");
  console.log("WalletFactory PVM bytecode:", walletFactory.evm.bytecode.object.length / 2, "bytes");
  console.log("Format:", walletFactory.objectFormat || "PVM");
  console.log("");

  return { walletFactory, passKeyWallet };
}

// --- Deploy ---
async function main() {
  const balance = await publicClient.getBalance({ address: account.address });

  console.log("=== DotPass PVM Deployment ===\n");
  console.log("Network: Polkadot Hub Testnet");
  console.log("Chain ID: 420420417");
  console.log("Deployer:", account.address);
  console.log("Balance:", formatEther(balance), "PAS\n");

  const { walletFactory } = compileToPolkaVM();

  // Deploy WalletFactory
  console.log("Deploying WalletFactory (PVM)...");
  const bytecode = `0x${walletFactory.evm.bytecode.object}`;

  const hash = await walletClient.deployContract({
    abi: walletFactory.abi,
    bytecode,
  });

  console.log("TX hash:", hash);
  const receipt = await publicClient.waitForTransactionReceipt({ hash });
  const factoryAddress = receipt.contractAddress;
  console.log("WalletFactory (PVM) deployed at:", factoryAddress);

  // Verify it works
  console.log("\nVerifying deployment...");
  const testCredentialId = "0x" + Buffer.from("dotpass-pvm-test").toString("hex").padEnd(64, "0");

  // Read from factory
  const testResult = await publicClient.readContract({
    address: factoryAddress,
    abi: walletFactory.abi,
    functionName: "getWalletByCredential",
    args: [testCredentialId],
  });
  console.log("getWalletByCredential(test):", testResult, "(should be 0x0...0)");

  // Summary
  const explorer = "https://blockscout-testnet.polkadot.io";
  console.log("\n=== PVM Deployment Summary ===");
  console.log("WalletFactory (PVM):", factoryAddress);
  console.log(`Explorer: ${explorer}/address/${factoryAddress}`);
  console.log("\nThis contract runs on PolkaVM (RISC-V), not EVM!");
}

main().catch((err) => {
  console.error("Deployment failed:", err.message || err);
  process.exit(1);
});
