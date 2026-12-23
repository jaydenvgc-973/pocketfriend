/**
 * explicitVisit.ts
 *
 * Was *this* visit's duration already stated?
 *
 * A stated activity block governs the visit it was made for, and nothing else. The stay lock
 * that carried it is released when the block ends, so the lock cannot say what happened
 * afterwards — the commitment can: it holds the destination, the stated ending time and its own
 * arrival, and it outlives the lock. A visit whose duration was stated has already had it
 * decided, so the ordinary three hours never begins behind it once the block is over. It starts
 * no lock, moves nobody, and a later visit of its own keeps its own ordinary duration.
 *
 * ── WHAT MAKES IT THE SAME VISIT ────────────────────────────────────────────
 * The visit is identified by the arrival that actually happened — `last_arrived_time`, written
 * only by the presence authority and preserved when a presence is merely reaffirmed. A block
 * belongs to that visit when its own arrival (`completed_at`, stamped when the arrival that
 * fulfilled it happened) falls inside the current visit, or when the block was established
 * during it (`created_at`). A block made for an earlier visit therefore cannot reach a later
 * arrival at the same place, at any hour of any day — and because nothing here writes a
 * timestamp, no arrival is ever moved to produce the outcome.
 *
 * ── WHY THE QUERY IS THE ASSOCIATION, NOT A RECORD COUNT ────────────────────
 * Only commitments that could belong to this visit are asked for: their own arrival, or their
 * creation, is at or after this visit began. How many unrelated commitments a person has
 * accumulated can therefore never decide whether this visit is recognised, and no historical
 * commitment is loaded.
 *
 * ── WHAT IS NEVER ASSUMED ───────────────────────────────────────────────────
 * A shared rabbit-hole designation is not an identity: two different off-screen places both
 * carry it, so it can never produce a match on its own. An off-screen place is identified by
 * its own name — which carries the World it is in — evaluated before any generic identifier.
 * A real record is identified by its own id. A commitment at one establishment therefore never
 * governs a visit to another, however alike their names or purposes.
 */

const RABBIT_HOLE_ID = 'rabbit_hole';

// Absorbs only the write order of two fields stamped from the same arrival event
// (`completed_at` on the commitment, `last_arrived_time` on the character). It is not a
// behavioural window, and it never lets a block from another visit qualify.
const ARRIVAL_STAMP_DRIFT_MS = 2 * 60 * 1000;

const normalizePlaceName = (value: string | null | undefined): string =>
  String(value || '').replace(/\s+/g, ' ').trim().toLowerCase();

const timeOf = (value: any): number => (value ? new Date(value).getTime() : NaN);

export async function hasExplicitActivityVisit(base44: any, char: any): Promise<boolean> {
  if (!char?.id || !char?.owner_email) return false;

  const arrivalMs = timeOf(char.last_arrived_time);
  if (!Number.isFinite(arrivalMs)) return false;

  const destId = char.resolved_current_location_id || null;
  const destName = normalizePlaceName(char.resolved_current_location_name);
  const currentIsOffScreen = !destId || destId === RABBIT_HOLE_ID;
  if (currentIsOffScreen && !destName) return false;

  const sinceIso = new Date(arrivalMs - ARRIVAL_STAMP_DRIFT_MS).toISOString();

  let rows: any[] | null = null;
  try {
    rows = await base44.asServiceRole.entities.CharacterCommitment.filter({
      character_id: char.id,
      owner_email: char.owner_email,
      activity_end_time: { $exists: true },
      // This establishment's own commitments — a real record by its id, an off-screen place by
      // the designation they all share (its name is compared below).
      destination_location_id: currentIsOffScreen ? RABBIT_HOLE_ID : destId,
      // This visit began at or after the block was made, or at or after its own arrival.
      $or: [
        { created_at: { $gte: sinceIso } },
        { completed_at: { $gte: sinceIso } },
      ],
    }, null, 50);
  } catch { return false; }

  // ── IS THIS THE SAME ESTABLISHMENT? ──────────────────────────────────────
  // Evaluated on the commitment's own identity, never on the character's identifier, so a
  // generic rabbit-hole designation can never stand in for a real match.
  const sameEstablishment = (c: any): boolean => {
    const commitId = String(c?.destination_location_id || '').trim();
    if (!commitId || commitId === RABBIT_HOLE_ID) {
      const commitName = normalizePlaceName(c?.destination_location_name);
      return !!commitName && commitName === destName;
    }
    return !currentIsOffScreen && commitId === destId;
  };

  return (rows || []).some((c) => {
    if (!c?.activity_end_time) return false;
    // A cancelled, blocked or failed commitment never established an activity. The lifecycle
    // does not move a completed block out of `arrived` / `active`, so nothing else is excluded.
    if (c.status === 'cancelled' || c.status === 'blocked' || c.status === 'failed') return false;
    if (!sameEstablishment(c)) return false;

    const blockEndMs = timeOf(c.activity_end_time);
    if (!Number.isFinite(blockEndMs)) return false;

    const completedMs = timeOf(c.completed_at);
    const createdMs = Number.isFinite(timeOf(c.created_at))
      ? timeOf(c.created_at)
      : timeOf(c.expected_arrival_time);

    // Its own arrival happened during this visit, before the block ended.
    if (Number.isFinite(completedMs)
      && completedMs >= arrivalMs - ARRIVAL_STAMP_DRIFT_MS
      && completedMs <= blockEndMs) return true;

    // Or it was established during this visit.
    return Number.isFinite(createdMs)
      && createdMs >= arrivalMs - ARRIVAL_STAMP_DRIFT_MS
      && createdMs <= blockEndMs;
  });
}