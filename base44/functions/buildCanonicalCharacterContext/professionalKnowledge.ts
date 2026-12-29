/**
 * PROFESSIONAL KNOWLEDGE — what the staff of a place actually know about their own workplace.
 *
 * The hotel already works this way: its staff speak from the property's real records instead
 * of inventing a room. This applies the same established capability to the other professional
 * environments — hospitals, jails and prisons, schools, and any place with employees.
 *
 * What this gives a person standing at the place, when it is relevant to their professional
 * duties:
 *   • which patient is in which room, and which inmate is in which cell — read from the
 *     facility's own residential_units assignments and its own inmate roster
 *   • who is employed here, in what position, in which of the place's businesses, and whether
 *     their recorded shift is running now (Eastern Time)
 *
 * It deliberately does NOT decide what anyone says, and it does not create presence. A person
 * being employed here is not a claim that they are standing in the room, and an off-duty
 * employee is still someone the workplace knows. Knowing a cell or room changes no access and
 * no visitation permission.
 *
 * Nothing is invented: a room, a cell, a position or a person that is not in the record is
 * simply not listed.
 */

const norm = (v) => String(v || '').trim().toLowerCase();

/** Eastern-Time clock for the shift check — the app's authoritative time. */
function easternNow() {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York',
    hour: '2-digit',
    minute: '2-digit',
    weekday: 'short',
    hour12: false,
  }).formatToParts(new Date());
  const get = (t) => parts.find((p) => p.type === t)?.value || '';
  const days = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  return {
    minutes: Number(get('hour')) * 60 + Number(get('minute')),
    day: days[get('weekday')] ?? null,
  };
}

const toMinutes = (t) => {
  const [h, m] = String(t || '').split(':').map(Number);
  if (Number.isNaN(h)) return null;
  return h * 60 + (Number.isNaN(m) ? 0 : m);
};

/** Whether the recorded shift is running right now, as the record states it. */
function dutyStatus(shift, now) {
  const start = toMinutes(shift?.start);
  const end = toMinutes(shift?.end);
  if (start === null || end === null) return null;
  const days = Array.isArray(shift?.days) ? shift.days : null;
  const onScheduledDay = !days || days.length === 0 || (now.day !== null && days.includes(now.day));
  const running = start <= end
    ? now.minutes >= start && now.minutes < end
    : now.minutes >= start || now.minutes < end; // overnight shift
  return { running, onScheduledDay, start: shift.start, end: shift.end };
}

/**
 * Names for the people this place already refers to by id. A shared facility's patients and
 * employees can belong to another account, so they are read by their own ids with the service
 * role — the place's existing assignment is the authorization, and nothing outside it is read.
 */
export async function resolvePlaceNames(base44, place) {
  if (!place) return {};
  const ids = new Set();
  (place.residential_units || []).forEach((u) => (u.occupant_character_ids || []).forEach((id) => id && ids.add(id)));
  (place.inmates || []).forEach((i) => i?.character_id && ids.add(i.character_id));
  (place.worker_character_ids || []).forEach((id) => id && ids.add(id));
  Object.keys(place.worker_job_titles || {}).forEach((id) => ids.add(id));
  (place.workplaces || []).forEach((w) => (w.worker_character_ids || []).forEach((id) => id && ids.add(id)));

  const list = [...ids].filter(Boolean).slice(0, 80);
  if (list.length === 0) return {};
  const records = await base44.asServiceRole.entities.Character
    .filter({ id: { $in: list } }, null, 80)
    .catch(() => []);
  const map = {};
  (records || []).forEach((c) => { if (c?.id) map[c.id] = c.name || c.display_name || null; });
  return map;
}

export function professionalKnowledgeBlock(place, names = {}) {
  if (!place) return '';
  const nameOf = (id) => names[id] || null;
  const category = norm(place.category);
  const isFacility = ['medical', 'jail_prison', 'school'].includes(category);
  const sections = [];

  // ── PATIENTS, INMATES, RESIDENTS: THE FACILITY'S OWN SPACES ────────────────
  if (isFacility) {
    const units = (place.residential_units || []).filter((u) => (u.occupant_character_ids || []).length > 0);
    if (units.length > 0) {
      const label = category === 'medical' ? 'patients' : category === 'jail_prison' ? 'inmates' : 'residents';
      const lines = units.map((u) => {
        const people = (u.occupant_character_ids || []).map(nameOf).filter(Boolean);
        return `- ${u.unit_name}: ${people.length ? people.join(', ') : `${(u.occupant_character_ids || []).length} ${label} on record`}`;
      });
      sections.push(
        `The ${label} ${place.name} actually holds, by room:\n${lines.join('\n')}\n`
        + `A person assigned to one of these rooms is IN this facility even when they are not in the reception area. Never say someone is absent because they are in their room.`
      );
    }

    // The inmate roster is the facility's own record of who is in custody here.
    if (category === 'jail_prison') {
      const active = (place.inmates || []).filter((i) => i?.confinement_status !== 'released');
      if (active.length > 0) {
        const lines = active.map((i) => {
          const cell = (place.residential_units || []).find((u) => (u.occupant_character_ids || []).includes(i.character_id));
          return `- ${i.character_name || nameOf(i.character_id) || 'an inmate'}${cell ? ` — ${cell.unit_name}` : ' — no cell recorded'} (${i.confinement_status || 'in custody'})`;
        });
        sections.push(`People currently in custody at ${place.name}:\n${lines.join('\n')}`);
      }
    }
  }

  // ── WHO WORKS HERE, IN WHAT POSITION, AND WHETHER THEIR SHIFT IS RUNNING ───
  const titles = place.worker_job_titles || {};
  const shifts = place.worker_shifts || {};
  const workerIds = [...new Set([
    ...(place.worker_character_ids || []),
    ...Object.keys(titles),
    ...(place.workplaces || []).flatMap((w) => w.worker_character_ids || []),
  ])].filter(Boolean).slice(0, 40);

  if (workerIds.length > 0) {
    const now = easternNow();
    const lines = workerIds.map((id) => {
      const name = nameOf(id);
      if (!name) return null;
      const title = titles[id] || null;
      const business = (place.workplaces || []).find((w) => (w.worker_character_ids || []).includes(id));
      const status = dutyStatus(shifts[id], now);
      const duty = status
        ? status.running && status.onScheduledDay
          ? `on duty now (${status.start}–${status.end})`
          : status.onScheduledDay
            ? `off duty now — shift is ${status.start}–${status.end}`
            : `not scheduled today — shift is ${status.start}–${status.end}`
        : 'no shift recorded';
      return `- ${name}${title ? ` — ${title}` : ''}${business && norm(business.name) !== norm(place.name) ? ` at ${business.name}` : ''} · ${duty}`;
    }).filter(Boolean);

    if (lines.length > 0) {
      sections.push(
        `People employed at ${place.name}, as this workplace records them:\n${lines.join('\n')}\n`
        + `Employment is not presence and duty status is not identity. Someone on duty may be working in an internal room or department rather than standing here, and an employee who is off duty is still someone this workplace knows and can speak about. Use the position actually recorded for each person — never assume a person holds a role just because they work here.`
      );
    }
  }

  if (sections.length === 0) return '';

  return `\n\n═══ YOUR WORKPLACE'S OWN OPERATIONAL INFORMATION ═══\n`
    + `If you work here, or you are staffing this place in a professional capacity, this is the information your position gives you. Use it when someone asks about a patient, an inmate, a colleague or a room — answer from these records, and never invent a room, a cell, a person or an assignment that is not listed. If something is genuinely not on record, say you do not have it.\n\n`
    + sections.join('\n\n');
}