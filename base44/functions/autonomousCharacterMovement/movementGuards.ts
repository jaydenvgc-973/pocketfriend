/**
 * movementGuards — the stay-lock validator, the shared time helper and the effective home.
 *
 * Moved out of the movement entry so the movement loop keeps one definition of each.
 * Behaviour is unchanged: no network call, no duplicated sleep/work/school logic, and the
 * Vacation Home is the effective home only while Vacation Mode is on.
 */

// ── INLINE PRESENCE STAY LOCK VALIDATOR ──────────────────────────────────────
export function validateStayLock(char, nowET) {
  if (!char || char.presence_stay_lock !== true) {
    return { shouldRespectLock: false, shouldReleaseLock: false, reason: 'no_lock_active', authority: null, lockReason: null, proof: 'Lock not active' };
  }

  const lockReason = char.presence_stay_lock_reason || null;
  const lockAuthority = char.presence_stay_lock_authority || null;
  const lockExpiresAt = char.presence_stay_lock_expires_at || null;

  // ── AN ORDINARY SCENES-EXIT STAY IS A VISIT, NOT CONFINEMENT ─────────────
  // Leaving someone at a place means they stay when the account holder leaves. It never
  // suspends their own life, so this lock is released and the established visit, activity
  // completion, needs and return-home behaviour resume. An intentional Stay Overnight
  // ('overnight_stay…') is a different commitment and keeps its lock.
  if (lockReason === 'user_scene_stay') {
    return { shouldRespectLock: false, shouldReleaseLock: true, releaseReason: 'ordinary_visit_not_confinement', authority: lockAuthority, lockReason: lockReason, proof: 'An ordinary visit continues independently — it does not confine' };
  }

  // Legacy lock detection
  const isLegacy = !lockReason && !lockAuthority && !lockExpiresAt && !char.presence_stay_lock_release_condition;

  if (isLegacy) {
    const lockSetAt = char.presence_stay_lock_set_at ? new Date(char.presence_stay_lock_set_at).getTime() : null;
    const lockLocId = char.presence_stay_lock_location_id || null;
    const curLocId = char.resolved_current_location_id || null;

    if (!lockSetAt) {
      return { shouldRespectLock: false, shouldReleaseLock: true, releaseReason: 'orphaned_legacy_lock_no_timestamp', authority: lockAuthority, lockReason: lockReason, proof: 'Legacy lock missing set_at' };
    }
    if (lockLocId && curLocId && lockLocId !== curLocId) {
      return { shouldRespectLock: false, shouldReleaseLock: true, releaseReason: 'legacy_lock_location_mismatch', authority: lockAuthority, lockReason: lockReason, proof: `Locked at ${lockLocId}, now at ${curLocId}` };
    }
    if (nowET.getTime() - lockSetAt > 12 * 60 * 60 * 1000) {
      return { shouldRespectLock: false, shouldReleaseLock: true, releaseReason: 'stale_legacy_lock', authority: lockAuthority, lockReason: lockReason, proof: 'Legacy lock > 12 hours old' };
    }
  }

  // Expiration
  if (lockExpiresAt && nowET > new Date(lockExpiresAt)) {
    return { shouldRespectLock: false, shouldReleaseLock: true, releaseReason: 'expired', authority: lockAuthority, lockReason: lockReason, proof: `Expired at ${lockExpiresAt}` };
  }

  // Emergency override — PRESERVE SLEEP LOCK
  if ((char.energy_value ?? 75) < 10 || (char.health_value ?? 80) < 25) {
    if (lockReason === 'sleep_state') {
      return { shouldRespectLock: true, shouldReleaseLock: false, reason: 'valid_active_lock', authority: lockAuthority, lockReason: lockReason, proof: `Sleep lock preserved — low energy/health is the active root cause and sleep is the recovery response (Energy: ${char.energy_value}, Health: ${char.health_value})` };
    }
    return { shouldRespectLock: false, shouldReleaseLock: true, releaseReason: 'emergency_need_override', authority: 'needs_system', lockReason: lockReason, proof: `Energy: ${char.energy_value}, Health: ${char.health_value}` };
  }

  // Observe authoritative state — do NOT duplicate sleep/work/school logic
  const status = char.resolved_presence_status || '';
  const sourceReason = char.resolved_source_reason || '';

  if (lockReason === 'sleep_state') {
    if (status !== 'sleeping' && status !== 'napping') {
      return { shouldRespectLock: false, shouldReleaseLock: true, releaseReason: 'sleep_obligation_completed', authority: lockAuthority, lockReason: lockReason, proof: `No longer sleeping (status=${status})` };
    }
  }
  if (lockReason === 'work_shift') {
    if (status !== 'at_work' && sourceReason !== 'work_schedule') {
      return { shouldRespectLock: false, shouldReleaseLock: true, releaseReason: 'work_shift_completed', authority: lockAuthority, lockReason: lockReason, proof: `No longer at work (status=${status})` };
    }
  }
  if (lockReason === 'school_schedule') {
    if (status !== 'at_school' && sourceReason !== 'school_schedule') {
      return { shouldRespectLock: false, shouldReleaseLock: true, releaseReason: 'school_schedule_completed', authority: lockAuthority, lockReason: lockReason, proof: `No longer at school (status=${status})` };
    }
  }

  // An ordinary Scenes-exit stay was already released above: it is a visit, never
  // confinement, so no release condition of its own is evaluated here.

  return { shouldRespectLock: true, shouldReleaseLock: false, reason: isLegacy ? 'valid_legacy_lock' : 'valid_active_lock', authority: lockAuthority, lockReason: lockReason, proof: isLegacy ? 'Legacy lock respected' : `Lock '${lockReason}' still active` };
}

// ── SHARED TIME HELPER ────────────────────────────────────────────────────────
export function toMin(t) { if (!t) return null; const [h, m] = t.split(':').map(Number); return h * 60 + (m || 0); }

// ── VACATION MODE EFFECTIVE HOME ──────────────────────────────────────────────
// When Vacation Mode is ON and a Vacation Home is designated, the Vacation Home is the
// effective home. The permanent home is never overwritten.
export function getEffectiveHomeId(char) {
  if (char.vacation_mode === true && char.vacation_home_location_id) {
    return char.vacation_home_location_id;
  }
  return char.current_home_location_id || null;
}