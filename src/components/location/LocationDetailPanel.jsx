import { Home, Briefcase, GraduationCap, Dumbbell, ShoppingCart, Heart, User, Users, DollarSign, Clock, ArrowRight, Shirt, Building, MapPin } from "lucide-react";
import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { base44 } from "@/api/base44Client";
import ConfirmCharacterMoveModal from "./ConfirmCharacterMoveModal";
import { hydrateCharacterReference } from "@/lib/characterEditableListResolver";
import WorkerEmploymentControls from "./WorkerEmploymentControls";
import FacilityUnitsSection from "./FacilityUnitsSection";
import { sortUnits } from "@/lib/residentialUnits";
import { getUnitGroups } from "@/lib/unhousedLivingSpace";
import { getLeadershipConfig } from "@/lib/locationLeadership";
import { isWorldLocation } from "@/lib/worlds";
import { worldSpaceCities } from "@/lib/residentialCity";
import useLocationPeopleIdentities from "@/hooks/useLocationPeopleIdentities";
const Church = Heart;

// A placeholder is not an identity. An assigned person's real resolved name must never be
// displaced by "Unknown character" carried on a projection.
const PLACEHOLDER_NAME = /^(unknown character|unknown|unnamed|n\/a)$/i;
const usableName = (name) =>
  (typeof name === "string" && name.trim() && !PLACEHOLDER_NAME.test(name.trim()) ? name : null);

function DetailRow({ label, value, highlight }) {
  if (!value && value !== 0) return null;
  return (
    <div className="flex items-start justify-between gap-2 py-1">
      <span className="text-xs text-muted-foreground flex-shrink-0">{label}</span>
      <span className={`text-xs font-medium text-right ${highlight ? 'text-green-400' : 'text-foreground'}`}>{value}</span>
    </div>
  );
}

function SectionHeader({ icon: Icon, label }) {
  return (
    <div className="flex items-center gap-1.5 mb-2 mt-3 first:mt-0">
      <Icon className="w-3.5 h-3.5 text-primary" />
      <span className="text-xs font-semibold text-foreground uppercase tracking-wider">{label}</span>
    </div>
  );
}

