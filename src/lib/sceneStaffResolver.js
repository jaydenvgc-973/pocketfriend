/**
 * sceneStaffResolver.js — WHO IS ACTUALLY WORKING HERE RIGHT NOW
 *
 * One answer, used by both sides of Scenes: the people Who's Here lists and the
 * activities that need an employee. They used to answer separately — Who's Here read
 * character employees AND the place's own NPC staff, while the activity strip only
 * counted character employees on shift, so a bartender could be standing in the room
 * while ordering a drink said "no staff".
 *
 * Priority is the established one: an available assigned character first, the existing
 * appropriate NPC staff second. Nobody is invented, no record is written, and nothing
 * here creates a character.
 *
 * Eastern Time is the authority for every shift check.
 */

import { getVenueNpcDefaults } from './sceneVenueNPCs.js';

const nowEastern = () => new Date(new Date().toLocaleString('en-US', { timeZone: 'America/New_York' }));

/** Does this shift cover the current Eastern Time moment? An overnight shift wraps. */
export function shiftCoversNow(shift, now = nowEastern()) {
  if (!shift) return false;
  if (!(shift.days || []).includes(now.getDay())) return false;
  const [startH, startM] = (shift.start || '09:00').split(':').map(Number);
  const [endH, endM] = (shift.end || '17:00').split(':').map(Number);
  const minutes = now.getHours() * 60 + now.getMinutes();
  const start = startH * 60 + startM;
  const end = endH * 60 + endM;
  if (start === end) return true;
  return end > start ? minutes >= start && minutes < end : minutes >= start || minutes < end;
}

// What each established role actually does. An activity is matched to the role whose
// duties it involves, so a drink order reaches the bartender and a checkout the cashier —
// never whoever happens to be standing closest.
const ROLE_DUTIES = [
  { role: 'bartender', duties: ['drink', 'drinks', 'round', 'bottle', 'cocktail', 'bar', 'vip', 'shot'] },
  { role: 'barista', duties: ['coffee', 'espresso', 'latte', 'barista', 'refill', 'pastry'] },
  { role: 'server', duties: ['food', 'order', 'meal', 'menu', 'dine', 'dining', 'table', 'buffet', 'taco', 'burger', 'wings', 'nachos', 'pizza', 'sandwich', 'fries', 'hotdog', 'sliders', 'server', 'refill', 'eat'] },
  { role: 'host', duties: ['seat', 'seating', 'host', 'greet', 'table'] },
  { role: 'cashier', duties: ['checkout', 'ring', 'grocery', 'pay', 'buy', 'purchase', 'bag'] },
  { role: 'stock associate', duties: ['find', 'locate', 'aisle', 'item', 'stock', 'where', 'shelf'] },
  { role: 'sales associate', duties: ['shop', 'browse', 'assist', 'merchandise', 'size', 'fitting', 'try', 'retail'] },
  { role: 'front desk', duties: ['checkin', 'front', 'desk', 'key', 'checkout', 'reservation', 'room'] },
  { role: 'concierge', duties: ['concierge', 'recommend', 'booking', 'arrange'] },
  { role: 'trainer', duties: ['trainer', 'workout', 'training', 'form', 'spot'] },
  { role: 'instructor', duties: ['class', 'lesson', 'trainer', 'workout', 'instruct'] },
  { role: 'receptionist', duties: ['intake', 'reception', 'appointment', 'greet', 'checkin'] },
  { role: 'nurse', duties: ['treatment', 'exam', 'medical', 'nurse', 'care', 'triage'] },
  { role: 'intake worker', duties: ['checkin', 'intake', 'register', 'resources', 'bed'] },
  { role: 'case manager', duties: ['resources', 'case', 'plan', 'services'] },
  { role: 'usher', duties: ['seat', 'usher', 'service', 'collection'] },
  { role: 'teacher', duties: ['class', 'lesson', 'teach', 'student'] },
  { role: 'secretary', duties: ['office', 'register', 'records', 'admin', 'enroll'] },
  { role: 'clerk', duties: ['clerk', 'permit', 'records', 'payment', 'filing', 'license', 'marriage', 'certificate', 'file'] },
  { role: 'officer', duties: ['security', 'patrol', 'escort', 'checkpoint'] },
  { role: 'agent', duties: ['ticket', 'station', 'fare', 'pass', 'board'] },
  { role: 'coordinator', duties: ['community', 'program', 'activity', 'volunteer'] },
  { role: 'ranger', duties: ['park', 'trail', 'ranger', 'permit'] },
  { role: 'manager', duties: ['manager', 'supervise', 'complain', 'complaint'] },
];

/** How well a staff role fits the duties this activity involves (0 = no stated fit). */
function roleScore(role, tokens) {
  const lower = String(role || '').toLowerCase();
  if (!lower) return 0;
  const entry = ROLE_DUTIES.find((r) => lower.includes(r.role));
  if (!entry) return 0;
  return entry.duties.reduce((n, duty) => (tokens.some((t) => t === duty || t.includes(duty)) ? n + 1 : n), 0);
}

