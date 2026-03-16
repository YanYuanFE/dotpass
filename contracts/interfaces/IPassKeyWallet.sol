// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title IPassKeyWallet - Interface for PassKey-controlled smart wallet
interface IPassKeyWallet {
    /// @notice WebAuthn signature data for verification
    struct WebAuthnAuth {
        bytes authenticatorData;    // Raw authenticator data (min 37 bytes)
        string clientDataJSON;      // Client data JSON string
        uint256 challengeIndex;     // Byte index of challenge in clientDataJSON
        uint256 typeIndex;          // Byte index of "type" field in clientDataJSON
        uint256 r;                  // P-256 signature component r
        uint256 s;                  // P-256 signature component s
    }

    /// @notice Transaction call data
    struct Call {
        address target;
        uint256 value;
        bytes data;
    }

    event Executed(address indexed target, uint256 value, bytes data);
    event GuardianAdded(address indexed guardian);
    event GuardianRemoved(address indexed guardian);
    event RecoveryInitiated(uint256 indexed recoveryId, uint256 newPubKeyX, uint256 newPubKeyY);
    event RecoveryExecuted(uint256 indexed recoveryId);
    event OwnerKeyRotated(uint256 newPubKeyX, uint256 newPubKeyY);

    function initialize(uint256 pubKeyX, uint256 pubKeyY, bytes32 credentialId) external;
    function execute(Call calldata call, WebAuthnAuth calldata auth) external;
    function executeBatch(Call[] calldata calls, WebAuthnAuth calldata auth) external;
    function getNonce() external view returns (uint256);
    function getOwnerPubKey() external view returns (uint256 x, uint256 y);
}
