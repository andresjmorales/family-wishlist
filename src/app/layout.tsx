import type { Metadata, Viewport } from "next";
import "@fontsource-variable/bricolage-grotesque";
import "@fontsource-variable/figtree";
import { preview } from "@/lib/preview";
import "./globals.css";

export const metadata: Metadata = {
  ...preview("Hushlist", "Everyone's wishlists in one place, without spoiling the surprise."),
  appleWebApp: { capable: true, title: "Hushlist" },
  robots: { index: false, follow: false },
};
export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover", themeColor: [{ media: "(prefers-color-scheme: dark)", color: "#11132a" }, { color: "#eef0f7" }] };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
