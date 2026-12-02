// v0.5 design pass: collapsible sections in the side panel and windows. Which sections are
// open is remembered in this browser (guarded: storage may be missing).
const KEY = "marches.folds.v1";
let open: Record<string, boolean> = {};
try {
  open = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Record<string, boolean>;
} catch {
  open = {};
}

/** A section with a clickable title; empty bodies render nothing. */
export function fold(key: string, title: string, body: string, defaultOpen = true, note = ""): string {
  if (!body) return "";
  const isOpen = open[key] ?? defaultOpen;
  return `<details class="fold" data-fold="${key}"${isOpen ? " open" : ""}><summary><span>${title}</span>${note ? `<span class="foldNote">${note}</span>` : ""}</summary><div class="foldBody">${body}</div></details>`;
}

/** Remember sections as the player opens and closes them. */
export function initFolds(root: HTMLElement): void {
  root.addEventListener("toggle", (e) => {
    const d = e.target as HTMLDetailsElement;
    const k = d.dataset?.fold;
    if (!k || open[k] === d.open) return;
    open[k] = d.open;
    try {
      localStorage.setItem(KEY, JSON.stringify(open));
    } catch {
      /* this visit only */
    }
  }, true);
}
