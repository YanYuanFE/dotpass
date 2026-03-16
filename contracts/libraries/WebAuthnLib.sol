// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title WebAuthnLib - WebAuthn signature verification using P256Verify precompile
/// @notice Verifies WebAuthn/Passkey signatures on Polkadot Hub
/// @dev References: Base webauthn-sol, Daimo p256-verifier, OpenZeppelin P256
library WebAuthnLib {
    /// @notice P256Verify precompile address on Polkadot Hub (RIP-7212)
    address constant P256_VERIFIER = address(0x100);

    /// @notice P-256 curve order n
    uint256 constant P256_N = 0xFFFFFFFF00000000FFFFFFFFFFFFFFFFBCE6FAADA7179E84F3B9CAC2FC632551;

    /// @notice P-256 curve order n/2 (for signature malleability check)
    uint256 constant P256_N_DIV_2 = 0x7FFFFFFF800000007FFFFFFFFFFFFFFFDE737D56D38BCF4279DCE5617E3192A8;

    /// @notice Verify a WebAuthn authentication assertion
    /// @param challenge The original challenge bytes (e.g., abi.encodePacked(txHash))
    /// @param authenticatorData Raw authenticator data bytes (min 37 bytes)
    /// @param clientDataJSON Client data JSON string from WebAuthn
    /// @param challengeIndex Byte offset of "challenge" field in clientDataJSON
    /// @param typeIndex Byte offset of "type" field in clientDataJSON
    /// @param r Signature component r
    /// @param s Signature component s
    /// @param pubKeyX Public key x coordinate
    /// @param pubKeyY Public key y coordinate
    /// @return valid True if the signature is valid
    function verify(
        bytes memory challenge,
        bytes memory authenticatorData,
        string memory clientDataJSON,
        uint256 challengeIndex,
        uint256 typeIndex,
        uint256 r,
        uint256 s,
        uint256 pubKeyX,
        uint256 pubKeyY
    ) internal view returns (bool valid) {
        // 1. Validate authenticatorData length (min 37 bytes: 32 rpIdHash + 1 flags + 4 signCount)
        if (authenticatorData.length < 37) return false;

        // 2. Check User Present (UP) flag is set (bit 0 of flags byte at offset 32)
        //    UP is required by WebAuthn spec for authentication assertions.
        if (authenticatorData[32] & 0x01 != 0x01) return false;

        // 3. User Verified (UV) flag (bit 2) - we don't require it, some authenticators
        //    don't set UV. The UP flag is sufficient for our use case.

        // 4. Verify clientDataJSON contains correct type: "webauthn.get"
        //    This confirms this is an authentication assertion, not a registration.
        {
            bytes memory expectedType = bytes('"type":"webauthn.get"');
            if (!_checkSubstring(bytes(clientDataJSON), expectedType, typeIndex)) return false;
        }

        // 5. Verify clientDataJSON contains the challenge (base64url encoded, no padding)
        {
            bytes memory challengeBase64 = _base64UrlEncode(challenge);
            bytes memory expectedChallenge = abi.encodePacked('"challenge":"', challengeBase64, '"');
            if (!_checkSubstring(bytes(clientDataJSON), expectedChallenge, challengeIndex)) return false;
        }

        // 6. Compute the signed message per WebAuthn spec:
        //    message = SHA-256(authenticatorData || SHA-256(clientDataJSON))
        bytes32 clientDataHash = sha256(bytes(clientDataJSON));
        bytes32 messageHash = sha256(abi.encodePacked(authenticatorData, clientDataHash));

        // 7. Verify the P-256 signature via precompile
        valid = verifyP256(messageHash, r, s, pubKeyX, pubKeyY);
    }

    /// @notice Verify a raw P-256 signature using the precompile at 0x100
    /// @dev Can be used directly if you already have the message hash and want to skip
    ///      the full WebAuthn envelope checks.
    /// @param messageHash SHA-256 hash of the signed message
    /// @param r Signature component r
    /// @param s Signature component s
    /// @param x Public key x coordinate
    /// @param y Public key y coordinate
    /// @return True if the signature is valid
    function verifyP256(
        bytes32 messageHash,
        uint256 r,
        uint256 s,
        uint256 x,
        uint256 y
    ) internal view returns (bool) {
        // Validate r and s are in the valid range (0, n)
        if (r == 0 || r >= P256_N) return false;
        if (s == 0 || s >= P256_N) return false;

        // Enforce signature non-malleability: s must be in lower half of curve order.
        // For any valid (r, s), (r, n-s) is also valid. We require s <= n/2.
        if (s > P256_N_DIV_2) return false;

        // Call P256Verify precompile: input = hash || r || s || x || y (160 bytes)
        // Returns uint256(1) on valid signature, empty bytes on invalid.
        bytes memory input = abi.encodePacked(messageHash, r, s, x, y);

        (bool success, bytes memory output) = P256_VERIFIER.staticcall(input);

        // Precompile returns empty on invalid signature (success=true but no data),
        // or success=false if the precompile itself failed.
        if (!success || output.length < 32) return false;
        return abi.decode(output, (uint256)) == 1;
    }

    /// @notice Check that `expected` appears at `offset` in `data`
    /// @return True if the substring matches
    function _checkSubstring(
        bytes memory data,
        bytes memory expected,
        uint256 offset
    ) private pure returns (bool) {
        if (offset + expected.length > data.length) return false;
        for (uint256 i = 0; i < expected.length; i++) {
            if (data[offset + i] != expected[i]) return false;
        }
        return true;
    }

    /// @notice Base64URL encode without padding (RFC 4648 section 5)
    /// @dev WebAuthn challenges are base64url-encoded in clientDataJSON
    function _base64UrlEncode(bytes memory data) private pure returns (bytes memory) {
        bytes memory TABLE = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
        uint256 len = data.length;
        if (len == 0) return "";

        // Each 3-byte chunk produces 4 base64 characters
        uint256 encodedLen = 4 * ((len + 2) / 3);
        bytes memory result = new bytes(encodedLen);

        uint256 i = 0;
        uint256 j = 0;
        while (i < len) {
            uint256 a = uint8(data[i++]);
            uint256 b = i < len ? uint8(data[i++]) : 0;
            uint256 c = i < len ? uint8(data[i++]) : 0;

            uint256 triple = (a << 16) | (b << 8) | c;

            result[j++] = TABLE[(triple >> 18) & 0x3F];
            result[j++] = TABLE[(triple >> 12) & 0x3F];
            result[j++] = TABLE[(triple >> 6) & 0x3F];
            result[j++] = TABLE[triple & 0x3F];
        }

        // Strip padding characters (base64url has no padding)
        uint256 padding = (3 - (len % 3)) % 3;
        assembly {
            mstore(result, sub(mload(result), padding))
        }

        return result;
    }
}
