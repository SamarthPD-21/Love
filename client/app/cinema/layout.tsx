import type { Metadata } from "next";
import "./cinema.css";

export const metadata: Metadata = {
  title: "Cinema — Our Space",
  description: "Cozy private cinema hall.",
  robots: "noindex, nofollow",
};

export default function CinemaLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div data-theme="dark" className="cinema-root min-h-svh bg-(--cinema-bg) text-foreground antialiased overflow-hidden">
      {children}
    </div>
  );
}
