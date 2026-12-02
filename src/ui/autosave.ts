// v0.5 autosave: the latest match kept in this browser's IndexedDB (one slot), so a
// tablet or the artifact viewer — where file downloads don't work — can carry on.
import type { SaveFile } from "../sim/game/save";

const DB = "marches";
const STORE = "saves";
const SLOT = "autosave";

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    let req: IDBOpenDBRequest;
    try {
      req = indexedDB.open(DB, 1);
    } catch (e) {
      return reject(e);
    }
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function writeAutosave(file: SaveFile): Promise<boolean> {
  try {
    const db = await open();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      tx.objectStore(STORE).put(JSON.stringify(file), SLOT);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
    return true;
  } catch {
    return false;
  }
}

export async function readAutosave(): Promise<SaveFile | null> {
  try {
    const db = await open();
    const raw = await new Promise<unknown>((resolve, reject) => {
      const req = db.transaction(STORE, "readonly").objectStore(STORE).get(SLOT);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return typeof raw === "string" ? (JSON.parse(raw) as SaveFile) : null;
  } catch {
    return null;
  }
}
