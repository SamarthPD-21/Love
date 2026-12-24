export type NavItem = {
  label: string;
  href: string;
  emoji: string;
};

const home: NavItem = { label: "Home", href: "/", emoji: "🏠" };
const study: NavItem = { label: "Study", href: "/study", emoji: "📚" };
const scrapbook: NavItem = { label: "Scrapbook", href: "/scrapbook", emoji: "📸" };
const letters: NavItem = { label: "Letters", href: "/letters", emoji: "💌" };
const comfort: NavItem = { label: "Comfort", href: "/comfort", emoji: "🫂" };
const dreams: NavItem = { label: "Dreams", href: "/dreams", emoji: "🌙" };
const lounge: NavItem = { label: "Lounge", href: "/lounge", emoji: "🎵" };
const profile: NavItem = { label: "Profile", href: "/profile", emoji: "👤" };
const settings: NavItem = { label: "Settings", href: "/settings", emoji: "⚙️" };

/** Whether a menu item owns the current page. Open When is part of Letters. */
export function isActivePath(pathname: string, href: string) {
  if (href === "/") return pathname === "/";
  if (href === "/letters" && pathname.startsWith("/open-when")) return true;
  return pathname.startsWith(href);
}

export const sidebarNavItems: NavItem[] = [home, study, scrapbook, letters, comfort, dreams, lounge, settings];
export const bottomNavItems: NavItem[] = [home, study, letters, comfort];
export const moreNavItems: NavItem[] = [scrapbook, dreams, lounge, profile, settings];
