import type { Metadata, Viewport } from "next";
import "@fontsource-variable/alegreya/wght.css";
import "@fontsource-variable/alegreya/wght-italic.css";
import "@fontsource/alegreya-sans/latin-400.css";
import "@fontsource/alegreya-sans/latin-500.css";
import "@fontsource/alegreya-sans/latin-700.css";
import { Offline } from "@/components/offline";
import "./globals.css";

export const metadata: Metadata = {
  title: "NOVA, ta journée de vive voix",
  description: "Commande vocale en français, avec une transcription faite sur ton appareil.",
  manifest: "/manifest.webmanifest",
  icons: { icon: "/nova-192.png", apple: "/nova-180.png" },
  appleWebApp: { capable: true, title: "NOVA" },
};
export const viewport: Viewport = { themeColor: "#4a2f18", viewportFit: "cover" };

export default function Layout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="fr-CA">
      <body>
        {children}
        <Offline />
      </body>
    </html>
  );
}
