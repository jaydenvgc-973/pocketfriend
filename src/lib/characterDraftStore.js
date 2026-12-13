/**
 * characterDraftStore — durable storage for an unfinished Create a Character draft.
 *
 * The draft holds everything the user has entered, selected, generated and uploaded:
 * every field, the step they were on, the generated or selected avatar, and every
 * reference image. That is more than the browser's small localStorage allowance can
 * hold alongside the rest of the app, so the draft lives in IndexedDB, which has a
 * far larger allowance and does not compete with the app's other stored data.
 *
 * Nothing is ever reduced to fit: the whole draft is written as it is. If the browser
 * genuinely refuses the write, the failure is reported to the caller so the user can be
 * told — a draft is never silently dropped and never quietly trimmed.
 *
 * A draft saved by the previous localStorage mechanism is read once and moved across, so
 * an unfinished character that was already in progress is not lost.
 */

const DB_NAME = "pocketfriend_drafts";
const DB_VERSION = 1;
const STORE = "drafts";
const DRAFT_ID = "create_character";
const LEGACY_KEY = "create_character_draft";

let dbPromise = null;

function openDb() {
  if (typeof indexedDB === "undefined") return Promise.resolve(null);
  if (!dbPromise) {
    dbPromise = new Promise((resolve) => {
      let settled = false;
      const done = (value) => { if (!settled) { settled = true; resolve(value); } };
      try {
        const request = indexedDB.open(DB_NAME, DB_VERSION);
        request.onupgradeneeded = () => {
          const db = request.result;
          if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
        };
        request.onsuccess = () => done(request.result);
        request.onerror = () => done(null);
        request.onblocked = () => done(null);
      } catch {
        done(null);
      }
    });
  }
  return dbPromise;
}

function withStore(db, mode, run) {
  return new Promise((resolve, reject) => {
    let tx;
    try {
      tx = db.transaction(STORE, mode);
    } catch (err) {
      reject(err);
      return;
    }
    const store = tx.objectStore(STORE);
    let result;
    try {
      result = run(store);
    } catch (err) {
      reject(err);
      return;
    }
    tx.oncomplete = () => resolve(result?.result ?? result);
    tx.onerror = () => reject(tx.error || new Error("Draft storage transaction failed"));
    tx.onabort = () => reject(tx.error || new Error("Draft storage transaction was aborted"));
  });
}

function readLegacyDraft() {
  try {
    const raw = localStorage.getItem(LEGACY_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

/**
 * The whole draft, exactly as it was saved. Resolves null when there is none.
 * A draft left in localStorage by the previous mechanism is returned once and then
 * persisted into IndexedDB, so it survives from then on.
 */
export async function loadCharacterDraft() {
  const db = await openDb();
  if (db) {
    try {
      const saved = await withStore(db, "readonly", (store) => store.get(DRAFT_ID));
      if (saved) return saved;
    } catch {
      // Reading failed; the legacy copy below is still worth restoring.
    }
  }
  const legacy = readLegacyDraft();
  if (legacy) {
    await saveCharacterDraft(legacy).catch(() => {});
    try { localStorage.removeItem(LEGACY_KEY); } catch { /* nothing to clean up */ }
    return legacy;
  }
  return null;
}

/**
 * Writes the whole draft. Rejects when the browser refuses to store it, so the caller
 * can tell the user instead of pretending it was saved.
 */
export async function saveCharacterDraft(draft) {
  const db = await openDb();
  if (!db) throw new Error("This browser cannot store an unfinished character.");
  return withStore(db, "readwrite", (store) => store.put(draft, DRAFT_ID));
}

export async function clearCharacterDraft() {
  try { localStorage.removeItem(LEGACY_KEY); } catch { /* nothing stored */ }
  const db = await openDb();
  if (!db) return;
  try {
    await withStore(db, "readwrite", (store) => store.delete(DRAFT_ID));
  } catch {
    // Nothing to clear.
  }
}