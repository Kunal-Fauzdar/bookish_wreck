import type { Metadata, Viewport } from "next";
import { Cinzel, Cormorant_Garamond, IM_Fell_English, IM_Fell_English_SC } from "next/font/google";
import Toaster from "@/components/Toaster";
import "./globals.css";

const cinzel = Cinzel({ subsets: ["latin"], weight: ["500", "700"], variable: "--nf-cinzel" });
const cormorant = Cormorant_Garamond({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  style: ["normal", "italic"],
  variable: "--nf-cormorant",
});
const fell = IM_Fell_English({ subsets: ["latin"], weight: "400", style: ["normal", "italic"], variable: "--nf-fell" });
const fellSC = IM_Fell_English_SC({ subsets: ["latin"], weight: "400", variable: "--nf-fell-sc" });

export const metadata: Metadata = {
  title: "The Reading Room",
  description: "A private library for your PDF volumes — remembers your page, turns leaves, and reads aloud.",
};

export const viewport: Viewport = {
  themeColor: "#2a160d",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en-GB" className={`${cinzel.variable} ${cormorant.variable} ${fell.variable} ${fellSC.variable}`}>
      <body>
        {children}
        <Toaster />
      </body>
    </html>
  );
}
