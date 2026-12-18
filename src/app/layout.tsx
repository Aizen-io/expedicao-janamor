import type { Metadata, Viewport } from "next";
import "./globals.css";
import { NetworkStatusBanner } from "@/components/network-status-banner";
import { AuthProvider } from "@/providers/auth-provider";
import { LanguageProvider } from "@/providers/language-provider";

export const metadata: Metadata = {
  title: "Expedição | Janamor",
  description: "Central de solicitações de expedição da Janamor",
  applicationName: "Expedição",
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "Expedição",
  },
  icons: {
    icon: [
      { url: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icon.svg", type: "image/svg+xml" },
    ],
    apple: "/icon-192.png",
  },
  other: {
    google: "notranslate",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#142536",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="pt-BR" translate="no" suppressHydrationWarning>
      <body className="notranslate">
        <LanguageProvider>
          <NetworkStatusBanner />
          <AuthProvider>{children}</AuthProvider>
        </LanguageProvider>
      </body>
    </html>
  );
}
