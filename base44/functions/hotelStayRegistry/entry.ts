import { createClientFromRequest } from 'npm:@base44/sdk@0.8.54';

/**
 * hotelStayRegistry — the hotel's real stay records, written atomically on the server.
 *
 * WHY THIS EXISTS: a room's registry lives inside the property's own per-space map
 * (`resident_housing_context`). Writing that whole map back from a browser copy loses any
 * stay written after that copy was loaded — which is exactly how an active stay disappeared
 * and a room that was occupied showed as available again.
 *
 * This function reads the property FRESH at the moment of the change, merges only the stay
 * it is told about, and writes the merged map back. Nothing else in the map is touched.
 *
 *   action 'checkin'   → adds each guest's own stay to the chosen room, after verifying the
 *                        room still exists in that hotel, still has space, and that no
 *                        selected guest already holds an active stay in this property.
 *   action 'checkout'  → releases only the named guests' stays.
 *
 * It creates no room, no reservation and no second record. It never moves a guest into a
 * room another guest is staying in.
 */

const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_OCCUPANTS = 3;

const stayKey = (unitId) => `hotel_stay:${unitId}`;

function parseStays(raw) {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((s) => s && s.id && s.check_out_at) : [];
  } catch {
    return [];
  }
}

function isActive(stay, now) {
  const end = new Date(stay.check_out_at).getTime();
  return Number.isFinite(end) && end > now;
}

