import type { Metadata, Viewport } from "next";
import { PwaBootstrap } from "@/components/InstallApp";
import "./globals.css";

const THEME_INIT_SCRIPT = `(()=>{try{var v=localStorage.getItem('lifeos-theme');var r=document.documentElement;if(v==='light'||v==='dark'){r.dataset.theme=v;}else{r.removeAttribute('data-theme');}}catch{}})();`;

export const metadata: Metadata = {
  title: "LifeOS",
  description: "A private space for daily practice, week planning and applications.",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
  appleWebApp: { capable: true, title: "LifeOS" },
  icons: { apple: "/lifeos-192.png" },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#F7F6F3" },
    { media: "(prefers-color-scheme: dark)", color: "#0E1015" },
  ],
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body>
        <PwaBootstrap />
        {children}
      </body>
    </html>
  );
}
