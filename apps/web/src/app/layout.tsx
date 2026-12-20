import type { Metadata, Viewport } from "next";
import "@fontsource-variable/manrope/wght.css";
import "@fontsource/cormorant-garamond/latin-600.css";
import "@fontsource/cormorant-garamond/latin-600-italic.css";
import "./globals.css";

export const metadata: Metadata = {
  title: "NOVA · Assistant personnel",
  description: "Essaie la commande vocale en français avec une transcription sur ton appareil.",
  manifest: "/manifest.webmanifest",
  icons: { icon: "/nova-192.png", apple: "/nova-180.png" },
  appleWebApp: { capable: true, title: "NOVA" },
};
export const viewport: Viewport = { themeColor: "#103b3c", viewportFit: "cover" };

export default function Layout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="fr-CA">
      <body>{children}</body>
    </html>
  );
}
