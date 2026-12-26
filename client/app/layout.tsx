import type { Metadata, Viewport } from "next";
import { DM_Sans, Playfair_Display } from "next/font/google";
import { preconnect } from "react-dom";
import { Providers } from "@/providers/Providers";
import "./globals.css";

const dmSans = DM_Sans({
  variable: "--font-dm-sans",
  subsets: ["latin"],
  display: "swap",
  weight: ["300", "400", "500", "600", "700"],
});

const playfairDisplay = Playfair_Display({
  variable: "--font-playfair-display",
  subsets: ["latin"],
  display: "swap",
  style: ["normal", "italic"],
  weight: ["400", "500", "600", "700"],
});

export const metadata: Metadata = {
  // Shared links need a full address for their picture.
  metadataBase: new URL("https://mylove-s5ea.onrender.com"),
  title: "Our Space",
  applicationName: "Our Space",
  appleWebApp: { capable: true, title: "Our Space" },
  description: "A private digital home built only for the two of us. Filled with memories, surprises, dreams, letters, and love.",
  keywords: ["love", "couple", "memories", "private", "home"],
  robots: "noindex, nofollow",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#FDF6F0" },
    { media: "(prefers-color-scheme: dark)", color: "#0F0A1A" },
  ],
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  // Opens the connection to the preferred API early. The others are left asleep.
  const api = process.env.NEXT_PUBLIC_API_URL?.split(",")[0].trim();
  if (api?.startsWith("http")) preconnect(new URL(api).origin, { crossOrigin: "anonymous" });

  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${dmSans.variable} ${playfairDisplay.variable} overflow-x-hidden`}
    >
      <body className="min-h-dvh antialiased overflow-x-hidden" suppressHydrationWarning>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
