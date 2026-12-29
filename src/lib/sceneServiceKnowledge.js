/**
 * sceneServiceKnowledge
 *
 * The staff of a place answer from the place's own records — the same established capability
 * the hotel already uses for its rooms. A receptionist asked about a patient says the room the
 * facility actually assigned; a correctional officer asked about an inmate says the cell the
 * facility actually assigned; a school's staff know which teachers work there.
 *
 * WHO RECEIVES IT: the service staff answering at this place, and nobody else. An ordinary
 * visitor is never handed a patient roster, a cell assignment or an employee list just for
 * walking in.
 *
 * Everything here is read from the place's existing records, including its internal workplaces
 * — never the parent property's employment standing in for the workplace inside it. Duty status
 * comes from the app's existing on-shift authority that the scene already computed; no second
 * schedule interpretation is made here. Nothing is truncated: a room, a cell or an employee that
 * is on record is listed.
 */

const norm = (v) => String(v || '').trim().toLowerCase();

export function buildServiceKnowledgeBlock({ location, nameOf = () => null, onDutyIds = null, staffPresent = false }) {
  if (!staffPresent || !location) return '';
  const name = (id) => nameOf(id) || null;
  const onDuty = onDutyIds ? new Set(onDutyIds) : null;
  const sections = [];

  // ── WHO THE PLACE HOLDS, IN THE SPACE IT ACTUALLY ASSIGNED ─────────────────
  const units = (location.residential_units || [])
    .map((u) => ({
      unit: u.unit_name,
      people: (u.occupant_character_ids || []).map(name).filter(Boolean),
    }))
    .filter((u) => u.unit && u.people.length > 0);

  if (units.length > 0) {
    sections.push(
      `Rooms this facility has assigned right now:\n${units.map((u) => `- ${u.unit}: ${u.people.join(', ')}`).join('\n')}\n`
      + `Someone assigned to one of these rooms is IN this facility, even when they are not standing at your desk. `
      + `Never say a person is not here because they are in their room or cell.`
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
    sections.push(`People currently in custody here:\n${lines.join('\n')}`);
  }

  // ── WHO WORKS HERE, IN THE POSITION ACTUALLY RECORDED ──────────────────────
  // The place's own staff, and the staff of each workplace inside it. An internal workplace's
  // people are read as that workplace's, never replaced by the parent property's list.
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
      + `Use the position actually recorded for each person. Employment is not presence: someone on duty may be working in an internal room rather than standing here, and an employee who is not on duty still works here.`
    );
  }

  if (sections.length === 0) return '';

  return [
    '',
    '=== WHAT YOUR POSITION HERE LETS YOU ANSWER ===',
    'This is your workplace\'s own information, and it is yours because you work here. Answer from it when someone asks about a patient, an inmate, a colleague or a room.',
    '⛔ Never invent a room, a cell, a person, an assignment or a status that is not listed. If it is genuinely not on record, say you do not have it.',
    '⛔ This is your professional information, not general knowledge: do not recite it unprompted, and do not hand it to someone who has no business asking.',
    sections.join('\n\n'),
    '===',
    '',
  ].join('\n');
}