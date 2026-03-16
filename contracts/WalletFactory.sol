// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "./PassKeyWallet.sol";

/// @title WalletFactory - Deploys PassKey wallets with CREATE2 for deterministic addresses
/// @notice Users create wallets by registering a passkey. No seed phrase involved.
/// @dev Uses direct deployment (new PassKeyWallet{salt}()) instead of EIP-1167 minimal proxies.
///      PVM (pallet-revive) uses a two-step deployment model where code must be pre-uploaded,
///      so EIP-1167 clones may not work. Direct CREATE2 deployment is the safe approach.
contract WalletFactory {
    /// @notice Track all deployed wallets
    mapping(address => bool) public isWallet;

    /// @notice Map credential ID to wallet address (for frontend lookup)
    mapping(bytes32 => address) public credentialToWallet;

    event WalletCreated(
        address indexed wallet,
        bytes32 indexed credentialId,
        uint256 pubKeyX,
        uint256 pubKeyY
    );

    /// @notice Create a new PassKey wallet using CREATE2 for deterministic addressing
    /// @param pubKeyX P-256 public key x coordinate from WebAuthn registration
    /// @param pubKeyY P-256 public key y coordinate from WebAuthn registration
    /// @param credentialId Hash of the WebAuthn credential ID
    /// @return wallet Address of the deployed wallet
    function createWallet(
        uint256 pubKeyX,
        uint256 pubKeyY,
        bytes32 credentialId
    ) external returns (address wallet) {
        require(pubKeyX != 0 && pubKeyY != 0, "Factory: invalid public key");
        require(credentialToWallet[credentialId] == address(0), "Factory: credential already used");

        // Deterministic salt from the passkey parameters
        bytes32 salt = keccak256(abi.encode(pubKeyX, pubKeyY, credentialId));

        // Deploy a fresh PassKeyWallet instance with CREATE2
        // This gives deterministic addresses without needing proxy patterns
        PassKeyWallet newWallet = new PassKeyWallet{salt: salt}();
        wallet = address(newWallet);

        // Initialize the wallet with the owner's passkey
        newWallet.initialize(pubKeyX, pubKeyY, credentialId);

        // Register in factory state
        isWallet[wallet] = true;
        credentialToWallet[credentialId] = wallet;

        emit WalletCreated(wallet, credentialId, pubKeyX, pubKeyY);
    }

    /// @notice Predict the wallet address before deployment (CREATE2)
    /// @dev Uses the same salt derivation as createWallet
    /// @param pubKeyX P-256 public key x coordinate
    /// @param pubKeyY P-256 public key y coordinate
    /// @param credentialId Hash of the WebAuthn credential ID
    /// @return The predicted wallet address
    function getWalletAddress(
        uint256 pubKeyX,
        uint256 pubKeyY,
        bytes32 credentialId
    ) external view returns (address) {
        bytes32 salt = keccak256(abi.encode(pubKeyX, pubKeyY, credentialId));

        // CREATE2 address = keccak256(0xff ++ factory ++ salt ++ keccak256(initcode))
        // initcode = type(PassKeyWallet).creationCode (no constructor args since we use initialize)
        bytes32 initCodeHash = keccak256(type(PassKeyWallet).creationCode);

        return address(uint160(uint256(keccak256(abi.encodePacked(
            bytes1(0xff),
            address(this),
            salt,
            initCodeHash
        )))));
    }

    /// @notice Get wallet address by credential ID (for frontend lookup)
    /// @param credentialId Hash of the WebAuthn credential ID
    /// @return The wallet address, or address(0) if not found
    function getWalletByCredential(bytes32 credentialId) external view returns (address) {
        return credentialToWallet[credentialId];
    }
}
