import { useLayoutEffect, useRef } from "react";

/**
 * Sizes the chat to what is left of the screen, so the composer sits above the phone bar,
 * or above the keyboard when one is open.
 */
export function useChatBox(ready: boolean) {
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const view = window.visualViewport;
    const fit = () => {
      const height = view?.height ?? window.innerHeight;
      const bar = document.querySelector<HTMLElement>("nav.fixed.bottom-0");
      const header = document.querySelector<HTMLElement>("main > header");
      const phone = !!bar && bar.offsetHeight > 0;
      // The keyboard covers the bar, so its room is only kept while the keyboard is away.
      const keyboard = window.innerHeight - height > 150;
      const below = (phone && !keyboard ? bar.offsetHeight : 0) + (phone ? 12 : 24);
      const scroller = el.closest("main");
      const top = el.getBoundingClientRect().top + window.scrollY + (scroller?.scrollTop ?? 0);
      const full = height - (header?.offsetHeight ?? 0) - below;
      const writing = phone && el.contains(document.activeElement) && document.activeElement?.tagName === "TEXTAREA";
      const rest = height - top - below;
      const short = writing && (keyboard || rest < 320);
      el.style.height = `${Math.round(short ? full : Math.max(rest, Math.min(full, 320)))}px`;
      // While writing with little room, the room's title scrolls away to make space.
      if (short || (rest < 320 && writing)) {
        window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - (header?.offsetHeight ?? 0) });
      }
    };
    fit();
    const later = () => requestAnimationFrame(fit);
    view?.addEventListener("resize", fit);
    window.addEventListener("resize", fit);
    el.addEventListener("focusin", later);
    el.addEventListener("focusout", later);
    return () => {
      view?.removeEventListener("resize", fit);
      window.removeEventListener("resize", fit);
      el.removeEventListener("focusin", later);
      el.removeEventListener("focusout", later);
    };
  }, [ready]);
  return box;
}
