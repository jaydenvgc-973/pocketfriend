/**
 * sceneServiceKnowledge
 *
 * The staff of a place answer from the place's own records — the same established capability
 * the hotel already uses for its rooms. Asked what room a patient is in, a hospital's staff say
 * the room the facility actually assigned; a correctional facility's staff say the cell an
 * inmate actually holds; a workplace's staff know who works there and what is recorded for them.
 *
 * WHO RECEIVES IT: only the people doing a staff function here — the temporary service NPCs
 * working the venue, and established characters employed here in their assigned professional
 * capacity. Being an NPC, being present, or being in the cast establishes nothing. Visitors,
 * patients, people in custody, the rest of the cast and the person being asked about receive
 * none of it.
 *
 * WHOSE NAMES IT USES: the people the place itself assigns, resolved by their own character ids
 * through the existing cross-account identity pathway (`resolveLocationPeopleIdentities`). The
 * answer therefore never depends on who happens to be in the scene, in the cast or in a
 * conversation: if the facility has Billy in room 101, its staff can say so, whoever owns him.
 *
 * Everything is read from the place's existing records, including its internal workplaces — the
 * parent property's employment never stands in for the workplace inside it. Duty status comes
 * from the app's existing on-shift authority; no second schedule is calculated here. Nothing is
 * truncated: a room, a cell or an employee that is on record is listed.
 *
 * An assignment is a record, not presence: nothing here claims a person is standing in the
 * building. And staff simply answer when asked — there is no permission to weigh.
 */
import { base44 } from '@/api/base44Client';

const norm = (v) => String(v || '').trim().toLowerCase();

/** Every person the place already assigns — the same associations the place itself records. */
function assignedIds(location) {
  const ids = new Set();
  const add = (id) => { if (typeof id === 'string' && id) ids.add(id); };
  (location.worker_character_ids || []).forEach(add);
  (location.resident_character_ids || []).forEach(add);
  (location.residents || []).forEach((r) => add(r?.character_id));
  (location.inmates || []).forEach((i) => add(i?.character_id));
  (location.enrolled_students || []).forEach((s) => add(s?.character_id));
  (location.religious_members || []).forEach((m) => add(m?.character_id));
  (location.gym_members || []).forEach(add);
  (location.workplaces || []).forEach((w) => (w.worker_character_ids || []).forEach(add));
  (location.residential_units || []).forEach((u) => (u.occupant_character_ids || []).forEach(add));
  (location.environments || []).forEach((e) => (e.occupant_character_ids || []).forEach(add));
  return [...ids];
}

/**
 * The actual names of the people this place assigns, resolved from their own character records
 * by id — cross-account included. The place's own assignment is the authorization, and nobody
 * has to be in the scene for their name to resolve.
 */
async function resolveAssignedNames(location) {
  const ids = assignedIds(location);
  if (ids.length === 0) return {};
  const res = await base44.functions
    .invoke('resolveLocationPeopleIdentities', { location_id: location.id, ids })
    .catch(() => null);
  const map = {};
  (res?.data?.people || []).forEach((p) => { if (p?.id && p?.name) map[p.id] = p.name; });
  return map;
}

export async function buildServiceKnowledgeBlock({ location, nameOf = () => null, onDutyIds = null, staff = [] }) {
  if (!location) return '';
  const staffList = (staff || []).filter((s) => s?.name);
  if (staffList.length === 0) return '';

  const resolvedNames = await resolveAssignedNames(location);
  const name = (id) => resolvedNames[id] || nameOf(id) || null;
  const onDuty = onDutyIds ? new Set(onDutyIds) : null;
  const sections = [];

  // ── THE ROOMS THIS PLACE HAS ASSIGNED ──────────────────────────────────────
  const units = (location.residential_units || [])
    .map((u) => ({ unit: u.unit_name, people: (u.occupant_character_ids || []).map(name).filter(Boolean) }))
    .filter((u) => u.unit && u.people.length > 0);

  if (units.length > 0) {
    sections.push(
      `Rooms this facility has assigned:\n${units.map((u) => `- ${u.unit}: ${u.people.join(', ')}`).join('\n')}\n`
      + `This is the assignment on record. It is where the person is placed, and it is the answer to give when someone asks which room they are in.`
    );
  }

  // The custody roster the facility itself keeps.
  const inmates = (location.inmates || []).filter((i) => i?.confinement_status !== 'released');
  if (inmates.length > 0) {
    const lines = inmates.map((i) => {
      const cell = (location.residential_units || []).find((u) => (u.occupant_character_ids || []).includes(i.character_id));
      const who = i.character_name || name(i.character_id) || 'an inmate';
      return `- ${who}${cell ? ` — ${cell.unit_name}` : ' — no cell recorded'} (${i.confinement_status || 'in custody'})`;
    });
    sections.push(`People in custody here:\n${lines.join('\n')}`);
  }

  // ── WHO WORKS HERE, IN THE POSITION ACTUALLY RECORDED ──────────────────────
  const titles = location.worker_job_titles || {};
  const blocks = [];

  const mainStaff = [...new Set([...(location.worker_character_ids || []), ...Object.keys(titles)])].filter(Boolean);
  if (mainStaff.length > 0) blocks.push({ name: location.name, ids: mainStaff });

  (location.workplaces || []).forEach((w) => {
    const ids = [...new Set([...(w.worker_character_ids || []), ...Object.keys(titles).filter((id) => (w.worker_character_ids || []).includes(id))])].filter(Boolean);
    if (ids.length > 0) blocks.push({ name: w.name, ids });
  });

  const staffLines = [];
  blocks.forEach((b) => {
    b.ids.forEach((id) => {
      const who = name(id);
      if (!who) return;
      const title = titles[id] || null;
      const duty = onDuty ? (onDuty.has(id) ? 'on duty now' : 'not on duty now') : null;
      staffLines.push(`- ${who}${title ? ` — ${title}` : ''}${b.name && norm(b.name) !== norm(location.name) ? ` at ${b.name}` : ''}${duty ? ` · ${duty}` : ''}`);
    });
  });

  if (staffLines.length > 0) {
    sections.push(
      `People employed here, as this workplace records them:\n${staffLines.join('\n')}\n`
      + `Use the position actually recorded for each person. Employment is not presence: an employee who is not on duty still works here, and someone on duty may be working in an internal room rather than standing at the desk.`
    );
  }

  if (sections.length === 0) return '';

  const staffNames = staffList.map((s) => s.name).join(', ');
  return [
    '',
    '=== STAFF INFORMATION — FOR THE STAFF HERE ONLY ===',
    `This is ${location.name}'s own information, and it belongs to the people staffing it: ${staffNames}.`,
    `If you are one of them, answer from it. If you are anyone else in this scene — a visitor, a patient, someone in custody, or anyone else present — you do not have this information and must not use it.`,
    'Answer accurately and directly when someone asks. Never invent a room, a cell, a person, an assignment or a status that is not listed; if it is genuinely not on record, say you do not have it.',
    sections.join('\n\n'),
    '===',
    '',
  ].join('\n');
}