/**
 * vacationNarrativeGuard.js — an active vacation suspends every employer duty.
 *
 * The character's own authoritative Vacation Mode is the only authority here. While it is
 * on, no narrative may put them back to work — not at a workplace, and not remotely from a
 * hotel room or any other vacation location. It adds no state and changes no schedule: when
 * Vacation Mode ends, this block stops being added and the existing employment and
 * scheduling rules apply again unchanged.
 */
export function vacationNarrativeBlock(character) {
  if (!character || character.vacation_mode !== true) return "";
  const name = character.name || character.display_name || "They";
  return `

════════════════════════════════════
VACATION MODE — ACTIVE (AUTHORITATIVE, READ BEFORE ANY NARRATIVE)
════════════════════════════════════
${name} is on vacation right now. Their employer's obligations are suspended for the entire vacation.

FORBIDDEN — none of these may appear in any narrative, message, scene beat or summary while this is active:
  ✗ reporting to their workplace, being at work, "checking in" on a shift, or working a shift
  ✗ performing their normal job responsibilities, serving customers, or doing their usual duties
  ✗ reviewing, opening, editing or finishing work files, reports, spreadsheets, emails or paperwork for their employer
  ✗ working on employer projects, deadlines, quotas or targets — INCLUDING remotely from a hotel room, a vacation rental or any other vacation location
  ✗ inventing a workday, a deadline, project stress, a boss chasing them, or guilt about work left behind

WHAT THIS DAY ACTUALLY IS:
  ✓ rest, leisure, travel, sightseeing, meals, the pool or beach, shopping, reading, time with whoever is with them
  ✓ ordinary vacation life at the place they actually are
  ✓ if work is mentioned at all, it is only as something that is NOT happening now — with no deadline, task or project stress carried into the present
════════════════════════════════════`;
}