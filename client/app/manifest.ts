import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Our Space",
    short_name: "Our Space",
    description: "A private digital home built only for the two of us.",
    start_url: "/",
    display: "standalone",
    background_color: "#FDF6F0",
    theme_color: "#FDF6F0",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
