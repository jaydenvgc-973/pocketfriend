/**
 * The people a space offers in Who's Here.
 *
 * Pure: it reads the records it is handed and returns the deduplicated candidate list —
 * presence, household, staff, and the venue's own people. Nothing is selected here;
 * selection stays in the Scene page.
 */
import { resolveRoleIdentity } from "@/lib/roleIdentityResolution";

export function buildPossibleNpcs({
  location,
  locationId,
  characterIds,
  characters,
  homeResidents,
  vgcDistributedNpcs,
  workerCharacters,
  unifiedPresenceEntities,
  hereNowFromPresence,
  npcsTravelingHere,
  extraNpcs,
  locationUnits,
  isResidentialSpace,
  isRestrictedEnv,
  isAssignedCaregiverHere,
  getUnitForCharacter,
  getUnitLabel,
  getTemporarySceneStaff,
  isNPCOnShift,
  getVenueNpcDefaults,
  isJailOrPrison,
  isIncarceratedCharacter,
  getPresenceAtLocation,
}) {
  const npcs = [];
  // The people whose home this is are residents of it — the location's own housing decides
  // that, never its category, and never second-guessed.
  if (isResidentialSpace) {
    // Only a household makes someone a resident. In a hotel room or a rented suite the
    // property's own distributed people are people staying at the property, not occupants
    // of this living space.
    const propertyIsHome = location?.category === 'home';
    vgcDistributedNpcs.forEach((n) => { if (!npcs.find((x) => x.id === n.id)) npcs.push({ id: n.id, name: n.name, role: propertyIsHome ? (n.character_type === 'family_npc' ? 'Family' : 'Resident') : 'Present', isNpc: true, npcType: propertyIsHome ? 'resident' : 'present', avatar_url: n.avatar_url || null, personality_summary: n.personality_summary, emotional_state: n.emotional_state }); });
    homeResidents.forEach((c) => { if (!npcs.find((x) => x.id === c.id) && !characterIds.includes(c.id)) npcs.push({ id: c.id, name: c.name, role: isAssignedCaregiverHere(c) ? 'Caregiver' : 'Resident', isNpc: false, npcType: 'resident', avatar_url: c.avatar_url || null, personality_summary: c.personality_summary, emotional_state: c.emotional_state, unit_name: locationUnits.length > 0 ? getUnitLabel(getUnitForCharacter(location, c.id)?.unit_name, location) || null : null }); });
    // A legacy family entry whose role is already held by an established character — this household's own resident, or someone a resident's relationship record links to a real character — is represented by that character. Minting an NPC for it put a second, generic-faced individual beside them, able to be spoken to and written into the scene. Only a role with nobody behind it is offered as an NPC.
    (location.resident_family_members || []).forEach((fm) => { if (!fm.name) return; const alreadyAdded = npcs.find((x) => x.name?.trim().toLowerCase() === fm.name.trim().toLowerCase()); if (alreadyAdded) return; if (resolveRoleIdentity({ role: fm, characters, residents: homeResidents })) return; const sourceChar = fm.source_character_id ? characters.find((c) => c.id === fm.source_character_id) : homeResidents.find((c) => c.family_members?.some((m) => m.name?.trim().toLowerCase() === fm.name.trim().toLowerCase())); const familyMemberRecord = sourceChar?.family_members?.find((m) => m.name?.trim().toLowerCase() === fm.name.trim().toLowerCase()); npcs.push({ id: `npc_${fm.name.replace(/\s+/g, "_")}`, name: fm.name, role: fm.relationship_type || "Family", isNpc: true, npcType: "resident", avatar_url: familyMemberRecord?.photo_url || null }); });
  }
  // A property's owner is a person — and that person is very often already an established
  // character: the ownership record itself names them (owner_character_id) and the account's
  // own staff list holds them as the worker of that place. Rendering the ownership as an NPC
  // as well put a second individual on the floor wearing the owner's name: the real person
  // stood in Working Here while an identical-named stranger with a generic face stood beside
  // them under Employees, able to be spoken to, spoken as, and written into a narrative next
  // to themselves. When the owner is an established person, that person represents the
  // ownership and their own presence decides whether they are here. Only an ownership with
  // nobody behind it is offered as an NPC.
  const ownerNameKey = String(location?.owner_npc_name || "").trim().toLowerCase();
  const ownerIsEstablishedCharacter = !!location?.owner_character_id
    && characters.some((c) => c.id === location.owner_character_id);
  const ownerNameHeldByStaff = !!ownerNameKey
    && (location?.worker_character_ids || []).some((id) => {
      const worker = characters.find((c) => c.id === id);
      return !!worker && String(worker.name || "").trim().toLowerCase() === ownerNameKey;
    });
  if (!isResidentialSpace && location?.owner_is_npc && location?.owner_npc_name
    && !ownerIsEstablishedCharacter && !ownerNameHeldByStaff) {
    npcs.push({ id: `npc_owner_${location?.id}`, name: location.owner_npc_name, role: location.owner_role || "Owner", isNpc: true, npcType: "staff", avatar_url: null });
  }
  // A property's staff belong to its workspaces and public areas. Their employment is not
  // a reason to be inside someone's room, suite or apartment, so in a living space they are
  // never offered by association — only presence there offers a person. Staff who actually
  // live here arrive through the residence's own residents, above.
  if (!isResidentialSpace) workerCharacters.forEach((w) => { if (npcs.find((x) => x.id === w.id)) return; if (characterIds.includes(w.id)) return; const jobTitle = location.worker_job_titles?.[w.id] || w.work_details?.job_title || "Employee"; npcs.push({ id: w.id, name: w.name, role: jobTitle, isNpc: false, npcType: "staff", avatar_url: w.avatar_url || null, personality_summary: w.personality_summary, archetype: w.archetype, emotional_state: w.emotional_state, resolved_presence_status: w.resolved_presence_status }); });
  const locationWorkerIds = location?.worker_character_ids || [];
  const canonicalLocByIdWorkerLoop = {};
  unifiedPresenceEntities.forEach((e) => { if (e.id) canonicalLocByIdWorkerLoop[e.id] = e.resolved_current_location_id; });
  if (!isResidentialSpace) locationWorkerIds.forEach((wid) => { if (workerCharacters.find((w) => w.id === wid)) return; if (characterIds.includes(wid)) return; const workerChar = characters.find((c) => c.id === wid); if (!workerChar) return; const canonicalLocId = canonicalLocByIdWorkerLoop[wid] || workerChar.resolved_current_location_id; if (canonicalLocId !== locationId) return; const jobTitle = location.worker_job_titles?.[wid] || workerChar.work_details?.job_title || "Employee"; npcs.push({ id: workerChar.id, name: workerChar.name, role: jobTitle, isNpc: false, npcType: "staff", avatar_url: workerChar.avatar_url, personality_summary: workerChar.personality_summary, archetype: workerChar.archetype, emotional_state: workerChar.emotional_state }); });
  if (isResidentialSpace) { hereNowFromPresence.forEach((n) => { if (!npcs.find((x) => x.id === n.id)) npcs.push(n); }); return npcs.filter((n, i, arr) => arr.findIndex((x) => x.id === n.id) === i); }
  if (!isRestrictedEnv) { const onShiftIdsLocal = workerCharacters.map((w) => w.id); const tempSceneStaff = getTemporarySceneStaff(location, onShiftIdsLocal); tempSceneStaff.forEach((tmpNpc) => { if (!npcs.find((x) => x.id === tmpNpc.id)) npcs.push(tmpNpc); }); }
  // A role-based staff slot (a job title keyed by a name rather than a character id) is a
  // role, not a second person. When this establishment's OWN established staff already holds
  // that name, they represent it — the slot never becomes an additional employee wearing an
  // existing employee's name. A slot with nobody behind it keeps its NPC, exactly as before.
  if (!isRestrictedEnv) {
    const establishedStaffNames = new Set(
      [...workerCharacters, ...(location?.worker_character_ids || []).map((id) => characters.find((c) => c.id === id))]
        .filter(Boolean).map((w) => String(w.name || "").trim().toLowerCase())
    );
    Object.keys(location?.worker_job_titles || {}).filter((k) => k.startsWith("npc_")).forEach((key) => {
      if (!isNPCOnShift(location, key)) return;
      const npcName = key.replace(/^npc_/, "").replace(/_/g, " ");
      if (establishedStaffNames.has(npcName.trim().toLowerCase())) return;
      const jobTitle = location.worker_job_titles[key];
      if (!npcs.find((x) => x.id === key)) npcs.push({ id: key, name: npcName, role: jobTitle || "Staff", isNpc: true, npcType: "staff", avatar_url: null });
    });
  }
  if (!isRestrictedEnv) {
    // A confined character always has the facility's own population to interact with.
    // Only when another established inmate is already here do they have each other.
    const establishedInmatesHere = getPresenceAtLocation(location, unifiedPresenceEntities)
      .filter((e) => isIncarceratedCharacter(characters.find((c) => c.id === e.id) || e, location))
      .length;
    // A confinement facility is a prison/jail whatever its category says: it keeps the
    // facility's own people (officers, court officer, inmate) instead of a venue's.
    const venueDefaults = getVenueNpcDefaults(location, isJailOrPrison(location));
    venueDefaults.forEach((n) => {
      if (n.npcType === 'inmate' && establishedInmatesHere >= 2) return;
      if (!npcs.find((x) => x.id === n.id)) npcs.push({ ...n, isNpc: true, avatar_url: null });
    });
  }
  if (!isRestrictedEnv) { npcsTravelingHere.forEach((n) => { if (!npcs.find((x) => x.id === n.id)) npcs.push(n); }); }
  if (!isRestrictedEnv) { vgcDistributedNpcs.forEach((n) => { if (!npcs.find((x) => x.id === n.id)) npcs.push({ id: n.id, name: n.name, role: n.presence_reason === 'vgc_distribution' || n.presence_reason === 'vgc_rotation' ? 'Visiting' : n.character_type === 'family_npc' ? 'Family' : 'NPC', isNpc: true, npcType: 'customer', avatar_url: n.avatar_url || null, personality_summary: n.personality_summary, emotional_state: n.emotional_state }); }); }
  // Someone present keeps the space they belong to in this property when Places already
  // records one — an apartment, a house, a tent, a business. The label is read from that
  // assignment; it never moves anyone and is never guessed from the parent's own name.
  hereNowFromPresence.forEach((n) => {
    if (npcs.find((x) => x.id === n.id)) return;
    const unit = getUnitForCharacter(location, n.id);
    const workplace = (location?.workplaces || []).find((w) => (w.worker_character_ids || []).includes(n.id));
    const spaceLabel = unit ? getUnitLabel(unit.unit_name, location) : workplace?.name || null;
    npcs.push(spaceLabel ? { ...n, unit_name: spaceLabel } : n);
  });
  extraNpcs.forEach((n) => { if (!npcs.find((x) => x.id === n.id)) npcs.push({ ...n, npcType: n.npcType || 'present' }); });
  return npcs.filter((n, i, arr) => arr.findIndex((x) => x.id === n.id) === i);
}