import { base44 } from "@/api/base44Client";

/**
 * avatarRegistry
 *
 * One place that knows a person's established avatar, so a list never has to show an
 * initial for someone whose avatar already exists on their own account.
 *
 * A list usually holds a reference to a person — a relationship entry, a resident, a
 * worker, an applicant, a scene participant — carrying a name and maybe an id, but not
 * the avatar itself. When that person belongs to ANOTHER account, a user-scoped
 * Character query cannot see them at all, so the avatar never arrives and the row
 * renders as an initial.
 *
 * This keeps a small in-memory cache of id → avatar and name → avatar, filled from
 * records the app already loaded and from the established verified contact-graph
 * pathway (fetchCharactersByIds). That function only ever returns people the caller's
 * own records already point at, so nothing outside the user's existing contact graph is
 * exposed. Lookups are cached, batched and de-duplicated.
 */

const avatarById = new Map();
const avatarByName = new Map();
const requested = new Set();
const listeners = new Set();

let queue = new Set();
let flushing = false;

const normalize = (value) => String(value || "").trim().toLowerCase();

/** The avatar fields the app stores on a Character record, in its existing order. */
export function recordAvatar(record) {
  if (!record) return null;
  return record.avatar_url || record.image_avatar_url || null;
}

function emit() {
  for (const fn of listeners) {
    try {
      fn();
    } catch {
      /* a listener never breaks the others */
    }
  }
}

export function subscribeAvatars(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Remember avatars from records the app already has (own account, or already loaded). */
export function rememberCharacters(records = []) {
  let changed = false;
  for (const record of records || []) {
    const url = recordAvatar(record);
    if (!url) continue;
    if (record.id) avatarById.set(record.id, url);
    if (record.name) avatarByName.set(normalize(record.name), url);
    changed = true;
  }
  if (changed) emit();
}

/** The cached avatar for a person, by id first, then by name. */
export function cachedAvatar(entry) {
  if (!entry) return null;
  const id = entry.id || entry.related_character_id || entry.character_id;
  if (id && avatarById.has(id)) return avatarById.get(id);
  const name = normalize(entry.name || entry.person_name || entry.character_name || entry.full_name);
  if (name && avatarByName.has(name)) return avatarByName.get(name);
  return null;
}

/**
 * The avatar to show for a person: whatever the row already carries, otherwise the
 * registry. Never invents a value.
 */
export function resolveAvatar(entry) {
  if (!entry) return null;
  const own = entry.avatar_url || entry.image_avatar_url || entry.photo_url;
  if (own) return own;
  const known = cachedAvatar(entry);
  if (known) return known;
  // A person this list references but did not load: ask for their own avatar. The call is
  // batched and de-duplicated, and the app re-renders once it arrives.
  const id = entry.id || entry.related_character_id || entry.character_id;
  if (id) primeAvatars([id]);
  return null;
}

/** Ask for the avatars of people the list references but did not load. */
export function primeAvatars(ids = []) {
  const fresh = [...new Set((ids || []).filter(Boolean))].filter((id) => !requested.has(id));
  if (fresh.length === 0) return;
  fresh.forEach((id) => {
    requested.add(id);
    queue.add(id);
  });
  if (flushing) return;
  flushing = true;
  // One batch per tick, so a list rendering many rows still makes a single request.
  setTimeout(flush, 0);
}

// The verified lookup resolves at most 100 IDs per request. Asking for more silently
// drops everyone past the hundredth, so a long list would lose the tail of its people.
const LOOKUP_BATCH = 100;

async function flush() {
  try {
    while (queue.size > 0) {
      const batch = [...queue].slice(0, LOOKUP_BATCH);
      batch.forEach((id) => queue.delete(id));
      let ok = false;
      try {
        const res = await base44.functions.invoke("fetchCharactersByIds", { ids: batch });
        rememberCharacters(res?.data?.characters || []);
        ok = true;
      } catch {
        ok = false;
      }
      if (!ok) {
        // The lookup itself failed. Let these people be asked for again on a later render
        // instead of leaving them as initials for the rest of the session.
        batch.forEach((id) => requested.delete(id));
        break;
      }
      // A successful lookup that did not return this person means they are not in the
      // caller's contact graph: there is no avatar to be had, so they stay settled.
    }
  } finally {
    flushing = false;
  }
}