import { useEffect, useRef } from "react";
import { captchaKey } from "@/auth/client";

type Widget = {
  render(
    element: HTMLElement,
    options: {
      sitekey: string;
      size: "compact" | "flexible";
      callback: (token: string) => void;
      "expired-callback": () => void;
      "error-callback": () => void;
      "timeout-callback": () => void;
    },
  ): string;
  remove(id: string): void;
};

// Monté uniquement sur demande du visiteur, en mode de démonstration public.
export function Challenge({
  verified,
  failed,
}: {
  verified: (token: string) => void;
  failed: () => void;
}) {
  const target = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const page = window as Window & { turnstile?: Widget };
    const script = document.createElement("script");
    let widgetId: string | undefined;
    let live = true;
    const expire = () => {
      if (live) failed();
    };
    const timeout = window.setTimeout(expire, 15_000);
    function mount() {
      if (!live) return;
      window.clearTimeout(timeout);
      if (!page.turnstile || !target.current) return expire();
      try {
        widgetId = page.turnstile.render(target.current, {
          sitekey: captchaKey,
          size: target.current.clientWidth < 300 ? "compact" : "flexible",
          callback: (token) => {
            if (live) verified(token);
          },
          "error-callback": expire,
          "expired-callback": expire,
          "timeout-callback": expire,
        });
      } catch {
        expire();
      }
    }
    if (page.turnstile) mount();
    else {
      script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
      script.async = true;
      script.onload = mount;
      script.onerror = expire;
      document.head.appendChild(script);
    }
    return () => {
      live = false;
      window.clearTimeout(timeout);
      if (widgetId) page.turnstile?.remove(widgetId);
      script.remove();
    };
  }, [verified, failed]);

  return <div ref={target} />;
}
