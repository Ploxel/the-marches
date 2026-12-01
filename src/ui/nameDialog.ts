// v0.5: a small dialog to name or rename a title (county, duchy, your realm).
// A modal outside the side panel, so the panel's frequent redraws can't wipe the input.
const $ = (id: string) => document.getElementById(id)!;
let onOk: ((name: string) => void) | null = null;

function close(): void {
  $("nameModal").classList.add("hidden");
  onOk = null;
}

let wired = false;
function wire(): void {
  if (wired) return;
  wired = true;
  $("nameCancel").addEventListener("click", close);
  $("nameOk").addEventListener("click", () => {
    const v = ($("nameInput") as HTMLInputElement).value.trim();
    const f = onOk;
    close();
    if (v && f) f(v);
  });
  $("nameInput").addEventListener("keydown", (e) => {
    e.stopPropagation(); // typing must not trigger map shortcuts
    if ((e as KeyboardEvent).key === "Enter") $("nameOk").click();
    if ((e as KeyboardEvent).key === "Escape") close();
  });
  $("nameModal").addEventListener("pointerdown", (e) => {
    if (e.target === $("nameModal")) close();
  });
}

/** Ask for a name; `ok` runs with the trimmed text when confirmed. */
export function askName(title: string, initial: string, note: string, ok: (name: string) => void): void {
  wire();
  $("nameTitle").textContent = title;
  $("nameNote").textContent = note;
  const input = $("nameInput") as HTMLInputElement;
  input.value = initial;
  onOk = ok;
  $("nameModal").classList.remove("hidden");
  setTimeout(() => {
    input.focus();
    input.select();
  }, 0);
}

export const nameDialogOpen = () => !$("nameModal").classList.contains("hidden");
