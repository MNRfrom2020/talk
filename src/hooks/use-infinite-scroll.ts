import { useEffect, useRef } from "react";

/**
 * Calls `onLoadMore` when the given element comes into view.
 *
 * The same thing the catalogue rows already do: the reader reaches the end of
 * what is loaded and the next page arrives without them asking for it. The
 * button stays on screen as well, because an observer alone leaves a keyboard
 * or a reduced-motion reader with no way to load the rest deliberately.
 *
 * `rootMargin` starts the fetch before the element is actually visible, so the
 * next page is usually already there by the time the reader gets to it.
 */
export function useInfiniteScroll(
  target: React.RefObject<HTMLElement | null>,
  onLoadMore: () => void,
  enabled: boolean,
  rootMargin = "300px",
) {
  // The callback is read through a ref so that a page re-creating it on every
  // render does not tear down and rebuild the observer each time.
  const callbackRef = useRef(onLoadMore);
  callbackRef.current = onLoadMore;

  useEffect(() => {
    const element = target.current;
    if (!element || !enabled) return;
    if (typeof IntersectionObserver === "undefined") return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          callbackRef.current();
        }
      },
      { rootMargin },
    );

    observer.observe(element);
    return () => observer.disconnect();
  }, [target, enabled, rootMargin]);
}