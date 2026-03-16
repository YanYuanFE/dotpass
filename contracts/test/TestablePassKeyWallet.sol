// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "../PassKeyWallet.sol";

/// @title TestablePassKeyWallet - PassKeyWallet with test helpers for Hardhat
/// @notice Adds guardian management functions that bypass WebAuthn signature checks.
///         ONLY for testing. Never deploy this to production.
/// @dev Since the P256Verify precompile doesn't exist on Hardhat's local network,
///      we need a way to set up guardians for testing the recovery flow.
contract TestablePassKeyWallet is PassKeyWallet {
    /// @notice Add a guardian without requiring a WebAuthn signature (TEST ONLY)
    function testAddGuardian(address guardian) external onlyInitialized {
        require(guardian != address(0), "Wallet: zero address");
        require(!isGuardian[guardian], "Wallet: already guardian");

        isGuardian[guardian] = true;
        guardianCount++;
        emit GuardianAdded(guardian);
    }

    /// @notice Remove a guardian without requiring a WebAuthn signature (TEST ONLY)
    function testRemoveGuardian(address guardian) external onlyInitialized {
        require(isGuardian[guardian], "Wallet: not guardian");

        isGuardian[guardian] = false;
        guardianCount--;
        emit GuardianRemoved(guardian);
    }
}
