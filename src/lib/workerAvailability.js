import { calculateCharacterAvailability, formatShiftDisplay } from "@/lib/characterAvailabilityEngine";
import { resolveAcademicScheduleRows } from "@/lib/educationScheduleRows";
import { DAY_LABELS } from "@/lib/locationFormConfig";

/** A shift as one readable line: hours, then the days it covers. */
export function formatShift(shift) {
  if (!shift) return null;
  const parts = [];
  if (shift.start && shift.end) parts.push(`${shift.start}–${shift.end}`);
  if (shift.days?.length > 0) parts.push(shift.days.map(d => DAY_LABELS[d]).join('/'));
  return parts.join(' ') || null;
}

export function isShiftCurrentlyActive(shift) {
  if (!shift?.start || !shift?.end || !shift?.days) return false;
  const now = new Date();
  const day = now.getDay();
  const hour = now.getHours();
  if (!shift.days.includes(day)) return false;
  const [startH] = shift.start.split(':').map(Number);
  const [endH] = shift.end.split(':').map(Number);
  return hour >= startH && hour < endH;
}

/**
 * Everything a worker picker shows about a character's employment and class schedule,
 * read from the existing location and enrollment records.
 */
export function getWorkerAvailabilityV2(character, allLocations, currentLocationId = null) {
  if (!character) return { status: 'unavailable', allJobs: [] };

  const seenLocIds = new Set();
  const allJobs = [];

  // ── SOURCE 1: LocationReference.worker_character_ids (ground truth) ──────────
  // Scan ALL locations for any that list this character as a worker.
  // This catches assignments where Character.occupation_location_id hasn't been synced yet.
  // A multi-purpose property employs people through the businesses inside it, so each of
  // those businesses is listed by its own name — the property is only where it operates.
  allLocations.forEach(loc => {
    if (seenLocIds.has(loc.id)) return;
    const isPropertyWorker = (loc.worker_character_ids || []).includes(character.id);
    const memberWorkplaces = (loc.workplaces || [])
      .filter(w => w?.name && (w.worker_character_ids || []).includes(character.id));
    if (!isPropertyWorker && memberWorkplaces.length === 0) return;
    seenLocIds.add(loc.id);
    const shift = formatShiftDisplay(loc.worker_shifts?.[character.id]);
    const jobTitle = loc.worker_job_titles?.[character.id] || null;
    if (memberWorkplaces.length > 0) {
      memberWorkplaces.forEach(w => {
        allJobs.push({ name: w.name, title: jobTitle, shift, locationId: loc.id });
      });
      return;
    }
    // The property being edited is what this picker is assigning to, so the property
    // itself is not listed — its businesses above still are.
    if (loc.id === currentLocationId) return;
    allJobs.push({ name: loc.name, title: jobTitle, shift, locationId: loc.id });
  });

  // ── SOURCE 2: Character.occupation_location_id (may be ahead of LocationReference) ──
  if (character.occupation_location_id && character.occupation_location_id !== currentLocationId && !seenLocIds.has(character.occupation_location_id)) {
    const loc = allLocations.find(l => l.id === character.occupation_location_id);
    if (loc) {
      seenLocIds.add(loc.id);
      const shift = loc.worker_shifts?.[character.id];
      const jobTitle = character.work_details?.job_title || loc.worker_job_titles?.[character.id] || null;
      allJobs.push({ name: loc.name, title: jobTitle, shift: formatShiftDisplay(shift), locationId: loc.id });
    } else {
      // Location not in map yet — use Character-stored name as fallback
      const storedName = character.occupation_location_name;
      if (storedName) {
        seenLocIds.add(character.occupation_location_id);
        const storedTitle = character.work_details?.job_title || null;
        const storedShift = (character.work_start_time && character.work_end_time)
          ? formatShiftDisplay({ start: character.work_start_time, end: character.work_end_time, days: character.work_days })
          : null;
        allJobs.push({ name: storedName, title: storedTitle, shift: storedShift, locationId: character.occupation_location_id });
      }
    }
  }

  // ── SOURCE 3: Character.additional_occupation_locations ───────────────────────
  if (Array.isArray(character.additional_occupation_locations)) {
    character.additional_occupation_locations.forEach(addlOcc => {
      if (!addlOcc.location_id) return;
      if (addlOcc.location_id === currentLocationId) return;
      if (seenLocIds.has(addlOcc.location_id)) return;
      seenLocIds.add(addlOcc.location_id);
      const loc = allLocations.find(l => l.id === addlOcc.location_id);
      if (loc) {
        const shift = loc.worker_shifts?.[character.id];
        const jobTitle = addlOcc.job_title || loc.worker_job_titles?.[character.id] || null;
        allJobs.push({ name: addlOcc.location_name || loc.name, title: jobTitle, shift: formatShiftDisplay(shift), locationId: loc.id });
      } else if (addlOcc.location_name) {
        // Location not loaded — use Character-stored data
        allJobs.push({ name: addlOcc.location_name, title: addlOcc.job_title || null, shift: null, locationId: addlOcc.location_id });
      }
    });
  }

  const availability = calculateCharacterAvailability(character, allLocations, currentLocationId);

  return {
    status: availability.status,
    jobCount: allJobs.length,
    allJobs,
    // The character's own class days and hours, read from their enrollment records —
    // shown beside their work schedules so an employee is never scheduled over a class.
    allEducation: resolveAcademicScheduleRows(character),
    isOnShiftNow: availability.isOnShiftNow,
  };
}