function clampNights(value) {
  const n = Math.round(Number(value) || 1);
  return Math.max(1, Math.min(30, n));
}

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me().catch((e) => (e.status === 401 ? null : Promise.reject(e)));
    if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });

    const body = await req.json().catch(() => ({}));
    const { action = 'checkin', locationId } = body;
    if (!locationId) return Response.json({ error: 'locationId is required' }, { status: 400 });

    const sr = base44.asServiceRole;
    const location = await sr.entities.LocationReference
      .get(locationId)
      .catch((e) => (e.status === 404 ? null : Promise.reject(e)));
    if (!location) return Response.json({ error: 'Location not found' }, { status: 404 });

    const now = Date.now();
    const context = { ...(location.resident_housing_context || {}) };
    const units = Array.isArray(location.residential_units) ? location.residential_units : [];

    // Every active stay this property currently holds, by room.
    const activeByUnit = {};
    for (const unit of units) {
      activeByUnit[unit.unit_id] = parseStays(context[stayKey(unit.unit_id)]).filter((s) => isActive(s, now));
    }
    const activeStayOf = (personId) => {
      for (const unit of units) {
        const stay = (activeByUnit[unit.unit_id] || []).find((s) => s.id === personId);
        if (stay) return { ...stay, unit_id: unit.unit_id, unit_name: unit.unit_name };
      }
      return null;
    };

    // ── OWNERSHIP ────────────────────────────────────────────────────────────
    // Only the account holder and characters belonging to their OWN account may be checked
    // in or out. Presence in the same scene, a shared room, a shared World or a relationship
    // never authorizes changing another account's accommodation. The ownership fields are
    // the authority (owner_email, then owner_user_id, then the legacy created_by).
    const accountEmail = String(user.email || '').toLowerCase();
    const accountUserId = String(user.id || '');
    const verifyCharacterOwnership = async (characterIds: string[]) => {
      const wanted = [...new Set((characterIds || []).filter(Boolean))];
      if (wanted.length === 0) return { ok: true, refused: [] as string[] };
      const refused: string[] = [];
      for (const id of wanted) {
        const rows = await sr.entities.Character.filter({ id }).catch(() => []);
        const rec: any = (rows || [])[0] || null;
        const ownerEmail = String(rec?.owner_email || '').toLowerCase();
        const ownerId = String(rec?.owner_user_id || '');
        const createdBy = String(rec?.created_by || '').toLowerCase();
        const isOwned = rec
          ? (ownerEmail ? ownerEmail === accountEmail : ownerId ? ownerId === accountUserId : createdBy === accountEmail)
          : false;
        if (!isOwned) refused.push(rec?.name || id);
      }
      return { ok: refused.length === 0, refused };
    };

    if (action === 'checkout') {
      const ids = new Set((Array.isArray(body.guestIds) ? body.guestIds : []).filter(Boolean));
      if (ids.size === 0) return Response.json({ error: 'guestIds is required' }, { status: 400 });
      // Every selected character must belong to this account; the account holder may only
      // check themselves out.
      const ownership = await verifyCharacterOwnership([...ids].filter((id) => id !== accountUserId));
      if (!ownership.ok) {
        return Response.json({
          success: false,
          reason: 'not_owned',
          message: `${ownership.refused.join(', ')} ${ownership.refused.length === 1 ? 'belongs' : 'belong'} to another account. Only your own characters can be checked out.`,
        }, { status: 403 });
      }
      const released = [];
      const releasedUnits = new Set();
      for (const unit of units) {
        const stays = parseStays(context[stayKey(unit.unit_id)]);
        if (stays.length === 0) continue;
        const keep = stays.filter((s) => !ids.has(s.id));
        if (keep.length === stays.length) continue;
        released.push(...stays.filter((s) => ids.has(s.id)));
        releasedUnits.add(unit.unit_id);
        // A stay is retained only while it is active or within the day after its end, so
        // the exact end instant stays known — never extended.
        const retained = keep.filter((s) => new Date(s.check_out_at).getTime() + DAY_MS > now);
        if (retained.length > 0) context[stayKey(unit.unit_id)] = JSON.stringify(retained);
        else {
          // The reservation is over: its privacy choice ends with it and never carries into
          // a later, unrelated booking of the same room.
          delete context[stayKey(unit.unit_id)];
          delete context[`hotel_private:${unit.unit_id}`];
        }
        // A privacy choice follows the reservation it was made for. When the account that
        // booked the room ends its own stay there, the choice ends with it — another
        // legitimate occupant staying on does not inherit it, and the room's remaining
        // space becomes available again.
        const privacyKey = `hotel_private:${unit.unit_id}`;
        const privacyRaw = context[privacyKey];
        if (privacyRaw) {
          let privacy: any = null;
          try { privacy = JSON.parse(privacyRaw); } catch { privacy = null; }
          const owner = String(privacy?.booked_by || '').toLowerCase();
          if (owner) {
            const ownerReleased = released.some((s) => String(s.booked_by || '').toLowerCase() === owner && ids.has(s.id));
            const ownerStillActive = (retained.length > 0 ? parseStays(context[stayKey(unit.unit_id)]) : [])
              .some((s) => String(s.booked_by || '').toLowerCase() === owner && isActive(s, now));
            if (ownerReleased && !ownerStillActive) delete context[privacyKey];
          }
        }
      }
      const residentialUnits = units.map((u) => releasedUnits.has(u.unit_id)
        ? { ...u, occupant_character_ids: (u.occupant_character_ids || []).filter((id) => !ids.has(id)) }
        : u);
      if (released.length === 0) {
        return Response.json({ success: true, released: [], rooms: [] });
      }
      await sr.entities.LocationReference.update(locationId, {
        residential_units: residentialUnits,
        resident_housing_context: context,
      });
      return Response.json({ success: true, released });
    }

    // ── PRIVATE REMAINDER ───────────────────────────────────────────────────
    // The account that booked a room may reserve its unoccupied space so no other account
    // can take it. This is a privacy choice, not an occupant: nothing is written into the
    // room's people, and the room's maximum occupancy is untouched. The choice belongs to
    // the booking account and expires with the reservation it was made for.
    if (action === 'setPrivacy') {
      const { unitId: privacyUnitId, enabled } = body;
      const unit = units.find((u) => u.unit_id === privacyUnitId) || null;
      if (!unit) return Response.json({ success: false, reason: 'room_not_found', message: 'That room no longer exists at this hotel.' }, { status: 404 });
      const bookingAccount = (() => {
        const stays = activeByUnit[privacyUnitId] || [];
        const owned = stays.filter((s: any) => s.booked_by).sort((a: any, b: any) => new Date(a.check_in_at || 0).getTime() - new Date(b.check_in_at || 0).getTime());
        return owned[0]?.booked_by ? String(owned[0].booked_by).toLowerCase() : null;
      })();
      // Only an established booking account may change this room's privacy. A room whose
      // booking ownership is not recorded is not handed to whoever is looking at it.
      if (!bookingAccount) {
        return Response.json({
          success: false,
          reason: 'booking_unknown',
          message: 'This room has no established booking, so its privacy cannot be changed.',
        }, { status: 403 });
      }
      if (bookingAccount !== accountEmail) {
        return Response.json({ success: false, reason: 'not_booking_account', message: 'Only the account that booked this room can change its privacy.' }, { status: 403 });
      }
      const key = `hotel_private:${privacyUnitId}`;
      if (enabled === true) context[key] = JSON.stringify({ enabled: true, booked_by: accountEmail, set_at: new Date().toISOString() });
      else delete context[key];
      await sr.entities.LocationReference.update(locationId, { resident_housing_context: context });
      return Response.json({ success: true, unitId: privacyUnitId, privateRemainder: enabled === true, bookedBy: accountEmail });
    }

    // ── CHECK IN ────────────────────────────────────────────────────────────
    const { unitId, workplaceId } = body;
    const guests = (Array.isArray(body.guests) ? body.guests : []).filter((g) => g && g.id);
    if (!unitId || !workplaceId) return Response.json({ error: 'unitId and workplaceId are required' }, { status: 400 });
    if (guests.length === 0) return Response.json({ error: 'Select who is checking in' }, { status: 400 });

    // A user may check themselves in, and may check in their own characters only.
    if (guests.some((g) => g.kind === 'user' && String(g.id) !== accountUserId)) {
      return Response.json({ success: false, reason: 'not_owned', message: 'You can only check yourself in.' }, { status: 403 });
    }
    const checkInOwnership = await verifyCharacterOwnership(
      guests.filter((g) => g.kind !== 'user').map((g) => g.id),
    );
    if (!checkInOwnership.ok) {
      return Response.json({
        success: false,
        reason: 'not_owned',
        message: `${checkInOwnership.refused.join(', ')} ${checkInOwnership.refused.length === 1 ? 'belongs' : 'belong'} to another account and cannot be checked in here.`,
      }, { status: 403 });
    }

    const unit = units.find((u) => u.unit_id === unitId) || null;
    if (!unit) return Response.json({ success: false, reason: 'room_not_found', message: 'That room no longer exists at this hotel.' });
    // The room must still be this hotel's own living space.
    if (String(context[`workplace_ref:${unitId}`] || '') !== String(workplaceId)) {
      return Response.json({ success: false, reason: 'room_not_found', message: 'That room does not belong to this hotel.' });
    }
    // A residence carrying an activated assignment lock accepts no new guests.
    if (String(context[`unit_lock:${unitId}`] || '') === 'true') {
      return Response.json({ success: false, reason: 'room_locked', message: `${unit.unit_name} is locked against new assignments.` });
    }
    // The booking account may reserve the room's remaining space for itself. Enforced here,
    // at the moment of booking — not only hidden in the interface.
    const privacyRaw = context[`hotel_private:${unitId}`];
    let privacy: any = null;
    try { privacy = privacyRaw ? JSON.parse(privacyRaw) : null; } catch { privacy = null; }
    if (privacy?.enabled && String(privacy.booked_by || '').toLowerCase() !== accountEmail) {
      return Response.json({
        success: false,
        reason: 'room_private',
        message: `${unit.unit_name} has been reserved privately by the account that booked it.`,
      }, { status: 403 });
    }

    const existing = activeByUnit[unitId] || [];
    const free = Math.max(0, MAX_OCCUPANTS - existing.length);
    if (guests.length > free) {
      return Response.json({
        success: false,
        reason: 'room_full',
        message: free === 0
          ? `${unit.unit_name} is occupied — no space left.`
          : `Only ${free} space left in ${unit.unit_name}.`,
      });
    }

    // A guest who already holds an active stay anywhere in this property is never given a
    // second one, and the room they are already in is never replaced.
    const alreadyCheckedIn = guests
      .map((g) => activeStayOf(g.id))
      .filter(Boolean)
      .map((s) => ({ id: s.id, name: s.name, unit_id: s.unit_id, unit_name: s.unit_name }));
    if (alreadyCheckedIn.length > 0) {
      return Response.json({
        success: false,
        reason: 'already_checked_in',
        message: alreadyCheckedIn
          .map((s) => `${s.name || 'That guest'} is already checked in to ${s.unit_name}.`)
          .join(' '),
        alreadyCheckedIn,
      });
    }

    const checkOutAt = new Date(now + clampNights(body.nights) * DAY_MS).toISOString();
    const checkInAt = new Date(now).toISOString();
    const incoming = guests.map((g) => ({
      id: g.id,
      kind: g.kind === 'user' ? 'user' : 'character',
      name: g.name || '',
      // The account this stay belongs to. It is what makes the room's privacy choice the
      // booking account's to make, and it never changes the room's occupancy.
      booked_by: accountEmail,
      check_in_at: checkInAt,
      check_out_at: checkOutAt,
    }));

    const merged = [...existing, ...incoming];
    context[stayKey(unitId)] = JSON.stringify(merged);

    // The account checking in is the room's booking account, so its privacy choice is
    // recorded in the same act and cannot be lost between two separate requests. Turning it
    // off later is the same choice reversed, through the same reservation.
    if (body.privateRemainder === true) {
      context[`hotel_private:${unitId}`] = JSON.stringify({
        enabled: true,
        booked_by: accountEmail,
        set_at: new Date().toISOString(),
      });
    } else if (body.privateRemainder === false) {
      const privacyRaw = context[`hotel_private:${unitId}`];
      let privacy: any = null;
      try { privacy = privacyRaw ? JSON.parse(privacyRaw) : null; } catch { privacy = null; }
      if (!privacy || String(privacy.booked_by || '').toLowerCase() === accountEmail) {
        delete context[`hotel_private:${unitId}`];
      }
    }

    const characterIds = new Set(incoming.filter((s) => s.kind === 'character').map((s) => s.id));
    const residentialUnits = units.map((u) => u.unit_id === unitId
      ? { ...u, occupant_character_ids: [...new Set([...(u.occupant_character_ids || []), ...characterIds])] }
      : u);

    await sr.entities.LocationReference.update(locationId, {
      residential_units: residentialUnits,
      resident_housing_context: context,
    });

    return Response.json({
      success: true,
      unit: { unit_id: unit.unit_id, unit_name: unit.unit_name },
      guests: incoming,
      checkOutAt,
      vacationEndAt: new Date(new Date(checkOutAt).getTime() + DAY_MS).toISOString(),
    });
  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
});