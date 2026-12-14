import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "Solana Quantum Radar: Post-Quantum Readiness Scanner",
  description:
    "Scan any Solana address for post-quantum exposure: Ed25519 key exposure, PDA immunity, value at risk, and upgrade/mint authority risk, aligned with Solana's post-quantum roadmap.",
  openGraph: {
    title: "Solana Quantum Radar",
    description: "On Solana, your address is your public key. Check your post-quantum exposure.",
    type: "website",
  },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
