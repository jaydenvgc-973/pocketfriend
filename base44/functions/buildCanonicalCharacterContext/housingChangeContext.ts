/**
 * THE CHARACTER'S OWN HOUSING CHANGE.
 *
 * The Log Housing Change modal records what it established as one entry on the character's
 * own memory (`source_event_type: 'housing_change'`). This reads that entry back, so the
 * character knows the move happened, why, where from, who came with them and who already
 * lives there — and so a residence they have only just moved into is never spoken about as
 * a home they have had for years.
 *
 * Read-only: nothing here writes, re-derives, or invents a reason the user did not choose.
 * Times are stated in Eastern, the app's authoritative timezone.
 */
const HOUSING_REASON_LINES: Record<string, string> = {
  voluntary_move: 'You chose to move.',
  eviction: 'You were evicted.',
  kicked_out: 'You were kicked out.',
  could_not_afford: 'You could not afford to stay there.',
  safety_concern: 'You left because you were not safe there.',
  family_conflict: 'Family conflict made staying there impossible.',
  relationship_change: 'A change in a relationship led to this move.',
  breakup_separation: 'A relationship ended, and the home you shared ended with it.',
  job_change: 'A job change led to this move.',
  shelter_placement: 'You were placed in a shelter.',
  hotel_placement: 'You were placed in temporary lodging.',
  released_from_incarceration: 'You were released from incarceration or detention and needed somewhere to go.',
  lost_housing: 'You lost your housing.',
  temporary_displacement: 'You were temporarily displaced.',
  entered_homelessness: 'You became homeless.',
  household_move: 'Your household moved.',
  moving_in_with_someone: 'You moved in with someone.',
  moving_out_from_someone: 'You moved out of a place you had been staying with someone.',
  unknown_reason: 'You do not have a clear reason you can point to, so do not invent one.',
  other: 'You have your own reasons for this move.',
};

export function buildHousingChangeLines(character: any): string[] {
  const entries = (Array.isArray(character?.memories) ? character.memories : [])
    .filter((m: any) => m && m.source_event_type === 'housing_change' && m.source_event_at);
  if (entries.length === 0) return [];

  const latest = entries.reduce((a: any, b: any) =>
    new Date(b.source_event_at) > new Date(a.source_event_at) ? b : a);
  const movedAt = new Date(latest.source_event_at);
  if (isNaN(movedAt.getTime())) return [];

  const hoursSince = (Date.now() - movedAt.getTime()) / 3600000;
  const whenET = movedAt.toLocaleString('en-US', {
    timeZone: 'America/New_York', month: 'long', day: 'numeric', year: 'numeric',
    hour: 'numeric', minute: '2-digit', hour12: true,
  });
  const place = latest.source_location_name
    ? `${latest.source_location_name}${latest.source_unit_name ? ` — ${latest.source_unit_name}` : ''}`
    : null;
  const thereNow = !!latest.source_location_id && character.resolved_current_location_id === latest.source_location_id;
  const justHappened = hoursSince >= 0 && hoursSince <= 72;
  const lines: string[] = [];

  if (place && thereNow) {
    lines.push(justHappened
      ? `HOUSING CHANGE — YOU HAVE JUST MOVED IN: ${place}, on ${whenET} Eastern. This is where you live now, and you have not lived there long. Do not describe an established routine, familiar neighbours, or a home you have had for years. You may say you just moved in, that you are still getting settled, or that this is where you live now.`
      : `YOUR HOME — you moved to ${place} on ${whenET} Eastern, and you have lived there since.`);
  } else if (place) {
    lines.push(`YOUR HOME HAS CHANGED — you now live at ${place}, since ${whenET} Eastern, but you have not moved in yet. You are still at ${character.resolved_current_location_name || 'where you were'}. Do not describe being at ${latest.source_location_name}, and do not say you live there yet.`);
  } else {
    lines.push(`HOUSING CHANGE — since ${whenET} Eastern you have had no fixed residence. You are not housed, whatever else is happening.`);
  }

  const reasonLine = HOUSING_REASON_LINES[latest.source_reason] || null;
  if (reasonLine) {
    lines.push(`WHY YOU MOVED: ${reasonLine}${latest.source_reason_note ? ` ${latest.source_reason_note}` : ''}`);
  }
  if (latest.source_previous_location_name) {
    lines.push(`BEFORE THIS: ${latest.source_previous_location_name}.`);
  } else if (latest.source_previous_housing_context === 'homeless_unsheltered') {
    lines.push('BEFORE THIS: you had no fixed residence.');
  }
  if (Array.isArray(latest.source_co_movers) && latest.source_co_movers.length > 0) {
    lines.push(`MOVED WITH: ${latest.source_co_movers.join(', ')}.`);
  }
  if (Array.isArray(latest.source_residents) && latest.source_residents.length > 0) {
    lines.push(`ALREADY LIVING THERE: ${latest.source_residents.join(', ')}.`);
  }
  return lines;
}