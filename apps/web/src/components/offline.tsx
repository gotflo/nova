"use client";

import { useEffect } from "react";

/** La page hors ligne est prête, que l'on entre par l'accueil ou par l'espace. */
export function Offline() {
  useEffect(() => {
    if (process.env.NODE_ENV === "production" && "serviceWorker" in navigator)
      void navigator.serviceWorker.register("/sw.js").catch(() => {
        /* L'accès hors ligne est indisponible. */
      });
  }, []);
  return null;
}
