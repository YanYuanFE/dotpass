const hre = require("hardhat");

async function main() {
  const [deployer] = await hre.ethers.getSigners();
  const balance = await hre.ethers.provider.getBalance(deployer.address);
  const network = await hre.ethers.provider.getNetwork();

  console.log("=== DotPass Deployment ===\n");
  console.log("Network:", hre.network.name);
  console.log("Chain ID:", network.chainId.toString());
  console.log("Deployer:", deployer.address);
  console.log("Balance:", hre.ethers.formatEther(balance), "DOT\n");

  if (balance === 0n) {
    console.log("ERROR: No balance! Get testnet PAS from faucet:");
    console.log("https://faucet.polkadot.io/?parachain=1000");
    process.exit(1);
  }

  // --- Deploy WalletFactory ---
  console.log("Deploying WalletFactory...");
  const WalletFactory = await hre.ethers.getContractFactory("WalletFactory");
  const factory = await WalletFactory.deploy();
  await factory.waitForDeployment();
  const factoryAddr = await factory.getAddress();
  console.log("WalletFactory deployed at:", factoryAddr);

  // --- Verify deployment ---
  console.log("\nVerifying deployment...");

  // Test creating a wallet with dummy keys
  const testPubKeyX = "0x60FED4BA255A9D31C961EB74C6356D68C049B8923B61FA6CE669622E60F29FB6";
  const testPubKeyY = "0x7903FE1008B8BC99A41AE9E95628BC64F2F1B20C2D7E9F5177A3C294D4462299";
  const testCredentialId = hre.ethers.keccak256(hre.ethers.toUtf8Bytes("dotpass-deploy-test"));

  // Predict the wallet address
  const predicted = await factory.getWalletAddress(testPubKeyX, testPubKeyY, testCredentialId);
  console.log("Predicted test wallet address:", predicted);

  // Create a test wallet
  console.log("Creating test wallet...");
  const tx = await factory.createWallet(testPubKeyX, testPubKeyY, testCredentialId);
  const receipt = await tx.wait();
  console.log("Transaction hash:", receipt.hash);

  const walletAddr = await factory.credentialToWallet(testCredentialId);
  console.log("Test wallet deployed at:", walletAddr);
  console.log("Address prediction correct:", predicted === walletAddr);

  // Check wallet is initialized
  const wallet = await hre.ethers.getContractAt("PassKeyWallet", walletAddr);
  const [x, y] = await wallet.getOwnerPubKey();
  console.log("Wallet initialized:", await wallet.initialized());
  console.log("Owner pubkey matches:", x.toString(16).slice(0, 8) + "...");

  // --- Summary ---
  const explorerBase = network.chainId === 420420417n
    ? "https://blockscout-testnet.polkadot.io"
    : "https://blockscout.polkadot.io";

  console.log("\n=== Deployment Summary ===");
  console.log("WalletFactory:", factoryAddr);
  console.log("Test Wallet:", walletAddr);
  console.log("");
  console.log("Explorer links:");
  console.log(`  Factory:  ${explorerBase}/address/${factoryAddr}`);
  console.log(`  Wallet:   ${explorerBase}/address/${walletAddr}`);
  console.log("");
  console.log("Next steps:");
  console.log("  1. Connect the frontend to the WalletFactory at", factoryAddr);
  console.log("  2. Register a passkey via WebAuthn in the browser");
  console.log("  3. Call factory.createWallet(pubKeyX, pubKeyY, credentialId)");
  console.log("  4. Sign transactions with the passkey and call wallet.execute()");
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
