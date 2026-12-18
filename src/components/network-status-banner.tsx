"use client";

import { useEffect, useState } from "react";
import { Wifi, WifiOff } from "lucide-react";
import { useLanguage } from "@/providers/language-provider";

export function NetworkStatusBanner() {
  const { language } = useLanguage();
  const [offline, setOffline] = useState(false);
  const [justReconnected, setJustReconnected] = useState(false);

  useEffect(() => {
    let reconnectTimer: number | null = null;

    const handleOffline = () => {
      setOffline(true);
      setJustReconnected(false);
    };

    const handleOnline = () => {
      setOffline(false);
      setJustReconnected(true);
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
      reconnectTimer = window.setTimeout(() => setJustReconnected(false), 3500);
    };

    if (typeof navigator !== "undefined" && !navigator.onLine) {
      // Sync initial offline state if page opened without network.
      reconnectTimer = window.setTimeout(() => setOffline(true), 0);
    }

    window.addEventListener("offline", handleOffline);
    window.addEventListener("online", handleOnline);

    return () => {
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
      window.removeEventListener("offline", handleOffline);
      window.removeEventListener("online", handleOnline);
    };
  }, []);

  if (!offline && !justReconnected) return null;

  return (
    <div
      className={`network-banner ${offline ? "is-offline" : "is-online"}`}
      role="status"
      aria-live="assertive"
    >
      {offline ? <WifiOff size={16} /> : <Wifi size={16} />}
      <span>
        {offline
          ? language === "pt"
            ? "Sem conexão com a internet — tentando reconectar..."
            : "No internet connection — trying to reconnect..."
          : language === "pt"
            ? "Conexão restabelecida!"
            : "Connection restored!"}
      </span>
    </div>
  );
}
