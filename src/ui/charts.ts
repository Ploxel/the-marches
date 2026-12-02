// v0.5 design pass: small SVG charts for windows — a sparkline of the last months, a stacked
// bar of a budget's parts, and a meter. Plain strings: windows are rebuilt as HTML.
const PALETTE = ["#d9a441", "#7fb069", "#5b9bd5", "#c46a8e", "#9b7fd1", "#4fb3a9", "#d0573f", "#a89a80", "#e07b39", "#6c8f3c"];
export const paletteColor = (i: number) => PALETTE[i % PALETTE.length]!;

/** A line of values over time, with the last value's point; empty while there is no history. */
export function sparkline(values: number[], color = "#d9a441", w = 120, h = 28): string {
  if (values.length < 2) return "";
  let lo = Math.min(...values), hi = Math.max(...values);
  if (hi - lo < 1e-9) { hi += 1; lo -= 1; }
  const x = (i: number) => (i / (values.length - 1)) * (w - 4) + 2;
  const y = (v: number) => h - 3 - ((v - lo) / (hi - lo)) * (h - 6);
  const pts = values.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
  const zero = lo < 0 && hi > 0 ? `<line x1="2" x2="${w - 2}" y1="${y(0).toFixed(1)}" y2="${y(0).toFixed(1)}" stroke="#d0573f" stroke-opacity="0.5" stroke-dasharray="2 2"/>` : "";
  const area = `2,${h - 1} ${pts} ${w - 2},${h - 1}`;
  return `<svg class="spark" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" aria-hidden="true">${zero}<polygon points="${area}" fill="${color}" fill-opacity="0.12"/><polyline points="${pts}" fill="none" stroke="${color}" stroke-width="1.6" stroke-linejoin="round"/><circle cx="${x(values.length - 1).toFixed(1)}" cy="${y(values[values.length - 1]!).toFixed(1)}" r="2.4" fill="${color}"/></svg>`;
}

/** One bar split into its parts (positive values), scaled to `scale`; each segment has a tooltip title. */
export function stackBar(parts: { label: string; value: number; color?: string }[], scale: number): string {
  const pos = parts.filter((p) => p.value > 0);
  const total = Math.max(scale, 1e-9);
  return `<div class="stackBar">${pos.map((p, i) => `<span style="width:${((p.value / total) * 100).toFixed(2)}%;background:${p.color ?? paletteColor(i)}" title="${p.label}: ${p.value.toFixed(1)}"></span>`).join("")}</div>`;
}

/** A legend for stackBar: swatch, label, value. */
export function legend(parts: { label: string; value: number; color?: string }[], fmt: (v: number) => string): string {
  return `<div class="legend">${parts.filter((p) => p.value > 0).map((p, i) => `<div><span><i class="swatch" style="background:${p.color ?? paletteColor(i)}"></i>${p.label}</span><b>${fmt(p.value)}</b></div>`).join("")}</div>`;
}

/** A labelled meter: value out of max. */
export function meter(value: number, max: number, color: string): string {
  const pct = max > 0 ? Math.max(0, Math.min(100, (value / max) * 100)) : 0;
  return `<div class="meter"><div style="width:${pct.toFixed(1)}%;background:${color}"></div></div>`;
}

/** The big number of a window's summary, with its change. */
export function bigStat(label: string, value: string, change: string, good: boolean | null, chart = "", tip = ""): string {
  const cls = good === null ? "" : good ? " up" : " down";
  return `<div class="bigStat"${tip}><div><span>${label}</span><b>${value}</b><em class="${cls}">${change}</em></div>${chart}</div>`;
}

/** A donut chart of shares (SVG, 112 px); the slice marked `me` is outlined and its share written in the middle. */
export function donut(slices: { s: number; color: string; me?: boolean; name: string }[], sub: string): string {
  const R = 50, r = 28, cx = 56, cy = 56;
  let a0 = -Math.PI / 2;
  const total = slices.reduce((t, x) => t + x.s, 0) || 1;
  const pt = (rad: number, a: number) => `${(cx + rad * Math.cos(a)).toFixed(2)} ${(cy + rad * Math.sin(a)).toFixed(2)}`;
  const paths = slices.map((x) => {
    const sweep = Math.min(Math.PI * 2 - 1e-4, (x.s / total) * Math.PI * 2);
    const a1 = a0 + sweep;
    const big = sweep > Math.PI ? 1 : 0;
    const d = `M${pt(R, a0)} A${R} ${R} 0 ${big} 1 ${pt(R, a1)} L${pt(r, a1)} A${r} ${r} 0 ${big} 0 ${pt(r, a0)}Z`;
    a0 = a1;
    return `<path d="${d}" fill="${x.color}"${x.me ? ' class="me"' : ""}><title>${x.name} ${Math.round((x.s / total) * 100)} %</title></path>`;
  }).join("");
  const mine = (slices.find((x) => x.me)?.s ?? 0) / total;
  return `<svg viewBox="0 0 112 112" aria-hidden="true">${paths}<text x="56" y="54" text-anchor="middle" font-size="15" fill="#efe6d2" font-weight="700">${Math.round(mine * 100)}%</text><text x="56" y="68" text-anchor="middle" font-size="8.5" fill="#a89a80">${sub}</text></svg>`;
}