export default function LocationDetailPanel({ location, characters = [], allLocations = [], onResidentsChanged = null, currentUserId = null, currentUserEmail = null, onLocationUpdate = null, sharedOccupancy = null }) {
  const navigate = useNavigate();
  const [confirmMove, setConfirmMove] = useState(null);
  const [isMoving, setIsMoving] = useState(false);
  const [workerUpdateTick, setWorkerUpdateTick] = useState(0);
  const handleWorkerUpdated = () => { setWorkerUpdateTick(t => t + 1); onResidentsChanged?.(); };

  // ── WHO THE PEOPLE ACTUALLY ARE ──────────────────────────────────────────────
  // A shared place employs and houses people who belong to other accounts, and a Character
  // read is owner-scoped, so the caller's own roster cannot name them. The place's existing
  // assignments are the authorization, so the identities come from the established server
  // resolver instead of from whatever this account happens to have loaded. The originating
  // account of an employee or resident never invalidates their existing assignment.
  const assignedPeopleIds = useMemo(() => {
    const ids = new Set();
    const add = (id) => { if (typeof id === "string" && id) ids.add(id); };
    (location?.worker_character_ids || []).forEach(add);
    Object.keys(location?.worker_job_titles || {}).forEach(add);
    Object.keys(location?.worker_shifts || {}).forEach(add);
    (location?.resident_character_ids || []).forEach(add);
    (location?.residential_units || []).forEach(u => (u.occupant_character_ids || []).forEach(add));
    (location?.environments || []).forEach(e => (e.occupant_character_ids || []).forEach(add));
    (location?.workplaces || []).forEach(w => (w.worker_character_ids || []).forEach(add));
    return [...ids];
  }, [location]);
  const assignedPeople = useLocationPeopleIdentities({ locationId: location?.id, ids: assignedPeopleIds });

  // The name of an assigned person, whoever's account they belong to. This is a display name
  // only — it never grants this account authority over that person.
  const personName = (id) =>
    usableName(characters.find(c => c.id === id)?.name)
    || usableName(assignedPeople[id]?.name)
    || "Unknown character";

  if (!location) return null;

  const handleUniformUpdate = (updates) => {
    if (onLocationUpdate) {
      onLocationUpdate({ ...location, ...updates });
    }
  };

  const cat = location.category || 'generic';
  const totalUtilities = location.utility_costs
    ? Object.values(location.utility_costs).reduce((s, v) => s + (v || 0), 0)
    : 0;

  // The shared residence's resident list spans accounts, so its names/avatars come
  // from the server projection. Character reads are owner-scoped and cannot resolve
  // a resident on another account here.
  const sharedResidents = sharedOccupancy?.residents || [];
  const sharedResidentById = new Map(sharedResidents.map(r => [r.id, r]));
  const hasSharedResidents = sharedOccupancy?.found === true;

  // Hydrate resident character IDs to full character objects with names and avatars
  const activeResidents = hasSharedResidents
    ? sharedResidents.map(r => {
        // The shared-residence projection is the authority for who lives here. When it
        // carries no name for a resident, the place's own assignment still identifies them,
        // so the established resolver supplies it rather than showing an anonymous occupant.
        const known = assignedPeople[r.id];
        // A placeholder in the projection never outranks a legitimate resolved identity.
        const name = usableName(r.name) || usableName(known?.name) || null;
        return {
          id: r.id,
          name,
          avatarUrl: r.avatar_url || known?.avatar_url || null,
          initials: name?.[0]?.toUpperCase() || '?',
        };
      })
    : (location.resident_character_ids || [])
      .map(id => hydrateCharacterReference(id, characters, currentUserId, currentUserEmail)
        // A resident whose own record this account cannot read is still its assigned
        // occupant, so the established resolver supplies their name instead of dropping them.
        || (assignedPeople[id]
          ? {
              id,
              name: assignedPeople[id].name,
              avatarUrl: assignedPeople[id].avatar_url || null,
              initials: assignedPeople[id].name?.[0]?.toUpperCase() || '?',
            }
          : null))
      .filter(Boolean);
  
  // Normalize NPC/family residents with avatar resolution
  // Fallback order: matched character entity avatar_url → embedded photo_url/avatar_url → initials
  const npcResidents = (location.resident_family_members || [])
    .filter(r => r.name)
    .map(r => {
      const matchedChar = characters.find(c =>
        c.name?.trim().toLowerCase() === r.name?.trim().toLowerCase()
      );
      const resolvedAvatar = matchedChar?.avatar_url || r.photo_url || r.avatar_url || null;
      console.log(`[DETAIL-FAM] name="${r.name}" | matched=${matchedChar?.id || 'none'} | photo_url=${r.photo_url || 'none'} | resolved=${resolvedAvatar ? resolvedAvatar.substring(0,60) : 'INITIALS'}`);
      return {
        name: r.name,
        relationship_type: r.relationship_type,
        avatarUrl: resolvedAvatar,
        initials: r.name?.[0]?.toUpperCase() || '?',
      };
    });

  const allResidentCount = activeResidents.length + npcResidents.length;
  const householdSize = location.grocery_household_size || allResidentCount || 1;
  const grocerySpend = location.grocery_average_spend || Math.round(householdSize * 150);

  const hasApartments = (location.residential_units || []).length > 0;
  // For Building venue type (apartments exist), rent is allocated per-apartment.
  // The building-wide Per-Resident Rent line is suppressed and replaced by
  // per-apartment allocations in the Apartments section below.
  const rentSplit = !hasApartments && allResidentCount > 1
    ? ((location.rent_or_housing_cost || 0) / allResidentCount).toFixed(0)
    : null;
  const aptRentAmount = location.rent_or_housing_cost || 0;
  const aptCostSplitMethod = location.cost_split_method || 'even';
  const aptResidentCostSplit = location.resident_cost_split || {};

  const totalHousingCost = (location.rent_or_housing_cost || 0) + totalUtilities;

  // Build worker IDs from worker_character_ids OR fall back to keys in worker_job_titles/worker_shifts
  // This ensures workers show even if worker_character_ids wasn't properly saved.
  // worker_shifts keys are also a valid source — assignWorker writes there even when
  // worker_character_ids is empty (legacy path from Ava Dei Park / Aurelian issue).
  const workerIdsFromArray = location.worker_character_ids || [];
  const workerIdsFromTitles = Object.keys(location.worker_job_titles || {});
  const workerIdsFromShifts = Object.keys(location.worker_shifts || {});
  const workerIdsMerged = Array.from(new Set([...workerIdsFromArray, ...workerIdsFromTitles, ...workerIdsFromShifts]));
  // A student roster entry is an enrollment, not a job: students belong under Enrolled Students.
  const workerIds = workerIdsMerged.filter(id => !/^student\b/i.test(String(location.worker_job_titles?.[id] || '').trim()));

  // A Generic parent's authority roles follow what the parent is: a city has a mayor, a
  // building has an owner or property manager. Every other place is unchanged.
  const leadership = getLeadershipConfig(location);

  // Dynamic owner section label based on owner_role field
  const ownerSectionLabel = (() => {
    const role = (location.owner_role || '').toLowerCase();
    if (role === 'landlord' || role === 'owner') return 'Owner / Landlord';
    if (role === 'manager' || role === 'operator') return 'Owner / Manager';
    return 'Owner';
  })();

  const hoursText = (location.operating_hours || []).map(h => {
    const day = h.day_of_week != null ? ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'][h.day_of_week] : 'Daily';
    return `${day}: ${h.open_time}–${h.close_time}${h.note ? ` (${h.note})` : ''}`;
  }).join(' · ');

  // The saved City, read straight from this record — the same value every authorized
  // account sees. A regular place has one; a World has one per space, never one of its own.
  const savedCity = String(location.city || "").trim();
  const isWorld = isWorldLocation(location);
  const worldSpaceCityList = worldSpaceCities(location);

  // Get other home locations for moving residents
  const otherHomes = (allLocations || []).filter(l => (l.category === 'home' || l.category === 'generic') && l.id !== location.id);

  const handleMoveConfirm = async (toLocation) => {
    setIsMoving(true);
    try {
      await base44.functions.invoke('moveCharacterToNewHome', {
        characterId: confirmMove.character.id,
        fromLocationId: confirmMove.fromLocation.id,
        toLocationId: toLocation.id,
      });
      setConfirmMove(null);
      onResidentsChanged?.();
    } catch (err) {
      console.error('Move failed:', err);
      alert('Failed to move character. Please try again.');
    } finally {
      setIsMoving(false);
    }
  };

  return (
    <div className="px-4 pt-1 pb-4 space-y-1 text-xs">

      {/* Where this place actually is. Empty stays empty: no city is ever inferred. */}
      {!isWorld && savedCity && (
        <>
          <SectionHeader icon={MapPin} label="Location" />
          <DetailRow label="City" value={savedCity} />
        </>
      )}
      {isWorld && worldSpaceCityList.length > 0 && (
        <>
          <SectionHeader icon={MapPin} label="Cities" />
          {worldSpaceCityList.map(space => (
            <DetailRow key={space.id || space.name} label={space.name} value={space.city} />
          ))}
        </>
      )}

      {(cat === 'home' || cat === 'generic') && (
        <>
          <SectionHeader icon={Home} label="Housing" />
          <DetailRow label={hasApartments ? "Rent / Apartment" : "Rent"} value={location.rent_or_housing_cost ? `$${location.rent_or_housing_cost}/mo` : null} highlight />
          <DetailRow label="Bedrooms" value={location.bedroom_count} />
          <DetailRow label="Utilities" value={totalUtilities > 0 ? `$${totalUtilities}/mo` : null} />
          <DetailRow label="Total Housing Cost" value={totalHousingCost > 0 ? `$${totalHousingCost}/mo` : null} highlight />
          {rentSplit && <DetailRow label="Per-Resident Rent" value={`$${rentSplit}/mo`} />}

          {(location.owner_character_name || location.owner_npc_name || (location.leadership_assignments || []).length > 0) && (
            <>
              <SectionHeader icon={User} label={leadership ? leadership.heading : "Owner / Landlord"} />
              {(location.owner_character_name || location.owner_npc_name) && (
                <DetailRow
                  label={location.owner_role || 'owner'}
                  value={location.owner_is_npc ? location.owner_npc_name : location.owner_character_name}
                />
              )}
              {/* Every leadership role keeps its own label — a mayor is never shown as the
                  landlord of the places inside the city. */}
              {(location.leadership_assignments || []).map(a => (
                <DetailRow key={a.assignment_id} label={a.role} value={a.is_npc ? a.npc_name : a.character_name} />
              ))}
            </>
          )}

          {(activeResidents.length > 0 || npcResidents.length > 0) && (
            <>
              <SectionHeader icon={Users} label="Residents" />
              {activeResidents.map(resident => {
                if (!resident) return null;
                const char = characters.find(c => c.id === resident.id);
                const isResident = char?.current_home_location_id === location.id;
                return (
                  <div key={resident.id} className="flex items-center gap-2 py-0.5 group">
                    <div className="w-1.5 h-1.5 rounded-full bg-primary flex-shrink-0" />
                    <div className="flex items-center gap-2 flex-1">
                      {resident.avatarUrl ? (
                        <img src={resident.avatarUrl} alt={resident.name} className="w-4 h-4 rounded-full object-cover flex-shrink-0" />
                      ) : (
                        <div className="w-4 h-4 rounded-full bg-primary/20 flex items-center justify-center flex-shrink-0 text-[8px] font-bold text-primary">
                          {resident.initials}
                        </div>
                      )}
                      <span className="text-xs text-foreground">{resident.name}</span>
                    </div>
                    <span className="text-[10px] text-muted-foreground ml-auto">active character</span>
                    {isResident && char && otherHomes.length > 0 && (
                      <button
                        onClick={() => setConfirmMove({ character: char, fromLocation: location, toLocation: otherHomes[0] })}
                        title="Move to different home"
                        className="opacity-0 group-hover:opacity-100 p-0.5 hover:bg-primary/20 rounded transition-all"
                      >
                        <ArrowRight className="w-3 h-3 text-primary" />
                      </button>
                    )}
                  </div>
                );
              })}
              {npcResidents.map(npc => (
                <div key={npc.name} className="flex items-center gap-2 py-0.5">
                  {npc.avatarUrl ? (
                    <img src={npc.avatarUrl} alt={npc.name} className="w-4 h-4 rounded-full object-cover flex-shrink-0" />
                  ) : (
                    <div className="w-4 h-4 rounded-full bg-muted-foreground/20 flex items-center justify-center flex-shrink-0 text-[8px] font-bold text-muted-foreground">
                      {npc.initials}
                    </div>
                  )}
                  <span className="text-xs text-muted-foreground">{npc.name}</span>
                  <span className="text-[10px] text-muted-foreground/60 ml-auto capitalize">{npc.relationship_type || 'family'}</span>
                </div>
              ))}
              <DetailRow label="Household Size" value={householdSize} />
              <DetailRow label="Est. Grocery Need" value={`$${grocerySpend}/mo`} />
            </>
          )}

          {/* Read-only Apartments display (Building venue type) */}
          {(location.residential_units || []).length > 0 && (
            <>
              {/* Every space is listed under the kind of living arrangement it actually is.
                  One city can hold apartments, houses and unhoused living spaces at once, and
                  none of them is ever presented as another kind. */}
              {getUnitGroups(location, location.residential_units || []).map(group => {
                const unhousedGroup = group.key === 'unhoused_living_space';
                return (
                <div key={group.key}>
                <SectionHeader icon={Building} label={unhousedGroup ? 'Unhoused Living Spaces' : location.category === 'generic' ? 'Apartments & Homes' : location.category === 'hotel' ? 'Rooms / Units' : 'Apartments'} />
              <div className="space-y-1.5">
                {sortUnits(group.units).map(unit => {
                  const occupants = (unit.occupant_character_ids || []).map(id => {
                    // Residents on another account resolve from the shared projection.
                    const shared = sharedResidentById.get(id);
                    if (shared) return { id: shared.id, name: shared.name, avatar_url: shared.avatar_url };
                    const char = characters.find(c => c.id === id);
                    if (char) return { id: char.id, name: char.name, avatar_url: char.avatar_url };
                    // An occupant of another account is still this unit's assigned resident.
                    const person = assignedPeople[id];
                    return person ? { id, name: person.name, avatar_url: person.avatar_url } : null;
                  }).filter(Boolean);
                  const occupantCount = occupants.length;
                  return (
                    <div key={unit.unit_id} className="bg-secondary/30 rounded-lg p-2">
                      <div className="flex items-center gap-1.5 mb-1">
                        <span className="text-xs font-medium text-foreground">{unit.unit_name}</span>
                        <span className="text-[10px] text-muted-foreground ml-auto">{occupantCount} {occupantCount === 1 ? 'resident' : 'residents'}</span>
                        {/* Enter THIS apartment on the Scenes page — the unit is the space,
                            the zone inside it stays shared with the rest of the building. */}
                        {cat === 'home' && (
                          <button
                            onClick={() => navigate(`/scene?locationId=${location.id}&unitId=${unit.unit_id}`)}
                            className="text-[10px] text-primary font-medium flex items-center gap-0.5 hover:underline flex-shrink-0"
                          >
                            Visit <ArrowRight className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                      {!unhousedGroup && aptRentAmount > 0 && (
                        <div className="text-[10px] text-muted-foreground mb-1">
                          Rent: ${aptRentAmount}/mo{occupantCount > 1 ? ` · ${aptCostSplitMethod} split` : ''}
                        </div>
                      )}
                      {occupantCount > 0 ? (
                        <div className="space-y-0.5">
                          {occupants.map(o => {
                            const share = aptCostSplitMethod === 'custom' && aptResidentCostSplit[o.id] != null
                              ? Math.round((aptResidentCostSplit[o.id]) * 100) / 100
                              : occupantCount > 0
                                ? Math.round((aptRentAmount / occupantCount) * 100) / 100
                                : aptRentAmount;
                            return (
                              <div key={o.id} className="flex items-center gap-1.5">
                                {o.avatar_url
                                  ? <img src={o.avatar_url} alt={o.name} className="w-4 h-4 rounded-full object-cover flex-shrink-0" />
                                  : <div className="w-4 h-4 rounded-full bg-primary/20 flex items-center justify-center flex-shrink-0 text-[8px] font-bold text-primary">{o.name?.[0]?.toUpperCase()}</div>}
                                <span className="text-xs text-foreground flex-1 truncate">{o.name}</span>
                                {!unhousedGroup && aptRentAmount > 0 && <span className="text-[10px] text-green-400 font-medium flex-shrink-0">${share}/mo</span>}
                              </div>
                            );
                          })}
                        </div>
                      ) : (
                        <p className="text-[10px] text-muted-foreground italic">No residents assigned</p>
                      )}
                    </div>
                  );
                })}
              </div>
                </div>
                );
              })}
              {/* Show unassigned residents if any */}
              {(() => {
                const assignedIds = new Set();
                (location.residential_units || []).forEach(u => (u.occupant_character_ids || []).forEach(id => assignedIds.add(id)));
                const unassigned = activeResidents.filter(r => !assignedIds.has(r.id));
                if (unassigned.length === 0) return null;
                return (
                  <div className="mt-1.5">
                    <p className="text-[10px] text-muted-foreground uppercase tracking-wider mb-1">Unassigned</p>
                    <div className="flex flex-wrap gap-1.5">
                      {unassigned.map(r => (
                        <div key={r.id} className="flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-secondary/40 border border-border">
                          {r.avatarUrl && <img src={r.avatarUrl} alt={r.name} className="w-3.5 h-3.5 rounded-full object-cover" />}
                          <span className="text-[10px] text-muted-foreground">{r.name}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })()}
            </>
          )}
        </>
      )}

      {(cat === 'workplace' || cat === 'business' || cat === 'food_drink' || cat === 'social' || cat === 'medical' || cat === 'government') && (
        <>
          {(location.owner_character_name || location.owner_npc_name) && (
            <>
              <SectionHeader icon={User} label={ownerSectionLabel} />
              <DetailRow
                label={location.owner_role || 'owner'}
                value={location.owner_is_npc ? location.owner_npc_name : location.owner_character_name}
              />
            </>
          )}

          {workerIds.length > 0 && (
            <>
              <SectionHeader icon={Briefcase} label="Workers" />
              <div className="space-y-1.5">
                {workerIds.map(id => {
                    const isUser = id === currentUserId;
                    const char = isUser ? null : characters.find(c => c.id === id);
                    // Whoever is actually employed here — including an employee of another
                    // account. A display name only: the employment controls further down stay
                    // limited to this account's own characters.
                    const displayName = isUser ? (currentUserEmail || 'You') : personName(id);
                    const jobTitle = location.worker_job_titles?.[id];
                    // A multi-purpose property employs people through the businesses inside it,
                    // so each worker names the workspace they actually work in.
                    const workplace = (location.workplaces || []).find(w => (w.worker_character_ids || []).includes(id));
                    const businessName = workplace?.name && workplace.name !== location.name ? workplace.name : null;
                    const payRate = location.worker_pay_rates?.[id];
                    const payType = location.worker_pay_type?.[id] || 'hourly';
                    const shift = location.worker_shifts?.[id];

                    // Resolve applicable uniform for this worker
                    const resolvedUniform = (() => {
                      const uniforms = location.uniforms || {};
                      const manualAssignment = location.worker_manual_uniforms?.[id];
                      if (manualAssignment && uniforms[manualAssignment]) return uniforms[manualAssignment];

                      if (jobTitle) {
                        const normalizedTitle = jobTitle.toLowerCase().trim();
                        for (const [uid, u] of Object.entries(uniforms)) {
                          if (u?.applicability === 'job_title' && (u.job_title || '').toLowerCase().trim() === normalizedTitle) {
                            return u;
                          }
                        }
                        for (const [uid, u] of Object.entries(uniforms)) {
                          if (u?.applicability === 'generic_staff') return u;
                        }
                      }
                      for (const [uid, u] of Object.entries(uniforms)) {
                        if (u?.applicability === 'location_wide') return u;
                      }
                      return null;
                    })();

                    return (
                      <div key={id} className="bg-secondary/40 rounded-lg p-2 space-y-1">
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex-1 min-w-0">
                            <span className="text-xs text-foreground font-medium">{jobTitle ? `${displayName} — ${jobTitle}` : displayName}</span>
                            {businessName && (
                              <div className="text-[10px] text-primary/80">💼 {businessName}</div>
                            )}
                            {payRate > 0 && (
                              <div className="text-xs text-green-400 font-semibold">
                                ${payRate}{payType === 'hourly' ? '/hr' : '/yr'}
                              </div>
                            )}
                          </div>
                          {resolvedUniform?.image_url && (
                            <img src={resolvedUniform.image_url} alt={resolvedUniform.name} className="w-6 h-6 rounded object-cover flex-shrink-0" title={resolvedUniform.name} />
                          )}
                        </div>
                        {shift?.start && shift?.end && (
                          <div className="flex items-center gap-1 text-[10px] text-muted-foreground">
                            <Clock className="w-2.5 h-2.5" />
                            {shift.days?.length > 0 && `${shift.days.map(d => ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'][d]).join('/')} · `}
                            {(() => { const fmt = (t) => { if (!t) return null; const [h,m]=t.split(':').map(Number); return `${h%12||12}:${String(m).padStart(2,'0')}${h>=12?'pm':'am'}`; }; return `${fmt(shift.start)}–${fmt(shift.end)}`; })()}
                          </div>
                        )}
                        {resolvedUniform && (
                          <div className="text-[10px] text-muted-foreground/60 border-t border-border/40 pt-1 mt-1">
                            Uniform: <span className="text-muted-foreground">{resolvedUniform.name}</span>
                          </div>
                        )}
                        {char && !isUser && (
                          <WorkerEmploymentControls
                            characterId={id}
                            characterName={char.name}
                            locationId={location.id}
                            locationName={location.name}
                            onUpdated={handleWorkerUpdated}
                          />
                        )}
                      </div>
                    );
                  })}
                </div>
                </>
                )}

          {totalUtilities > 0 && (
            <>
              <SectionHeader icon={DollarSign} label="Operating Costs" />
              <DetailRow label="Utilities / Month" value={`$${totalUtilities}/mo`} />
              {location.operating_cost > 0 && <DetailRow label="Operating Cost" value={`$${location.operating_cost}/mo`} />}
            </>
          )}
        </>
      )}

      {(cat === 'school' || cat === 'education') && (
        <>
          <SectionHeader icon={GraduationCap} label="School / Education" />

          {/* Read-only enrolled students */}
          {(location.enrolled_students || []).filter(s => s.status === 'active').length > 0 ? (
            <>
              <div className="text-[10px] text-muted-foreground uppercase tracking-wider mb-1">Enrolled Students</div>
              {(location.enrolled_students || []).filter(s => s.status === 'active').map((s, idx) => {
                const campusResident = (location.residents || []).some(r => r.character_id === s.character_id);
                const fmtDate = (iso) => iso ? new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : null;
                const startLabel = fmtDate(s.start_date);
                const endLabel = fmtDate(s.end_date);
                const courseName = s.course_name && s.course_name !== location.name ? s.course_name : null;
                return (
                  <div key={idx} className="py-1 space-y-0.5">
                    <div className="flex items-center gap-2">
                      <div className="w-1.5 h-1.5 rounded-full bg-amber-400 flex-shrink-0" />
                      <span className="text-xs text-foreground font-medium">{s.character_name}</span>
                      {campusResident && <span className="text-[10px] text-blue-400 ml-1">🏠</span>}
                      {s.scholarship_enabled && <span className="text-[10px] text-yellow-400 ml-auto">Scholarship</span>}
                    </div>
                    {courseName && (
                      <p className="text-[10px] text-primary/70 ml-3.5">📚 {courseName}</p>
                    )}
                    {(startLabel || endLabel) && (
                      <div className="flex gap-3 ml-3.5">
                        {startLabel && <span className="text-[10px] text-muted-foreground">Start: {startLabel}</span>}
                        {endLabel && <span className="text-[10px] text-muted-foreground">Graduates: {endLabel}</span>}
                      </div>
                    )}
                  </div>
                );
              })}
            </>
          ) : (
            <p className="text-xs text-muted-foreground italic">No enrolled students. Use the ✏️ edit button to enroll students.</p>
          )}

          {workerIds.length > 0 && (
            <>
              <div className="text-[10px] text-muted-foreground uppercase tracking-wider mt-2 mb-1">Staff / Faculty</div>
              {workerIds.map(id => {
                return (
                  <div key={id} className="flex items-center gap-2 py-0.5">
                    <div className="w-1.5 h-1.5 rounded-full bg-blue-400 flex-shrink-0" />
                    <span className="text-xs text-foreground">{personName(id)}</span>
                    {location.worker_job_titles?.[id] && (
                     <span className="text-[10px] text-muted-foreground ml-auto">{location.worker_job_titles[id]}</span>
                    )}
                    </div>
                    );
                    })}
                    </>
                    )}

                    {location.tuition_cost > 0 && (
            <DetailRow label="Tuition" value={`$${location.tuition_cost} / ${location.tuition_frequency || 'annual'}`} highlight />
          )}
        </>
      )}

      {cat === 'gym' && (
        <>
          <SectionHeader icon={Dumbbell} label="Gym" />
          <DetailRow label="Monthly Fee" value={location.gym_membership_fee ? `$${location.gym_membership_fee}/mo` : null} highlight />

          {(location.owner_character_name || location.owner_npc_name) && (
            <DetailRow
              label={location.owner_role || 'owner'}
              value={location.owner_is_npc ? location.owner_npc_name : location.owner_character_name}
            />
          )}

          {(location.gym_members || []).length > 0 && (
            <>
              <div className="text-[10px] text-muted-foreground uppercase tracking-wider mt-2 mb-1">Members</div>
              {(location.gym_members || []).map(id => {
                const char = characters.find(c => c.id === id);
                return char ? (
                  <div key={id} className="flex items-center gap-2 py-0.5">
                    <div className="w-1.5 h-1.5 rounded-full bg-emerald-400 flex-shrink-0" />
                    <span className="text-xs text-foreground">{char.name}</span>
                  </div>
                ) : null;
              })}
            </>
          )}
        </>
      )}

      {cat === 'grocery' && (
        <>
          <SectionHeader icon={ShoppingCart} label="Grocery" />
          <DetailRow label="Avg Monthly Spend" value={location.grocery_average_spend ? `$${location.grocery_average_spend}/mo` : '$150–$400/mo (household avg)'} />
          <DetailRow label="Household Size Served" value={location.grocery_household_size || 'auto-detect'} />
          <div className="mt-2 p-2 rounded-lg bg-primary/5 border border-primary/10">
            <p className="text-[10px] text-muted-foreground">
              Grocery spending is calculated from household size using U.S. average baselines (~$150/person/mo).
              Resident characters at linked home locations drive this estimate.
            </p>
          </div>
        </>
      )}

      {cat === 'religion' && (
        <>
          <SectionHeader icon={Church} label="Place of Worship" />

          {(location.owner_character_name || location.owner_npc_name) && (
            <DetailRow
              label={location.owner_role || 'leader'}
              value={location.owner_is_npc ? location.owner_npc_name : location.owner_character_name}
            />
          )}

          {/* Read-only congregation members */}
          {(location.religious_members || []).length > 0 ? (
            <>
              <div className="text-[10px] text-muted-foreground uppercase tracking-wider mt-2 mb-1">Congregation Members</div>
              {(location.religious_members || []).map(m => {
                const char = characters.find(c => c.id === m.character_id);
                return (
                  <div key={m.character_id} className="flex items-center gap-2 py-0.5">
                    <div className="w-1.5 h-1.5 rounded-full bg-violet-400 flex-shrink-0" />
                    <span className="text-xs text-foreground">{m.character_name}</span>
                    {char?.religion && <span className="text-[10px] text-muted-foreground ml-auto">{char.religion}</span>}
                  </div>
                );
              })}
            </>
          ) : (
            <p className="text-xs text-muted-foreground italic">No members assigned. Use the ✏️ edit button to add congregation members.</p>
          )}

          {workerIds.length > 0 && (
            <>
              <div className="text-[10px] text-muted-foreground uppercase tracking-wider mt-2 mb-1">Clergy / Staff / Volunteers</div>
              {workerIds.map(id => {
                return (
                  <div key={id} className="flex items-center gap-2 py-0.5">
                    <div className="w-1.5 h-1.5 rounded-full bg-blue-400 flex-shrink-0" />
                    <span className="text-xs text-foreground">{personName(id)}</span>
                    {location.worker_job_titles?.[id] && (
                     <span className="text-[10px] text-muted-foreground ml-auto">{location.worker_job_titles[id]}</span>
                    )}
                    </div>
                    );
                    })}
                    </>
                    )}
                    </>
                    )}

                    {cat === 'community' && (
        <>
          <SectionHeader icon={Users} label="Community Location" />
          {location.community_type && <DetailRow label="Type" value={location.community_type.replace(/_/g, ' ')} />}
          {(location.owner_character_name || location.owner_npc_name) && (
            <DetailRow label={location.owner_role || 'operator'} value={location.owner_is_npc ? location.owner_npc_name : location.owner_character_name} />
          )}
        </>
      )}

      {/* ── PATIENT ROOMS / CELLS ──
          A hospital, clinic, prison or jail keeps its internal spaces in the same
          residential_units assignments Places maintains. Each room or cell can be
          entered directly; the zone dropdown inside it stays untouched. */}
      {(cat === 'medical' || cat === 'jail_prison' || cat === 'school') && (
        <FacilityUnitsSection location={location} characters={characters} currentUserEmail={currentUserEmail} onChanged={onResidentsChanged} />
      )}

      {cat === 'jail_prison' && (location.inmates?.length > 0 || (location.worker_character_ids || []).length > 0) && (
        <>
          <SectionHeader icon={Shirt} label="Facility" />
          {(location.inmates || []).filter(i => i.confinement_status !== 'released').length > 0 && (
            <DetailRow label="Active inmates" value={(location.inmates || []).filter(i => i.confinement_status !== 'released').length} />
          )}
          {(location.worker_character_ids || []).length > 0 && (
            <DetailRow label="Staff assigned" value={(location.worker_character_ids || []).length} />
          )}
        </>
      )}

      {hoursText && (
        <>
          <SectionHeader icon={Clock} label="Active Hours" />
          <p className="text-xs text-muted-foreground leading-relaxed">{hoursText}</p>
        </>
      )}

      {/* Read-only Uniforms Section */}
      {Object.values(location.uniforms || {}).filter(u => u?.name).length > 0 && (
        <>
          <SectionHeader icon={Shirt} label="Uniforms & Attire" />
          <div className="space-y-1.5">
            {Object.values(location.uniforms || {})
              .filter(u => u?.name)
              .map((uniform, i) => (
              <div key={uniform.id || i} className="flex items-start gap-2 bg-secondary/30 rounded-lg p-2">
                {uniform.image_url && (
                  <img src={uniform.image_url} alt={uniform.name} className="w-8 h-8 rounded object-cover flex-shrink-0" />
                )}
                <div className="flex-1 min-w-0">
                  <p className="text-xs font-medium text-foreground">{uniform.name}</p>
                  <p className="text-[10px] text-muted-foreground capitalize">
                    {uniform.applicability === 'job_title' ? `Job: ${uniform.job_title}` :
                     uniform.applicability === 'role_status' ? `Role: ${uniform.role_status}` :
                     uniform.applicability === 'zone' ? `Zone: ${uniform.zone}` :
                     uniform.applicability === 'generic_staff' ? 'Generic staff' :
                     uniform.applicability === 'location_wide' ? 'All staff' :
                     uniform.applicability?.replace(/_/g, ' ')}
                  </p>
                  {uniform.description && (
                    <p className="text-[10px] text-muted-foreground/70 mt-0.5 truncate">{uniform.description}</p>
                  )}
                </div>
              </div>
            ))}
          </div>
        </>
      )}

      {confirmMove && (
        <ConfirmCharacterMoveModal
          isOpen={!!confirmMove}
          onClose={() => setConfirmMove(null)}
          character={confirmMove.character}
          fromLocation={confirmMove.fromLocation}
          toLocation={confirmMove.toLocation}
          onConfirm={() => handleMoveConfirm(confirmMove.toLocation)}
          isLoading={isMoving}
        />
      )}

    </div>
  );
}