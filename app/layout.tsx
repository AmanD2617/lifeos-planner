import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "LifeOS",
  description: "A private space for daily practice, week planning and applications.",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
  appleWebApp: { capable: true, title: "LifeOS" },
  icons: { apple: "/lifeos-192.png" },
};

export const viewport: Viewport = { themeColor: "#133c37" };

export default function Layout({ children }: { children: React.ReactNode }) {
  return <html lang="en"><body>{children}</body></html>;
}
