import { duration, ease } from "./motion";

/**
 * A memory photo grows from its card into its page, and goes back again. The frame being left
 * records where it was; the frame that arrives starts there. Nothing waits for it, and a direct
 * visit simply shows the page.
 */
let from: { id: string; box: DOMRect; at: number } | null = null;

export function takeOff(id: string, frame: Element | null) {
  if (frame) from = { id, box: frame.getBoundingClientRect(), at: Date.now() };
}

export function land(id: string, frame: HTMLElement | null, lift?: HTMLElement | null) {
  if (!frame) return;
  // After the scroll position has been restored, and still before the next paint.
  requestAnimationFrame(() => {
    if (!from || from.id !== id || Date.now() - from.at > 1000 || !frame.isConnected) return;
    const start = from.box;
    from = null;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      frame.animate({ opacity: [0, 1] }, duration.normal * 1000);
      return;
    }
    frame.scrollIntoView({ block: "nearest" });
    const end = frame.getBoundingClientRect();
    if (!end.width || !end.height) return;
    const timing = { duration: duration.expressive * 1000, easing: `cubic-bezier(${ease.out})` };
    frame.animate(
      {
        transformOrigin: ["top left", "top left"],
        transform: [
          `translate(${start.left - end.left}px, ${start.top - end.top}px) scale(${start.width / end.width}, ${start.height / end.height})`,
          "none",
        ],
      },
      timing,
    );
    lift?.animate({ zIndex: [20, 20] }, timing);
  });
}
