// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "./interfaces/IPassKeyWallet.sol";
import "./libraries/WebAuthnLib.sol";

/// @title PassKeyWallet - Smart contract wallet controlled by Passkey/WebAuthn
/// @notice No seed phrase needed. Use Face ID / fingerprint to sign transactions.
/// @dev Uses P256Verify precompile (0x100) on Polkadot Hub for signature verification.
///      Each wallet is owned by a single P-256 public key registered via WebAuthn.
contract PassKeyWallet is IPassKeyWallet {
    // --- Storage ---

    /// @notice Owner's P-256 public key coordinates
    uint256 public ownerPubKeyX;
    uint256 public ownerPubKeyY;

    /// @notice WebAuthn credential ID (for frontend to identify the correct passkey)
    bytes32 public credentialId;

    /// @notice Replay protection nonce (increments with each authenticated action)
    uint256 public nonce;

    /// @notice Whether the wallet has been initialized (prevents re-initialization)
    bool public initialized;

    /// @notice Social recovery guardians (EOA addresses that can help recover the wallet)
    mapping(address => bool) public isGuardian;
    uint256 public guardianCount;

    /// @notice Recovery request state
    struct RecoveryRequest {
        uint256 newPubKeyX;
        uint256 newPubKeyY;
        uint256 approvalCount;
        uint256 executeAfter;         // Timelock: earliest block.timestamp to execute
        bool executed;
        mapping(address => bool) hasApproved;
    }

    uint256 public recoveryNonce;
    mapping(uint256 => RecoveryRequest) public recoveryRequests;

    /// @notice Recovery requires majority of guardians (> guardianCount / 2)
    uint256 public constant RECOVERY_THRESHOLD_DENOMINATOR = 2;

    /// @notice Recovery timelock: must wait 2 days after initiation
    uint256 public constant RECOVERY_TIMELOCK = 2 days;

    // --- Modifiers ---

    modifier onlyInitialized() {
        require(initialized, "Wallet: not initialized");
        _;
    }

    modifier onlySelf() {
        require(msg.sender == address(this), "Wallet: only self");
        _;
    }

    // --- Initialization ---

    /// @notice Initialize the wallet with the owner's passkey public key
    /// @dev Called once by the factory after deployment. Cannot be called again.
    /// @param pubKeyX P-256 public key x coordinate
    /// @param pubKeyY P-256 public key y coordinate
    /// @param _credentialId WebAuthn credential ID hash
    function initialize(
        uint256 pubKeyX,
        uint256 pubKeyY,
        bytes32 _credentialId
    ) external override {
        require(!initialized, "Wallet: already initialized");
        require(pubKeyX != 0 && pubKeyY != 0, "Wallet: invalid public key");

        ownerPubKeyX = pubKeyX;
        ownerPubKeyY = pubKeyY;
        credentialId = _credentialId;
        initialized = true;
    }

    // --- Core Execution ---

    /// @notice Execute a single transaction after verifying passkey signature
    /// @dev The nonce is included in the signed hash to prevent replay attacks.
    ///      Nonce is incremented BEFORE execution to prevent reentrancy exploits.
    /// @param call The transaction to execute (target, value, data)
    /// @param auth WebAuthn authentication data (signature + authenticator/client metadata)
    function execute(
        Call calldata call,
        WebAuthnAuth calldata auth
    ) external override onlyInitialized {
        // Build the message that was signed (includes nonce, chain ID, and wallet address)
        bytes32 txHash = _hashTransaction(call, nonce);
        _verifySignature(txHash, auth);

        // Increment nonce before execution (CEI pattern for safety)
        nonce++;

        _executeCall(call);
    }

    /// @notice Execute multiple transactions in a single passkey authentication
    /// @param calls Array of transactions to execute
    /// @param auth WebAuthn authentication data
    function executeBatch(
        Call[] calldata calls,
        WebAuthnAuth calldata auth
    ) external override onlyInitialized {
        bytes32 batchHash = _hashBatchTransaction(calls, nonce);
        _verifySignature(batchHash, auth);

        nonce++;

        for (uint256 i = 0; i < calls.length; i++) {
            _executeCall(calls[i]);
        }
    }

    // --- Social Recovery ---

    /// @notice Add a guardian for social recovery (requires passkey signature)
    /// @param guardian Address of the EOA to add as guardian
    /// @param auth WebAuthn signature authorizing this action
    function addGuardian(address guardian, WebAuthnAuth calldata auth) external onlyInitialized {
        require(guardian != address(0), "Wallet: zero address");
        require(!isGuardian[guardian], "Wallet: already guardian");

        bytes32 actionHash = keccak256(abi.encode(
            address(this), block.chainid, "addGuardian", guardian, nonce
        ));
        _verifySignature(actionHash, auth);

        nonce++;
        isGuardian[guardian] = true;
        guardianCount++;

        emit GuardianAdded(guardian);
    }

    /// @notice Remove a guardian (requires passkey signature)
    /// @param guardian Address of the guardian to remove
    /// @param auth WebAuthn signature authorizing this action
    function removeGuardian(address guardian, WebAuthnAuth calldata auth) external onlyInitialized {
        require(isGuardian[guardian], "Wallet: not guardian");

        bytes32 actionHash = keccak256(abi.encode(
            address(this), block.chainid, "removeGuardian", guardian, nonce
        ));
        _verifySignature(actionHash, auth);

        nonce++;
        isGuardian[guardian] = false;
        guardianCount--;

        emit GuardianRemoved(guardian);
    }

    /// @notice Initiate key recovery (called by a guardian)
    /// @dev Starts the timelock. The calling guardian counts as the first approval.
    /// @param newPubKeyX New P-256 public key x coordinate
    /// @param newPubKeyY New P-256 public key y coordinate
    /// @return recoveryId The ID of the recovery request
    function initiateRecovery(
        uint256 newPubKeyX,
        uint256 newPubKeyY
    ) external onlyInitialized returns (uint256) {
        require(isGuardian[msg.sender], "Wallet: not guardian");
        require(newPubKeyX != 0 && newPubKeyY != 0, "Wallet: invalid key");

        uint256 rid = recoveryNonce++;
        RecoveryRequest storage req = recoveryRequests[rid];
        req.newPubKeyX = newPubKeyX;
        req.newPubKeyY = newPubKeyY;
        req.approvalCount = 1;
        req.hasApproved[msg.sender] = true;
        req.executeAfter = block.timestamp + RECOVERY_TIMELOCK;

        emit RecoveryInitiated(rid, newPubKeyX, newPubKeyY);
        return rid;
    }

    /// @notice Approve a recovery request (called by another guardian)
    /// @param recoveryId The ID of the recovery request to approve
    function approveRecovery(uint256 recoveryId) external onlyInitialized {
        require(isGuardian[msg.sender], "Wallet: not guardian");

        RecoveryRequest storage req = recoveryRequests[recoveryId];
        require(req.newPubKeyX != 0, "Wallet: invalid recovery");
        require(!req.executed, "Wallet: already executed");
        require(!req.hasApproved[msg.sender], "Wallet: already approved");

        req.hasApproved[msg.sender] = true;
        req.approvalCount++;
    }

    /// @notice Execute recovery after timelock and sufficient approvals
    /// @dev Anyone can call this once the conditions are met.
    /// @param recoveryId The ID of the recovery request to execute
    function executeRecovery(uint256 recoveryId) external onlyInitialized {
        RecoveryRequest storage req = recoveryRequests[recoveryId];
        require(!req.executed, "Wallet: already executed");
        require(req.newPubKeyX != 0, "Wallet: invalid recovery");
        require(block.timestamp >= req.executeAfter, "Wallet: timelock active");

        // Require strict majority of guardians: more than half
        uint256 threshold = (guardianCount / RECOVERY_THRESHOLD_DENOMINATOR) + 1;
        require(req.approvalCount >= threshold, "Wallet: insufficient approvals");

        req.executed = true;
        ownerPubKeyX = req.newPubKeyX;
        ownerPubKeyY = req.newPubKeyY;

        // Reset nonce to prevent old signed txs from being valid with the new key
        nonce = 0;

        emit RecoveryExecuted(recoveryId);
        emit OwnerKeyRotated(req.newPubKeyX, req.newPubKeyY);
    }

    // --- View Functions ---

    function getNonce() external view override returns (uint256) {
        return nonce;
    }

    function getOwnerPubKey() external view override returns (uint256 x, uint256 y) {
        return (ownerPubKeyX, ownerPubKeyY);
    }

    // --- Internal Functions ---

    /// @dev Verify WebAuthn signature against the owner's passkey
    function _verifySignature(bytes32 txHash, WebAuthnAuth calldata auth) internal view {
        bool valid = WebAuthnLib.verify(
            abi.encodePacked(txHash),   // challenge = raw bytes of the hash
            auth.authenticatorData,
            auth.clientDataJSON,
            auth.challengeIndex,
            auth.typeIndex,
            auth.r,
            auth.s,
            ownerPubKeyX,
            ownerPubKeyY
        );
        require(valid, "Wallet: invalid signature");
    }

    /// @dev Hash a single transaction with replay protection context
    function _hashTransaction(Call calldata call, uint256 _nonce) internal view returns (bytes32) {
        return keccak256(abi.encode(
            address(this),      // wallet address (prevents cross-wallet replay)
            block.chainid,      // chain ID (prevents cross-chain replay)
            _nonce,             // nonce (prevents same-chain replay)
            call.target,
            call.value,
            call.data
        ));
    }

    /// @dev Hash a batch transaction with replay protection context
    function _hashBatchTransaction(Call[] calldata calls, uint256 _nonce) internal view returns (bytes32) {
        return keccak256(abi.encode(
            address(this),
            block.chainid,
            _nonce,
            keccak256(abi.encode(calls))
        ));
    }

    /// @dev Execute a low-level call, reverting with the target's revert reason on failure
    function _executeCall(Call calldata call) internal {
        (bool success, bytes memory result) = call.target.call{value: call.value}(call.data);
        if (!success) {
            // Bubble up the revert reason from the target contract
            assembly {
                revert(add(result, 32), mload(result))
            }
        }
        emit Executed(call.target, call.value, call.data);
    }

    /// @notice Allow receiving native tokens (DOT on Polkadot Hub)
    receive() external payable {}
}
