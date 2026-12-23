const LIVE = "[aria-live=polite],[aria-live=assertive],[role=log],[role=status],[role=alert]";

/** Lets a focus change that comes with the message go first, or it would cut the message off. */
const SAY_AFTER_MS = 150;

/** What a screen reader would say for `node`: its text, without what is hidden from it. */
function spokenText(node: Node): string {
  const parts: string[] = [];
  const walk = (n: Node) => {
    if (n instanceof Text) parts.push(n.data);
    else if (!(n instanceof Element) || n.getAttribute("aria-hidden") !== "true") {
      n.childNodes.forEach(walk);
    }
  };
  walk(node);
  return parts
    .join(" ")
    .replace(/\s+/g, " ")
    .replace(/ ([,.])/g, "$1")
    .trim();
}

/**
 * Sends what the page's live regions say to `say`. On Linux, Orca speaks live regions in
 * Chromium and Firefox but not in a WebKitGTK window, so the desktop shell speaks for them.
 * Status regions are read whole when they change; logs and lists only say what was added.
 * Nothing is said while the window isn't focused, as in a browser.
 */
export function mirrorLiveRegions(root: Node, say: (text: string) => void): () => void {
  const observer = new MutationObserver((records) => {
    if (!document.hasFocus()) return;
    // A set, because one change can touch several nodes of the same region.
    const changed = new Set<Node>();
    for (const { type, target, addedNodes } of records) {
      const element = target instanceof Element ? target : target.parentElement;
      const region = element?.closest(LIVE);
      if (region?.matches("[role=status],[role=alert]")) changed.add(region);
      else if (region && type === "characterData") changed.add(target);
      else if (region) for (const node of addedNodes) changed.add(node);
      else {
        // A new alert or status speaks at once. A new log is history, not news.
        for (const node of addedNodes) {
          if (!(node instanceof Element)) continue;
          if (node.matches("[role=status],[role=alert]")) changed.add(node);
          for (const inner of node.querySelectorAll("[role=status],[role=alert]")) {
            changed.add(inner);
          }
        }
      }
    }
    const texts = [...changed].filter((node) => node.isConnected).map(spokenText);
    setTimeout(() => {
      for (const text of texts) if (text !== "") say(text);
    }, SAY_AFTER_MS);
  });
  observer.observe(root, { childList: true, characterData: true, subtree: true });
  return () => observer.disconnect();
}
