import { createClientFromRequest } from 'npm:@base44/sdk@0.8.23';

/**
 * recordRealtorTourKnowledge — what the realtor learned while showing a property.
 *
 * The tour describes the property room by room. Those descriptions become the realtor's
 * own memory of the place, stored through the app's existing memory system
 * (CharacterMemory), which every character conversation already reads. Nothing new is
 * invented: only the descriptions actually given during the tour are kept.
 *
 * Ownership: only the realtor's own account may record knowledge for that realtor.
 */
Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();
    if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });

    const body = await req.json().catch(() => ({}));
    const realtorId = body.realtor_character_id;
    const propertyName = String(body.property_name || '').trim();
    const unitName = String(body.unit_name || '').trim();
    const zoneNotes = Array.isArray(body.zone_notes) ? body.zone_notes : [];
    if (!realtorId || !propertyName) {
      return Response.json({ error: 'realtor_character_id and property_name are required' }, { status: 400 });
    }

    const realtor = await base44.asServiceRole.entities.Character
      .filter({ id: realtorId }, null, 1)
      .then((r) => r?.[0])
      .catch(() => null);
    if (!realtor) return Response.json({ error: 'Realtor not found' }, { status: 404 });
    if (String(realtor.owner_email || '').toLowerCase() !== String(user.email || '').toLowerCase()) {
      return Response.json({ error: 'Forbidden' }, { status: 403 });
    }

    const place = unitName ? `${propertyName}, ${unitName}` : propertyName;
    const lines = zoneNotes
      .filter((n) => n?.zone_name && n?.note)
      .map((n) => `${n.zone_name}: ${String(n.note).trim()}`);

    if (lines.length === 0) return Response.json({ success: true, recorded: false });

    const memoryText = `I showed ${place} to a prospective resident and walked them through it room by room. What I know about this property: ${lines.join(' ')}`;

    await base44.asServiceRole.entities.CharacterMemory.create({
      character_id: realtorId,
      memory_type: 'location',
      memory_text: memoryText,
      memory_summary: `Showed ${place} — knows its rooms and features.`,
      related_location_id: body.location_id || null,
      importance_score: 6,
      confidence_score: 0.9,
    });

    console.log(`[recordRealtorTourKnowledge] realtor=${realtor.name} place=${place} zones=${lines.length}`);

    return Response.json({ success: true, recorded: true, zones: lines.length });
  } catch (error) {
    console.error('[recordRealtorTourKnowledge]', error.message);
    return Response.json({ error: error.message }, { status: 500 });
  }
});