/**
 * Everyone who is genuinely available to serve at this place right now.
 *
 * @param location      the LocationReference being visited
 * @param options.characterWorkers  the same on-shift employee list Who's Here uses
 * @param options.temporaryStaff    the place's existing service staff (getTemporarySceneStaff)
 * @param options.spaceId           the workplace the scene is inside, when it is one
 */
export function resolveAvailableStaff(location, { characterWorkers = null, temporaryStaff = [], spaceId = null } = {}) {
  if (!location) return [];

  const workplace = (location.workplaces || []).find((w) => w.workplace_id === spaceId) || null;
  const jobTitles = location.worker_job_titles || {};
  const shifts = location.worker_shifts || {};
  const staff = [];

  // 1. Character employees — exactly the ones Who's Here lists when the page has them.
  if (Array.isArray(characterWorkers)) {
    characterWorkers.forEach((w) => {
      if (!w?.id) return;
      staff.push({
        id: w.id,
        name: w.name || 'Employee',
        role: jobTitles[w.id] || w.work_details?.job_title || 'Employee',
        isNpc: false,
        avatar_url: w.avatar_url || null,
      });
    });
  } else {
    (location.worker_character_ids || []).forEach((id) => {
      if (!shiftCoversNow(shifts[id])) return;
      staff.push({ id, name: jobTitles[id] || 'Employee', role: jobTitles[id] || 'Employee', isNpc: false });
    });
  }

  // A business inside the property is served by its own people, never by every employee
  // of the parent property.
  const scoped = workplace
    ? staff.filter((s) => (workplace.worker_character_ids || []).includes(s.id))
    : staff;

  // 2. NPC employees already recorded on this property, on shift.
  Object.keys(jobTitles).filter((k) => k.startsWith('npc_')).forEach((key) => {
    if (!shiftCoversNow(shifts[key])) return;
    if (scoped.some((s) => s.id === key)) return;
    scoped.push({
      id: key,
      name: key.replace(/^npc_/, '').replace(/_/g, ' ').trim(),
      role: jobTitles[key] || 'Staff',
      isNpc: true,
    });
  });

  // 3. The place's own service staff — the same people Who's Here offers.
  const onShiftIds = scoped.filter((s) => !s.isNpc).map((s) => s.id);
  (temporaryStaff || []).forEach((t) => {
    if (!t?.id) return;
    if (scoped.some((s) => s.id === t.id)) return;
    if (t.isTemporary && onShiftIds.length > 0) {
      // Filling in for a role already covered by a real employee would duplicate them.
      const covered = scoped.some((s) => String(s.role || '').toLowerCase() === String(t.role || '').toLowerCase());
      if (covered) return;
    }
    scoped.push({ id: t.id, name: t.name, role: t.role || 'Staff', isNpc: true });
  });

  // 4. The venue's established staff roles, when no one else covers them.
  const isConfinement = !!location.is_confinement_facility || location.category === 'jail_prison';
  getVenueNpcDefaults(location, isConfinement)
    .filter((n) => n.npcType === 'staff')
    .forEach((n) => {
      if (scoped.some((s) => s.id === n.id)) return;
      const covered = scoped.some((s) => String(s.role || '').toLowerCase() === String(n.role || '').toLowerCase());
      if (covered) return;
      scoped.push({ id: n.id, name: n.name, role: n.role, isNpc: true });
    });

  return scoped;
}

/**
 * The employee who performs this activity, or null when the place genuinely has nobody.
 * Character first, NPC fallback, chosen by the role the activity actually needs.
 */
export function resolveActivityStaff(location, action, options = {}) {
  if (!location || !action?.requires_staff) return null;
  const staff = resolveAvailableStaff(location, options);
  if (staff.length === 0) return null;

  const tokens = `${action.id || ''} ${action.label || ''} ${action.action_category || ''} ${action.suggested_zone_name || action.suggested_zone || ''}`
    .toLowerCase().replace(/[_/]/g, ' ').split(/\s+/).filter(Boolean);

  const scored = staff.map((s) => ({ staff: s, score: roleScore(s.role, tokens) }));
  const bestScore = scored.reduce((max, x) => Math.max(max, x.score), 0);
  const candidates = bestScore > 0 ? scored.filter((x) => x.score === bestScore) : scored;
  const chosen = candidates.find((x) => !x.staff.isNpc) || candidates[0];
  return { ...chosen.staff, match_score: bestScore };
}

/**
 * Whether anyone at all can serve here — the only condition under which an activity may
 * report that no staff are available.
 */
export function hasAvailableStaff(location, options = {}) {
  return resolveAvailableStaff(location, options).length > 0;
}