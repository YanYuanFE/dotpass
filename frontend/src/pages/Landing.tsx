import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { keccak256, encodePacked } from "viem";
import { discoverPasskey } from "@/lib/webauthn";
import { publicClient } from "@/lib/client";
import { walletFactoryAbi, passKeyWalletAbi } from "@/lib/abi";
import { STORAGE_KEYS, FACTORY_ADDRESS, RELAYER_URL } from "@/lib/config";

export default function Landing() {
  const navigate = useNavigate();
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const handleAccess = async () => {
    // If already saved in localStorage, go directly
    const saved = localStorage.getItem(STORAGE_KEYS.wallet);
    if (saved) {
      navigate("/wallet");
      return;
    }

    // Otherwise, discover passkey and recover wallet from chain
    try {
      setError("");
      setLoading(true);

      // 1. Authenticate with existing passkey (shows all passkeys for this domain)
      const { credentialId, credentialIdRaw } = await discoverPasskey();

      // 2. Query factory for wallet address
      const credentialIdHash = keccak256(
        encodePacked(["string"], [credentialId])
      );

      const walletAddress = await publicClient.readContract({
        address: FACTORY_ADDRESS,
        abi: walletFactoryAbi,
        functionName: "getWalletByCredential",
        args: [credentialIdHash],
      });

      if (
        !walletAddress ||
        walletAddress === "0x0000000000000000000000000000000000000000"
      ) {
        setError(
          "No wallet found for this passkey. Please create a new wallet."
        );
        return;
      }

      // 3. Read public key from wallet contract
      const [pubKeyX, pubKeyY] = await publicClient.readContract({
        address: walletAddress,
        abi: passKeyWalletAbi,
        functionName: "getOwnerPubKey",
      });

      // 4. Save to localStorage
      localStorage.setItem(
        STORAGE_KEYS.wallet,
        JSON.stringify({
          credentialId,
          credentialIdRaw,
          walletAddress,
          pubKeyX: pubKeyX.toString(),
          pubKeyY: pubKeyY.toString(),
        })
      );

      navigate("/wallet");
    } catch (e: any) {
      if (e.name === "NotAllowedError") {
        setError("Authentication cancelled.");
      } else {
        setError(e.message || "Failed to recover wallet");
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col items-center justify-center px-4">
      <div className="max-w-lg text-center space-y-8">
        <div className="space-y-2">
          <img src="/logo.png" alt="DotPass" className="w-32 h-32 mx-auto" />
          <h1 className="text-5xl font-bold tracking-tight">
            Dot<span className="text-[#e6007a]">Pass</span>
          </h1>
          <p className="text-zinc-400 text-lg">One Touch to Polkadot</p>
        </div>

        <p className="text-zinc-500 text-base leading-relaxed">
          The first passkey wallet on Polkadot Hub.
          <br />
          No seed phrase. No browser extension.
          <br />
          Just your fingerprint.
        </p>

        <div className="flex flex-col sm:flex-row gap-4 justify-center">
          <button
            onClick={() => navigate("/create")}
            className="bg-[#e6007a] hover:bg-[#c90069] text-white font-medium px-8 py-3 rounded-xl transition-colors"
          >
            Create Wallet
          </button>
          <button
            onClick={handleAccess}
            disabled={loading}
            className="bg-zinc-800 hover:bg-zinc-700 text-white font-medium px-8 py-3 rounded-xl border border-zinc-700 transition-colors disabled:opacity-50"
          >
            {loading ? "🔐 Verifying..." : "Access Wallet"}
          </button>
        </div>

        {error && (
          <p className="text-yellow-400 text-sm bg-yellow-950 border border-yellow-900 rounded-xl px-4 py-3">
            {error}
          </p>
        )}

        <div className="flex items-center justify-center gap-2 text-zinc-600 text-sm">
          <span className="inline-block w-2 h-2 rounded-full bg-green-500"></span>
          Polkadot Hub Testnet
        </div>
      </div>
    </div>
  );
}
