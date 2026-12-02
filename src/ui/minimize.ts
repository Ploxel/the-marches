// v0.5 design pass (user): the outliner, map modes and chronicle can be folded away. A
// [data-min="<element id>"] button toggles class "min" on that element; remembered here.
const KEY = "marches.minimized.v1";
let mins = new Set<string>();
try {
  mins = new Set(JSON.parse(localStorage.getItem(KEY) ?? "[]") as string[]);
} catch {
  mins = new Set();
}

const GLYPH: Record<string, [string, string]> = { mapModes: ["◂", "▸"], feed: ["–", "+"], outliner: ["–", "+"] };

export const isMinimized = (id: string) => mins.has(id);

export function applyMinimized(): void {
  for (const id of Object.keys(GLYPH)) {
    document.getElementById(id)?.classList.toggle("min", mins.has(id));
    for (const b of document.querySelectorAll<HTMLElement>(`[data-min="${id}"] .minGlyph, button.minBtn[data-min="${id}"]`)) {
      const g = GLYPH[id]![mins.has(id) ? 1 : 0];
      if (b.classList.contains("minGlyph") || b.classList.contains("minBtn")) b.textContent = g;
    }
  }
}

export function initMinimize(): void {
  document.addEventListener("click", (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>("[data-min]");
    if (!b) return;
    const id = b.dataset.min!;
    if (mins.has(id)) mins.delete(id);
    else mins.add(id);
    try {
      localStorage.setItem(KEY, JSON.stringify([...mins]));
    } catch {
      /* this visit only */
    }
    applyMinimized();
  });
  applyMinimized();
}
