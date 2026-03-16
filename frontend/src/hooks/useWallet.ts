import { useState, useEffect, useCallback } from "react";
import { formatEther } from "viem";
import { publicClient } from "@/lib/client";
import { STORAGE_KEYS, type StoredWallet } from "@/lib/config";

export function useWallet() {
  const [wallet, setWallet] = useState<StoredWallet | null>(null);
  const [balance, setBalance] = useState<string>("0");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const saved = localStorage.getItem(STORAGE_KEYS.wallet);
    if (saved) setWallet(JSON.parse(saved));
    setLoading(false);
  }, []);

  const saveWallet = useCallback((data: StoredWallet) => {
    localStorage.setItem(STORAGE_KEYS.wallet, JSON.stringify(data));
    setWallet(data);
  }, []);

  const clearWallet = useCallback(() => {
    localStorage.removeItem(STORAGE_KEYS.wallet);
    setWallet(null);
  }, []);

  const fetchBalance = useCallback(async () => {
    if (!wallet?.walletAddress) return;
    try {
      const bal = await publicClient.getBalance({ address: wallet.walletAddress as `0x${string}` });
      setBalance(formatEther(bal));
    } catch { setBalance("0"); }
  }, [wallet?.walletAddress]);

  useEffect(() => {
    fetchBalance();
    if (!wallet?.walletAddress) return;
    const interval = setInterval(fetchBalance, 10000);
    return () => clearInterval(interval);
  }, [fetchBalance, wallet?.walletAddress]);

  return { wallet, balance, loading, saveWallet, clearWallet, fetchBalance };
}
