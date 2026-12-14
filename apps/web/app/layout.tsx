import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "FrostCast",
  description: "Minutes until your hands get clumsy or reach frostbite risk. A screening aid, not a diagnosis.",
  manifest: "/manifest.webmanifest",
};
export const viewport: Viewport = { themeColor: "#0b2540", width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
