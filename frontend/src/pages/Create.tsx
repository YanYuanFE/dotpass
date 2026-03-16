import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { keccak256, encodePacked } from "viem";
import { createPasskey, type PasskeyCredential } from "@/lib/webauthn";
import { EXPLORER_URL, RELAYER_URL, STORAGE_KEYS } from "@/lib/config";

type Step = "init" | "registered" | "deploying" | "done";

export default function Create() {
  const navigate = useNavigate();
  const [step, setStep] = useState<Step>("init");
  const [credential, setCredential] = useState<PasskeyCredential | null>(null);
  const [walletAddress, setWalletAddress] = useState("");
  const [error, setError] = useState("");
  const [txHash, setTxHash] = useState("");

  const handleRegister = async () => {
    try {
      setError("");
      const cred = await createPasskey();
      setCredential(cred);
      setStep("registered");
    } catch (e: any) {
      setError(e.message || "Failed to create passkey");
    }
  };

  const handleDeploy = async () => {
    if (!credential) return;
    try {
      setError("");
      setStep("deploying");

      const credentialIdHash = keccak256(
        encodePacked(["string"], [credential.credentialId])
      );

      const res = await fetch(`${RELAYER_URL}/deploy`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          pubKeyX: credential.pubKeyX.toString(),
          pubKeyY: credential.pubKeyY.toString(),
          credentialId: credentialIdHash,
        }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Deployment failed");

      setTxHash(data.txHash);
      setWalletAddress(data.walletAddress);

      localStorage.setItem(
        STORAGE_KEYS.wallet,
        JSON.stringify({
          credentialId: credential.credentialId,
          credentialIdRaw: credential.credentialIdRaw,
          walletAddress: data.walletAddress,
          pubKeyX: credential.pubKeyX.toString(),
          pubKeyY: credential.pubKeyY.toString(),
        })
      );

      setStep("done");
    } catch (e: any) {
      setError(e.message || "Deployment failed");
      setStep("registered");
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center px-4">
      <div className="max-w-lg w-full space-y-6">
        <button
          onClick={() => navigate("/")}
          className="text-zinc-500 hover:text-white transition-colors text-sm"
        >
          ← Back
        </button>

        <h1 className="text-3xl font-bold">Create Wallet</h1>

        {/* Step 1: Register Passkey */}
        <div
          className={`bg-zinc-900 border rounded-2xl p-6 ${step === "init" ? "border-[#e6007a]" : "border-zinc-800"}`}
        >
          <div className="flex items-center gap-3 mb-3">
            <span
              className={`w-8 h-8 rounded-full flex items-center justify-center text-sm font-bold ${step !== "init" ? "bg-green-600" : "bg-[#e6007a]"}`}
            >
              {step !== "init" ? "✓" : "1"}
            </span>
            <h2 className="text-lg font-semibold">Register Passkey</h2>
          </div>
          {step === "init" && (
            <div className="space-y-4">
              <p className="text-zinc-400 text-sm">
                Use Face ID, Touch ID, or your device's biometric to create a
                passkey. No seed phrase needed.
              </p>
              <button
                onClick={handleRegister}
                className="w-full bg-[#e6007a] hover:bg-[#c90069] text-white font-medium py-3 rounded-xl transition-colors"
              >
                🔐 Register Passkey
              </button>
            </div>
          )}
          {credential && step !== "init" && (
            <p className="text-green-400 text-sm mt-2">
              Passkey registered. Public key:{" "}
              {credential.pubKeyX.toString(16).slice(0, 12)}...
            </p>
          )}
        </div>

        {/* Step 2: Deploy via Relayer (gasless) */}
        {step !== "init" && (
          <div
            className={`bg-zinc-900 border rounded-2xl p-6 ${step === "registered" ? "border-[#e6007a]" : "border-zinc-800"}`}
          >
            <div className="flex items-center gap-3 mb-3">
              <span
                className={`w-8 h-8 rounded-full flex items-center justify-center text-sm font-bold ${step === "done" ? "bg-green-600" : "bg-[#e6007a]"}`}
              >
                {step === "done" ? "✓" : "2"}
              </span>
              <h2 className="text-lg font-semibold">Deploy Wallet</h2>
            </div>

            {step === "registered" && (
              <div className="space-y-4">
                <p className="text-zinc-400 text-sm">
                  Your wallet contract will be deployed on Polkadot Hub. Gas
                  fees are sponsored by the DotPass relayer — no tokens needed.
                </p>
                <button
                  onClick={handleDeploy}
                  className="w-full bg-[#e6007a] hover:bg-[#c90069] text-white font-medium py-3 rounded-xl transition-colors"
                >
                  Deploy Wallet (Gasless)
                </button>
              </div>
            )}

            {step === "deploying" && (
              <div className="text-center py-4">
                <div className="animate-spin text-2xl mb-2">⏳</div>
                <p className="text-zinc-400 text-sm">
                  Deploying to Polkadot Hub Testnet...
                </p>
                {txHash && (
                  <a
                    href={`${EXPLORER_URL}/tx/${txHash}`}
                    target="_blank"
                    className="text-[#e6007a] text-xs mt-2 block hover:underline"
                  >
                    View transaction →
                  </a>
                )}
              </div>
            )}

            {step === "done" && (
              <div className="space-y-3">
                <p className="text-green-400 text-sm">Wallet deployed!</p>
                <div className="bg-zinc-800 rounded-xl p-3">
                  <p className="text-xs text-zinc-500 mb-1">Wallet Address</p>
                  <p className="text-sm font-mono break-all">{walletAddress}</p>
                </div>
                <a
                  href={`${EXPLORER_URL}/address/${walletAddress}`}
                  target="_blank"
                  className="text-[#e6007a] text-sm hover:underline block"
                >
                  View on Explorer →
                </a>
              </div>
            )}
          </div>
        )}

        {step === "done" && (
          <button
            onClick={() => navigate("/wallet")}
            className="w-full bg-[#e6007a] hover:bg-[#c90069] text-white font-medium py-3 rounded-xl transition-colors"
          >
            Go to Wallet →
          </button>
        )}

        {error && (
          <p className="text-red-400 text-sm bg-red-950 border border-red-900 rounded-xl p-3">
            {error}
          </p>
        )}
      </div>
    </div>
  );
}
