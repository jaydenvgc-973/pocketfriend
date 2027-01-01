import { base44 } from "@/api/base44Client";

/**
 * adminCrossAccountStoryCharacters
 *
 * The characters belonging to the OTHER authorized administrator account, for the
 * Story Event participant selector on Moments.
 *
 * Authorization is by account, never by name: only the two existing administrator
 * accounts resolve each other's roster, and nothing is copied, transferred or
 * re-owned. Each record is read exactly as it already exists — its own owner_email,
 * avatar, appearance references and relationships — and it is selected by its
 * authoritative character ID, so it takes part in the Story Event through the same
 * participant pipeline as a character of the account's own.
 */

export const STORY_EVENT_CROSS_ACCOUNT_ADMINS = ["murqart@gmail.com", "adobevgc@gmail.com"];

// Read in pages: an account's roster is far larger than one response, and a single
// oversized query is what silently loses the tail.
const PAGE_SIZE = 200;
const MAX_PAGES = 15;

export async function resolveAdminCrossAccountStoryCharacters(user) {
  const email = (user?.email || "").toLowerCase();
  if (!email || !STORY_EVENT_CROSS_ACCOUNT_ADMINS.includes(email)) return [];

  const otherAccount = STORY_EVENT_CROSS_ACCOUNT_ADMINS.find((e) => e !== email);
  if (!otherAccount) return [];

  const records = [];
  let cursor = null;

  for (let page = 0; page < MAX_PAGES; page += 1) {
    const res = await base44.entities.Character.filter(
      { status: "active", owner_email: otherAccount },
      { limit: PAGE_SIZE, ...(cursor ? { cursor } : {}) }
    );
    const items = Array.isArray(res) ? res : (res?.items || []);
    records.push(...items);
    if (Array.isArray(res) || !res?.has_more || !res?.next_cursor) break;
    cursor = res.next_cursor;
  }

  const seen = new Set();
  return records
    .filter((c) => c?.id && !seen.has(c.id) && seen.add(c.id))
    .filter((c) => !["deleted", "soft_deleted", "merged"].includes(c.status))
    .filter((c) => c.life_status !== "deceased")
    .map((c) => ({ ...c, is_cross_account: true, account_email: c.owner_email || otherAccount }))
    .sort((a, b) => (a.name || "").localeCompare(b.name || ""));
}