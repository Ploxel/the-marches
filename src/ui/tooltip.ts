// Tooltips (v0.3): any element with a data-tip attribute shows it as a small
// panel by the cursor. partsTip() renders a formula breakdown (added amounts,
// then multipliers, then the total), so the player can see why a number is
// what it is.
import type { Part } from "../sim/game/economy";

let tip: HTMLDivElement | null = null;

export function initTooltips(): void {
  tip = document.createElement("div");
  tip.id = "tip";
  tip.className = "panel hidden";
  document.body.appendChild(tip);
  let current: HTMLElement | null = null;
  document.addEventListener("mouseover", (e) => {
    const el = (e.target as HTMLElement | null)?.closest?.("[data-tip]") as HTMLElement | null;
    if (el === current) return;
    current = el;
    if (!el) return tip!.classList.add("hidden");
    tip!.innerHTML = el.dataset.tip!;
    tip!.classList.remove("hidden");
  });
  document.addEventListener("mousemove", (e) => {
    if (current && !current.isConnected) {
      // The panel was redrawn under the cursor: follow the new element.
      current = (document.elementFromPoint(e.clientX, e.clientY)?.closest("[data-tip]") as HTMLElement | null) ?? null;
      if (!current) tip?.classList.add("hidden");
    }
    if (!current || !tip || tip.classList.contains("hidden")) return;
    // Refresh while hovering: numbers change as the days go by.
    if (current.dataset.tip !== tip.innerHTML) tip.innerHTML = current.dataset.tip!;
    const w = tip.offsetWidth, h = tip.offsetHeight;
    const x = e.clientX + 16 + w > window.innerWidth ? e.clientX - w - 12 : e.clientX + 16;
    const y = e.clientY + 18 + h > window.innerHeight ? e.clientY - h - 12 : e.clientY + 18;
    tip.style.left = `${Math.max(4, x)}px`;
    tip.style.top = `${Math.max(4, y)}px`;
  });
  document.addEventListener("mousedown", () => tip?.classList.add("hidden"));
}

const num = (v: number, digits: number) => (Math.abs(v) >= 1000 ? Math.round(v).toLocaleString("en-US") : v.toFixed(digits));

/** A titled breakdown: "+" lines, "×" lines, a rule and the total. */
export function partsTip(title: string, parts: Part[], total: number, unit = "", note = "", digits = 1): string {
  const rows = parts
    .filter((p) => (p.mul ? Math.abs(p.value - 1) > 1e-6 : Math.abs(p.value) > 1e-6))
    .map((p) => {
      const v = p.mul ? `×${p.value.toFixed(2)}` : `${p.value < 0 ? "−" : "+"}${num(Math.abs(p.value), digits)}`;
      const cls = p.mul ? (p.value < 1 ? "neg" : "pos") : p.value < 0 ? "neg" : "";
      return `<tr><td>${p.label}</td><td class="${cls}">${v}</td></tr>`;
    })
    .join("");
  return `<div class="tipTitle">${title}</div><table>${rows}<tr class="tipTotal"><td>Total</td><td>${num(total, digits)}${unit ? ` ${unit}` : ""}</td></tr></table>${note ? `<div class="tipNote">${note}</div>` : ""}`;
}

/** Attribute string for templates: ` data-tip="..."`. */
export function tipAttr(html: string): string {
  return ` data-tip="${html.replace(/&/g, "&amp;").replace(/"/g, "&quot;")}"`;
}
