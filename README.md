<p align="center">
  <img src="logo.png" width="180" alt="DotPass Logo" />
</p>

<h1 align="center">DotPass</h1>
<p align="center"><strong>One Touch to Polkadot.</strong> No seed phrase. No browser extension. Just your fingerprint.</p>

DotPass is a smart contract wallet controlled entirely by WebAuthn/Passkey (Face ID, Touch ID, or device biometrics). It is the **first passkey wallet on Polkadot Hub**, leveraging the P256Verify precompile (`0x100`) for native secp256r1 signature verification at ~6,900 gas.

Built for the [Polkadot Solidity Hackathon 2026](https://dorahacks.io/hackathon/polkadot-solidity-hackathon/detail) - **Track 2: PVM Smart Contracts**.

## How It Works

```
 User                        Frontend                      Relayer                    Polkadot Hub
  |                             |                             |                           |
  |  1. Face ID / Fingerprint   |                             |                           |
  |  ========================>  |                             |                           |
  |                             |  2. WebAuthn P-256 Signature|                           |
  |                             |  ========================>  |                           |
  |                             |                             |  3. Submit tx (pay gas)    |
  |                             |                             |  ======================>  |
  |                             |                             |                           |
  |                             |                             |    P256Verify precompile   |
  |                             |                             |    verifies signature      |
  |                             |                             |    executes transaction    |
  |                             |                             |  <==== tx confirmed ====  |
  |  4. Done!                   |                             |                           |
  |  <========================  |                             |                           |
```

**Users never need to:**
- Write down a seed phrase
- Install a browser extension
- Hold gas tokens
- Understand private keys

## Key Features

- **Passkey Authentication** - Sign transactions with Face ID, Touch ID, or device PIN
- **P256Verify Precompile** - Native secp256r1 verification on Polkadot Hub at address `0x100` (~50x cheaper than pure Solidity)
- **Gasless Transactions** - Built-in Hono relayer sponsors gas fees for users
- **Social Recovery** - Add guardian addresses that can help recover your wallet with timelock protection
- **Deterministic Deployment** - CREATE2 wallets with predictable addresses

## Architecture

```
dotpass/
├── contracts/                    # Solidity smart contracts
│   ├── PassKeyWallet.sol         # Core wallet - WebAuthn signature verification + execution
│   ├── WalletFactory.sol         # CREATE2 factory for deterministic wallet deployment
│   ├── interfaces/
│   │   └── IPassKeyWallet.sol    # Wallet interface definitions
│   ├── libraries/
│   │   └── WebAuthnLib.sol       # WebAuthn/P256 signature verification library
│   └── test/
│       └── TestablePassKeyWallet.sol  # Test helper for social recovery
├── test/
│   └── DotPass.test.js           # 40 Hardhat tests
├── scripts/
│   ├── deploy.js                 # EVM deployment (Hardhat)
│   └── deploy-pvm.js             # PVM deployment (resolc WASM → PolkaVM)
├── relayer/                      # Hono gasless relayer service
│   └── src/
│       └── index.ts              # POST /deploy, POST /relay, GET /nonce/:addr
├── frontend/                     # Vite + React + TypeScript
│   └── src/
│       ├── lib/
│       │   ├── webauthn.ts       # CBOR decoder, DER signature parser, Passkey API
│       │   ├── abi.ts            # Contract ABIs
│       │   ├── client.ts         # viem clients
│       │   └── config.ts         # Chain config
│       ├── hooks/
│       │   └── useWallet.ts      # Wallet state + balance polling
│       └── pages/
│           ├── Landing.tsx       # Home page
│           ├── Create.tsx        # Register passkey + deploy wallet
│           └── Dashboard.tsx     # Balance, send, receive
├── hardhat.config.js
└── package.json
```

## Smart Contracts

| Contract | Description |
|----------|-------------|
| **WebAuthnLib** | Verifies WebAuthn signatures: parses `authenticatorData` flags, validates `clientDataJSON` challenge encoding, computes `SHA-256(authData \|\| SHA-256(clientDataJSON))`, calls P256Verify precompile at `0x100` |
| **PassKeyWallet** | Smart wallet owned by a P-256 public key. Supports `execute()` for single calls, `executeBatch()` for multi-calls, and social recovery via guardians with 2-day timelock |
| **WalletFactory** | Deploys PassKeyWallet instances using CREATE2 for deterministic addresses. Maps credential IDs to wallet addresses |

### P256Verify Precompile

The P256Verify precompile at address `0x100` on Polkadot Hub follows the [RIP-7212](https://github.com/ethereum/RIPs/blob/master/RIPS/rip-7212.md) standard:

- **Input**: `abi.encodePacked(messageHash, r, s, pubKeyX, pubKeyY)` (160 bytes)
- **Output**: `uint256(1)` if valid, empty bytes if invalid
- **Gas cost**: ~6,900 (vs ~330,000 for pure Solidity P-256 verification)

## Deployed Contracts (Polkadot Hub Testnet)

| Contract | Address | VM |
|----------|---------|-----|
| WalletFactory (PVM) | [`0x720d5e883782bdb700d0829f363c0c05279a635d`](https://blockscout-testnet.polkadot.io/address/0x720d5e883782bdb700d0829f363c0c05279a635d) | **PolkaVM (RISC-V)** |

Contracts are compiled from Solidity to PVM (RISC-V) bytecode using the `resolc` compiler (WASM), then deployed to Polkadot Hub's PolkaVM runtime via `pallet-revive`.

- **Network**: Polkadot Hub Testnet
- **Chain ID**: 420420417
- **RPC**: `https://eth-rpc-testnet.polkadot.io/`
- **Explorer**: `https://blockscout-testnet.polkadot.io/`

## Getting Started

### Prerequisites

- Node.js >= 18
- npm >= 9

### Install Dependencies

```bash
# Root (smart contracts)
npm install

# Frontend
cd frontend && npm install

# Relayer
cd ../relayer && npm install
```

### Run Tests

```bash
npm test
# 40 passing tests
```

### Deploy Contracts

```bash
# Deploy as PVM (PolkaVM RISC-V) bytecode — compiles with resolc WASM
PRIVATE_KEY=0x... node scripts/deploy-pvm.js

# Or deploy as EVM bytecode (standard Hardhat)
PRIVATE_KEY=0x... npx hardhat run scripts/deploy.js --network polkadotTestnet
```

### Start the Application

```bash
# Terminal 1: Start relayer (pays gas for users)
cd relayer
cp .env.example .env  # Configure RELAYER_PRIVATE_KEY
npm run dev

# Terminal 2: Start frontend
cd frontend
npm run dev
```

Open `http://localhost:5173` in your browser.

### Environment Variables

**Relayer** (`relayer/.env`):
```
RELAYER_PRIVATE_KEY=0x...   # Funded account that pays gas
FACTORY_ADDRESS=0x720d5e883782bdb700d0829f363c0c05279a635d
PORT=3002
```

**Frontend** (`frontend/.env`):
```
VITE_FACTORY_ADDRESS=0x720d5e883782bdb700d0829f363c0c05279a635d
VITE_RELAYER_URL=http://localhost:3002
```

## User Flow

### Create Wallet
1. Click **"Create Wallet"**
2. Authenticate with Face ID / Touch ID / device biometric
3. Click **"Deploy Wallet (Gasless)"** - relayer pays the deployment gas
4. Your wallet address is ready to receive PAS tokens

### Send Transaction
1. Click **"Send"** on the dashboard
2. Enter recipient address and amount
3. Authenticate with Face ID / Touch ID
4. Transaction is signed locally, relayed gaslessly, and executed on-chain

## Tech Stack

| Layer | Technology |
|-------|-----------|
| Smart Contracts | Solidity 0.8.24 → PVM (RISC-V) via resolc |
| Signature Verification | P256Verify precompile (RIP-7212) at `0x100` |
| Compilation | resolc v1.0.0 (WASM) — Solidity → Yul → LLVM → RISC-V |
| Frontend | Vite, React, TypeScript, Tailwind CSS |
| Relayer | Hono, viem, TypeScript |
| Blockchain | Polkadot Hub Testnet (Chain ID: 420420417) |
| Authentication | WebAuthn / Passkey (FIDO2) |

## Why Polkadot Hub?

DotPass leverages capabilities unique to Polkadot Hub:

1. **P256Verify Precompile** (`0x100`) — Native secp256r1 verification makes passkey wallets economically viable (~50x cheaper than pure Solidity). This is the core enabler: without it, on-chain passkey verification would cost ~330,000 gas per transaction, making the approach impractical.
2. **PVM (PolkaVM)** — All contracts are compiled to RISC-V bytecode via `resolc` (Solidity → Yul → LLVM IR → RISC-V). The contracts run natively on PolkaVM, not on the EVM compatibility layer. PVM bytecode sizes: PassKeyWallet 56KB, WalletFactory 11KB.
3. **Gasless via Relayer** — Users never hold gas tokens. A Hono-based relayer sponsors all transaction fees, making onboarding frictionless.
4. **Passkey Recovery** — Users can recover their wallet on any device by authenticating with their existing passkey. The browser's WebAuthn API discovers registered credentials, and the wallet address is recovered from the on-chain factory mapping.

## Security Considerations

- **Non-malleability**: Signatures enforce `s <= n/2` to prevent signature malleability
- **Replay Protection**: Transaction hashes include wallet address, chain ID, and incremental nonce
- **Social Recovery**: Guardian-based key rotation with 2-day timelock and majority threshold
- **No Private Keys**: Users never see or manage cryptographic keys - the device secure enclave handles everything

## License

MIT
