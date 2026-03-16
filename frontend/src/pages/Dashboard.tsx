import { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { parseEther, keccak256, encodeAbiParameters } from "viem";
import { useWallet } from "@/hooks/useWallet";
import { signWithPasskey } from "@/lib/webauthn";
import { EXPLORER_URL, CHAIN_ID, RELAYER_URL } from "@/lib/config";

export default function Dashboard() {
  const navigate = useNavigate();
  const { wallet, balance, loading, clearWallet, fetchBalance } = useWallet();
  const [showSend, setShowSend] = useState(false);
  const [recipient, setRecipient] = useState("");
  const [amount, setAmount] = useState("");
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState("");
  const [lastTx, setLastTx] = useState("");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!loading && !wallet) navigate("/");
  }, [loading, wallet, navigate]);

  if (loading || !wallet)
    return (
      <div className="min-h-screen flex items-center justify-center text-zinc-500">
        Loading...
      </div>
    );

  const copyAddress = () => {
    navigator.clipboard.writeText(wallet.walletAddress);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleSend = async () => {
    if (!recipient || !amount) return;
    try {
      setSending(true);
      setSendError("");
      setLastTx("");

      const walletAddr = wallet.walletAddress as `0x${string}`;
      const target = recipient as `0x${string}`;
      const value = parseEther(amount);

      // Get nonce from relayer
      const nonceRes = await fetch(`${RELAYER_URL}/nonce/${walletAddr}`);
      const { nonce } = await nonceRes.json();

      // Build transaction hash (must match Solidity)
      const txHash = keccak256(
        encodeAbiParameters(
          [
            { type: "address" },
            { type: "uint256" },
            { type: "uint256" },
            { type: "address" },
            { type: "uint256" },
            { type: "bytes" },
          ],
          [walletAddr, BigInt(CHAIN_ID), BigInt(nonce), target, value, "0x"]
        )
      );

      // Convert hash to bytes for WebAuthn challenge
      const challengeBytes = new Uint8Array(32);
      const hashClean = txHash.slice(2);
      for (let i = 0; i < 32; i++) {
        challengeBytes[i] = parseInt(hashClean.slice(i * 2, i * 2 + 2), 16);
      }

      // Sign with passkey (Face ID / Touch ID)
      const auth = await signWithPasskey(
        wallet.credentialIdRaw,
        challengeBytes
      );

      // Send to relayer (gasless)
      const res = await fetch(`${RELAYER_URL}/relay`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          walletAddress: walletAddr,
          call: {
            target,
            value: value.toString(),
            data: "0x",
          },
          auth: {
            authenticatorData: auth.authenticatorData,
            clientDataJSON: auth.clientDataJSON,
            challengeIndex: auth.challengeIndex.toString(),
            typeIndex: auth.typeIndex.toString(),
            r: auth.r.toString(),
            s: auth.s.toString(),
          },
        }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Transaction failed");

      setLastTx(data.txHash);
      setShowSend(false);
      setRecipient("");
      setAmount("");
      fetchBalance();
    } catch (e: any) {
      setSendError(e.message?.slice(0, 200) || "Transaction failed");
    } finally {
      setSending(false);
    }
  };

  const disconnect = () => {
    clearWallet();
    navigate("/");
  };

  return (
    <div className="min-h-screen px-4 py-8 max-w-lg mx-auto space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <img src="/logo.png" alt="DotPass" className="w-10 h-10 brightness-125" />
          <h1 className="text-2xl font-bold">
            Dot<span className="text-[#e6007a]">Pass</span>
          </h1>
        </div>
        <span className="text-xs bg-yellow-900 text-yellow-300 px-2 py-1 rounded-full">
          Testnet
        </span>
      </div>

      {/* Balance Card */}
      <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-6 text-center space-y-4">
        <p className="text-zinc-500 text-sm">Total Balance</p>
        <p className="text-4xl font-bold">
          {parseFloat(balance).toFixed(4)}{" "}
          <span className="text-xl text-zinc-400">PAS</span>
        </p>

        <div className="flex gap-3 justify-center">
          <button
            onClick={() => setShowSend(true)}
            className="bg-[#e6007a] hover:bg-[#c90069] text-white px-6 py-2.5 rounded-xl font-medium transition-colors"
          >
            Send
          </button>
          <button
            onClick={copyAddress}
            className="bg-zinc-800 hover:bg-zinc-700 text-white px-6 py-2.5 rounded-xl font-medium border border-zinc-700 transition-colors"
          >
            {copied ? "Copied!" : "Receive"}
          </button>
        </div>
      </div>

      {/* Wallet Info */}
      <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-4 space-y-3">
        <div>
          <p className="text-zinc-500 text-xs mb-1">Wallet Address</p>
          <p
            className="font-mono text-sm break-all cursor-pointer hover:text-[#e6007a] transition-colors"
            onClick={copyAddress}
          >
            {wallet.walletAddress}
          </p>
        </div>
        <div className="flex items-center justify-between">
          <a
            href={`${EXPLORER_URL}/address/${wallet.walletAddress}`}
            target="_blank"
            className="text-[#e6007a] text-sm hover:underline"
          >
            View on Explorer →
          </a>
          <a
            href="https://faucet.polkadot.io/"
            target="_blank"
            className="text-zinc-400 hover:text-white text-sm transition-colors"
          >
            Get testnet PAS →
          </a>
        </div>
      </div>

      {/* Last TX */}
      {lastTx && (
        <div className="bg-green-950 border border-green-900 rounded-2xl p-4">
          <p className="text-green-400 text-sm mb-1">Transaction sent!</p>
          <a
            href={`${EXPLORER_URL}/tx/${lastTx}`}
            target="_blank"
            className="text-green-300 text-xs font-mono hover:underline break-all"
          >
            {lastTx}
          </a>
        </div>
      )}

      {/* Send Modal */}
      {showSend && (
        <div className="fixed inset-0 bg-black/60 flex items-center justify-center px-4 z-50">
          <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-6 max-w-md w-full space-y-4">
            <div className="flex justify-between items-center">
              <h2 className="text-xl font-bold">Send PAS</h2>
              <button
                onClick={() => {
                  setShowSend(false);
                  setSendError("");
                }}
                className="text-zinc-500 hover:text-white text-2xl"
              >
                &times;
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="text-zinc-400 text-sm mb-1 block">
                  Recipient
                </label>
                <input
                  value={recipient}
                  onChange={(e) => setRecipient(e.target.value)}
                  placeholder="0x..."
                  className="w-full bg-zinc-800 border border-zinc-700 rounded-xl px-4 py-3 text-white placeholder-zinc-500 focus:outline-none focus:border-[#e6007a] transition-colors text-sm font-mono"
                />
              </div>
              <div>
                <label className="text-zinc-400 text-sm mb-1 block">
                  Amount (PAS)
                </label>
                <input
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  type="number"
                  step="0.001"
                  placeholder="0.0"
                  className="w-full bg-zinc-800 border border-zinc-700 rounded-xl px-4 py-3 text-white placeholder-zinc-500 focus:outline-none focus:border-[#e6007a] transition-colors text-sm"
                />
              </div>
            </div>

            {sendError && (
              <p className="text-red-400 text-sm">{sendError}</p>
            )}

            <button
              onClick={handleSend}
              disabled={sending || !recipient || !amount}
              className="w-full bg-[#e6007a] hover:bg-[#c90069] text-white font-medium py-3 rounded-xl transition-colors disabled:opacity-50"
            >
              {sending ? "🔐 Signing with Passkey..." : "🔐 Sign & Send"}
            </button>

            <p className="text-zinc-600 text-xs text-center">
              Sign with Face ID / fingerprint. Gas is sponsored by DotPass.
            </p>
          </div>
        </div>
      )}

      {/* Disconnect */}
      <button
        onClick={disconnect}
        className="w-full text-zinc-600 hover:text-red-400 text-sm transition-colors py-2"
      >
        Disconnect Wallet
      </button>
    </div>
  );
}
