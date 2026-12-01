// Left menu rail (v0.3, Victoria 3 layout): one button per window; windows
// still to come are shown dimmed with what they will hold. F1–F6 open the
// main ones.
import { activeWindow, openWindow } from "./panels";
import { WINDOWS } from "./windows";
import { tipAttr } from "./tooltip";

const I = (d: string) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
/** Simple line icons, drawn for the rail (stroke = currentColor). */
const ICONS: Record<string, string> = {
  realm: I("M4 17h16l1-10-5 4-4-7-4 7-5-4 1 10zM4 20h16"),
  economy: I("M5 8c0-1.7 3.1-3 7-3s7 1.3 7 3-3.1 3-7 3-7-1.3-7-3zM5 8v4c0 1.7 3.1 3 7 3s7-1.3 7-3V8M5 12v4c0 1.7 3.1 3 7 3s7-1.3 7-3v-4"),
  military: I("M4 4l10 10M4 4v3l9 9M4 4h3l9 9M20 4L10 14M20 4v3l-9 9M20 4h-3l-9 9M6 18l2-2M18 18l-2-2M5 19l1 1M19 19l-1 1"),
  diplomacy: I("M6 4h10l2 2v14H8l-2-2V4zM9 8h6M9 11h6M9 14h4M16 18a2 2 0 1 0 0-.1"),
  vassals: I("M12 3l7 3v6c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6l7-3zM12 8v8M9 11h6"),
  council: I("M12 12m-5 0a5 5 0 1 0 10 0a5 5 0 1 0-10 0M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M5.6 18.4L7 17M17 7l1.4-1.4"),
  court: I("M5 21V9l7-5 7 5v12M9 21v-6h6v6M3 21h18M12 4v3"),
  laws: I("M12 4v16M5 20h14M6 7h12M6 7l-3 6c0 1.5 1.3 2.5 3 2.5s3-1 3-2.5L6 7zM18 7l-3 6c0 1.5 1.3 2.5 3 2.5s3-1 3-2.5L18 7z"),
  faith: I("M12 3c2 3 3 4.5 3 7a3 3 0 0 1-6 0c0-2.5 1-4 3-7zM10 13h4v8h-4zM7 21h10"),
  culture: I("M18 3C10 5 6 11 5 20M18 3c-1 6-5 10-11 13M9 12c2-1 4-1 6 0"),
  innovations: I("M12 8a4 4 0 1 0 0 8a4 4 0 1 0 0-8M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1"),
  decisions: I("M5 4h11l3 3v13H5zM8 9h8M8 12h8M8 15h5M15 17l2 2 3-4"),
  intrigue: I("M14 3l7 7-9 9-3 1 1-3 9-9M3 21l5-5M16 5l3 3"),
  ledger: I("M5 4h12a2 2 0 0 1 2 2v14H7a2 2 0 0 1-2-2zM5 18a2 2 0 0 1 2-2h12M9 8h6M9 11h4"),
};

export function initRail(): void {
  const rail = document.getElementById("leftRail")!;
  rail.innerHTML = WINDOWS.map((w) => {
    const tip = `<div class="tipTitle">${w.label}${w.key ? ` <span class="dim">(${w.key})</span>` : ""}</div><div>${w.blurb}</div>${w.soon ? `<div class="tipNote">In development: the window says what it will hold.</div>` : ""}`;
    // v0.5: the user's painted icons; the line icons stay as a fallback.
    const icon = `<img class="railIcon" src="${import.meta.env.BASE_URL}icons/windows/${w.id}.png" alt="" onerror="this.replaceWith(document.createRange().createContextualFragment(this.dataset.fb))" data-fb='${ICONS[w.id] ?? ""}' />`;
    return `<button type="button" class="railBtn${w.soon ? " soon" : ""}" data-win="${w.id}" aria-label="${w.label}"${tipAttr(tip)}>${icon}</button>`;
  }).join("");
  rail.addEventListener("click", (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>("[data-win]");
    if (b) openWindow(b.dataset.win!);
  });
  window.addEventListener("keydown", (e) => {
    if (!/^F[1-6]$/.test(e.key) || document.body.classList.contains("inMenu")) return;
    const w = WINDOWS.find((x) => x.key === e.key);
    if (!w) return;
    e.preventDefault();
    openWindow(w.id);
  });
}

/** Highlight the open window's button (called with the HUD refresh). */
export function renderRail(): void {
  const open = activeWindow();
  document.querySelectorAll<HTMLElement>(".railBtn").forEach((b) => b.classList.toggle("on", b.dataset.win === open));
}
