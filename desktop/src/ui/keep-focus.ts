/** Marks a named section that takes the focus when the focused control inside it goes away. */
const HOME = "[data-focus-home]";

function homesOf(element: Element): HTMLElement[] {
  const homes: HTMLElement[] = [];
  for (let at = element.closest(HOME); at; at = at.parentElement?.closest(HOME) ?? null) {
    homes.push(at as HTMLElement);
  }
  return homes;
}

/**
 * When the focused control disappears, such as Start idling once idling starts, the browser
 * drops the focus and keyboard and screen reader users lose their place. This moves it to
 * the nearest section still there, or to the page's main part.
 */
export function keepFocus(): () => void {
  let last: { element: Element; homes: HTMLElement[] } | null = null;

  const onFocusIn = (event: FocusEvent) => {
    const element = event.target as Element;
    last = { element, homes: homesOf(element) };
  };
  const onFocusOut = () => {
    // Left on purpose, such as by a click on the page: nothing to bring back.
    queueMicrotask(() => {
      if (last?.element.isConnected && document.activeElement === document.body) last = null;
    });
  };
  const restore = () => {
    if (!last || last.element.isConnected || document.activeElement !== document.body) return;
    const home =
      last.homes.find((h) => h.isConnected) ?? document.querySelector<HTMLElement>("main");
    if (!home) return;
    home.tabIndex = -1;
    home.focus({ preventScroll: true });
  };
  // After a frame, so a component that moves the focus itself goes first.
  const observer = new MutationObserver(() => {
    if (last && !last.element.isConnected) requestAnimationFrame(restore);
  });

  document.addEventListener("focusin", onFocusIn);
  document.addEventListener("focusout", onFocusOut);
  observer.observe(document.body, { childList: true, subtree: true });
  return () => {
    document.removeEventListener("focusin", onFocusIn);
    document.removeEventListener("focusout", onFocusOut);
    observer.disconnect();
  };
}
