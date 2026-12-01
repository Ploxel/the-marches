// v0.5: the changelog inside the game ("What's new" in the main menu and the game menu).
// CHANGELOG.md is bundled as text and turned into simple HTML (headings, bullets, bold, code).
import raw from "../../CHANGELOG.md?raw";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const inline = (s: string) =>
  esc(s)
    .replace(/\*\*(.+?)\*\*/g, "<b>$1</b>")
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\*(.+?)\*/g, "<i>$1</i>");

/** The changelog as HTML: newest version first, as written. */
export function changelogHtml(): string {
  const out: string[] = [];
  let inList = false;
  const close = () => {
    if (inList) out.push("</ul>");
    inList = false;
  };
  for (const line of raw.split("\n")) {
    const t = line.trim();
    if (!t || t.startsWith("# ") || t.startsWith("All notable") || t.startsWith("The format")) {
      close();
      continue;
    }
    const h = /^(#{2,4}) (.*)$/.exec(t);
    if (h) {
      close();
      const lvl = h[1]!.length;
      out.push(`<div class="clH${lvl}">${inline(h[2]!)}</div>`);
      continue;
    }
    if (t.startsWith("- ")) {
      if (!inList) out.push("<ul>");
      inList = true;
      out.push(`<li>${inline(t.slice(2))}</li>`);
      continue;
    }
    if (inList && /^\s{2,}/.test(line)) {
      out[out.length - 1] = out[out.length - 1]!.replace(/<\/li>$/, ` ${inline(t)}</li>`);
      continue;
    }
    close();
    out.push(`<p>${inline(t)}</p>`);
  }
  close();
  return out.join("");
}
