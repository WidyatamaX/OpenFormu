import { useEffect, useState } from "react";

const DESKTOP_MIN_WIDTH = 1024;

function readIsDesktopViewport(): boolean {
  if (typeof window === "undefined") return true;
  if (typeof window.innerWidth === "number" && window.innerWidth > 0) {
    return window.innerWidth >= DESKTOP_MIN_WIDTH;
  }
  return true;
}

/**
 * Tracks whether the viewport is in desktop layout (>= 1024px, matching Tailwind `lg:`).
 * Prevents mounting hidden desktop tables on mobile viewports (< 1024px) and hidden mobile cards on desktop,
 * cutting active DOM nodes roughly in half without breaking jsdom (default innerWidth = 1024).
 */
export function useIsDesktopLayout(): boolean {
  const [isDesktop, setIsDesktop] = useState<boolean>(readIsDesktopViewport);

  useEffect(() => {
    if (typeof window === "undefined") return undefined;

    const update = () => {
      setIsDesktop(readIsDesktopViewport());
    };

    update();
    window.addEventListener("resize", update, { passive: true });
    let mql: MediaQueryList | null = null;
    if (typeof window.matchMedia === "function") {
      try {
        mql = window.matchMedia(`(min-width: ${DESKTOP_MIN_WIDTH}px)`);
        if (typeof mql.addEventListener === "function") {
          mql.addEventListener("change", update);
        }
      } catch {
        mql = null;
      }
    }

    return () => {
      window.removeEventListener("resize", update);
      if (mql && typeof mql.removeEventListener === "function") {
        mql.removeEventListener("change", update);
      }
    };
  }, []);

  return isDesktop;
}
