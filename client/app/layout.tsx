import type { Metadata, Viewport } from "next";
import { DM_Sans, Roboto_Mono, Playfair_Display } from "next/font/google";
import { preconnect } from "react-dom";
import { Providers } from "@/providers/Providers";
import "./globals.css";

const dmSans = DM_Sans({
  variable: "--font-dm-sans",
  subsets: ["latin"],
  display: "swap",
  weight: ["400", "500", "600", "700"],
});

const playfairDisplay = Playfair_Display({
  variable: "--font-playfair-display",
  subsets: ["latin"],
  display: "swap",
  style: ["normal", "italic"],
  weight: ["400", "500", "600", "700"],
});

// Reset codes, invite codes and map positions. Its zero can be slashed.
const code = Roboto_Mono({
  variable: "--font-code",
  subsets: ["latin"],
  display: "swap",
  weight: ["500", "700"],
  preload: false,
});

const title = "Our Space";
const description = "A private digital home built only for the two of us. Filled with memories, surprises, dreams, letters, and love.";

export const metadata: Metadata = {
  // Shared links need a full address for their picture.
  metadataBase: new URL("https://love-weld-seven.vercel.app"),
  title,
  applicationName: "Our Space",
  appleWebApp: { capable: true, title: "Our Space" },
  description,
  openGraph: { type: "website", siteName: title, title, description, url: "/", locale: "en_GB" },
  twitter: { card: "summary_large_image", title, description },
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
      className={`${dmSans.variable} ${playfairDisplay.variable} ${code.variable} overflow-x-hidden`}
    >
      <body className="min-h-svh antialiased overflow-x-hidden" suppressHydrationWarning>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
