import { base44 } from "@/api/base44Client";
import { courtCaseTypeLabel } from "@/lib/governmentVenues";
import { originalCaseDescription } from "@/lib/courtCaseSummary";

/**
 * courtCaseRecords.js
 *
 * The one saved form of a court case: the case the user explicitly paused, and the case the
 * user made public so The Weekly may report its developments. It writes nothing for a case
 * the user left alone — a record exists only because one of those two choices was made.
 *
 * The courtroom itself stays in Scenes. This file only carries what the case would need to be
 * continued or reported: its own description, a narrative summary of what happened, and who
 * held which role.
 */

/** How a case identifies itself when the user looks for it again. */
export function courtCaseLabel(courtCase) {
  const type = courtCaseTypeLabel(courtCase?.case_type || 'other');
  const defendant = (courtCase?.assignments || []).find((a) => a.roleKey === 'defendant');
  if (defendant?.name) return `${type}: Defendant ${defendant.name}`;
  const described = String(courtCase?.description || '').trim();
  return described ? `${type}: ${described.slice(0, 60)}` : type;
}

function caseFile(courtCase, location, ownerEmail, status, summary) {
  return {
    owner_email: ownerEmail,
    case_id: courtCase.case_id,
    location_id: location?.id || courtCase.location_id || null,
    location_name: location?.name || courtCase.location_name || null,
    label: courtCaseLabel(courtCase),
    case_type: courtCase.case_type || 'other',
    // The case's own description. What happened in earlier sessions is carried by the
    // summary, so it is never folded into the description again.
    description: originalCaseDescription(courtCase),
    // The narrative summary of the proceeding itself, written from what was actually said and
    // done in the courtroom — never from the activities that were pressed.
    summary: typeof summary === 'string' ? summary : '',
    status,
    is_public: courtCase.public_case === true,
    roles: courtCase.roles || {},
    assignments: courtCase.assignments || [],
    proceedings: courtCase.proceedings || [],
    paused_at: status === 'paused' ? new Date().toISOString() : null,
    updated_at: new Date().toISOString(),
  };
}

/**
 * Save this case as it stands. A case keeps one record: saving it again — when the user pauses
 * it, or when a public case reaches a further development — updates that same record instead
 * of collecting copies.
 */
export async function saveCourtCaseFile({ courtCase, location, ownerEmail, status = 'ongoing', summary = '' }) {
  if (!courtCase?.case_id || !ownerEmail) return null;
  const payload = caseFile(courtCase, location, ownerEmail, status, summary);
  const existing = await base44.entities.CourtCaseRecord.filter({
    owner_email: ownerEmail,
    case_id: courtCase.case_id,
  });
  if (existing?.[0]) return await base44.entities.CourtCaseRecord.update(existing[0].id, payload);
  return await base44.entities.CourtCaseRecord.create(payload);
}

/** A saved case that has been continued is used up: it is no longer offered again. */
export async function deleteCourtCaseFile(id) {
  if (!id) return;
  await base44.entities.CourtCaseRecord.delete(id);
}