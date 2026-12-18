import React from "react";
import { Search, X, ChevronDown, ChevronRight } from "lucide-react";
import CharacterAvatar from "@/components/chat/CharacterAvatar";
import ResidentSleepingZoneSelect from "@/components/location/ResidentSleepingZoneSelect";
import { describeCharacterResidence } from "@/lib/residenceDisplay";
import { resolveAvatar } from "@/lib/avatarRegistry";

/**
 * LocationResidentsSection — "Who lives/stays here?" for one location.
 *
 * Extracted from the location form so that form stays readable. It is display and
 * selection only: every change goes through the same `update` the form already uses,
 * and the saved residents, their housing context and cost splitting are untouched.
 */
export default function LocationResidentsSection({
  form,
  update,
  currentUser,
  allCharacters = [],
  characters = [],
  crossAccountPeople = {},
  peopleNameById = {},
  activeChars = [],
  assignableNpcs = [],
  allNpcsRaw = [],
  worldName = "",
  userAvatarUrl = "",
  isWhollyUnhoused = false,
  allLocations = [],
  editingLocation = null,
  residentsExpanded = false,
  setResidentsExpanded = () => {},
  residentSearch = "",
  setResidentSearch = () => {},
}) {
  const housingContext = form.resident_housing_context || {};
  const residentIds = form.resident_character_ids || [];

  return (
    <div className="space-y-3">
      {/* The whole section — saved residents, split costs, the search field and the
          character list beneath it — folds together under one heading. Collapsing is
          display only: nobody is deselected and no unsaved edit is dropped. */}
      <button
        type="button"
        onClick={() => setResidentsExpanded(!residentsExpanded)}
        className="w-full flex items-start gap-2 text-left"
      >
        <span className="mt-0.5 text-muted-foreground flex-shrink-0">
          {residentsExpanded ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
        </span>
        <span className="min-w-0 flex-1">
          <span className="text-xs font-semibold text-foreground uppercase tracking-wider block">Who lives/stays here?</span>
          <span className="text-xs text-muted-foreground mt-0.5 block">
            {form.category === 'hotel' ? 'Add characters staying in this hotel temporarily. Not a permanent home.' : form.category === 'shelter' ? 'Add characters using this shelter. Not a permanent home.' : form.category === 'home' || form.category === 'generic' ? 'Add resident characters. Rent and utilities will be split among them.' : 'Add characters using this location for shelter or as a home base.'}
          </span>
          {!residentsExpanded && (
            <span className="text-[10px] text-muted-foreground/70 mt-0.5 block">
              {(residentIds.length || 0) + (form.resident_family_members?.length || 0)}{' '}
              {((residentIds.length || 0) + (form.resident_family_members?.length || 0)) === 1 ? 'resident' : 'residents'} · tap to open
            </span>
          )}
        </span>
      </button>
      {residentsExpanded && (form.category === 'hotel' || form.category === 'shelter') && (
        <p className="text-xs text-amber-400 bg-amber-400/10 border border-amber-400/20 rounded-lg px-3 py-2">
          ⚠️ {form.category === 'hotel' ? 'Hotel is temporary paid lodging. Min $150/night. Characters assigned here will NOT be treated as permanently housed.' : 'Shelter is temporary low-cost or free lodging ($0–$10/night). Characters assigned here will NOT be treated as permanently housed.'}
        </p>
      )}
      <div className={`space-y-2 ${residentsExpanded ? "" : "hidden"}`}>
        {residentIds.length > 0 || form.resident_family_members?.length > 0 ? (
          <>
            <div className="space-y-2 max-h-56 overflow-y-auto">
              {residentIds.map((resId, idx) => {
                const isUser = resId === currentUser?.id;
                const resChar = isUser ? null : (allCharacters.find(c => c.id === resId) || characters.find(c => c.id === resId));
                const displayName = isUser
                  ? (currentUser?.full_name || "You")
                  : (resChar?.name || crossAccountPeople[resId]?.name || peopleNameById[resId] || "Unknown resident");
                const resHousingContext = housingContext[resId];
                return (
                  <div key={idx} className="space-y-2 p-3 rounded-lg bg-secondary/50 border border-border">
                    <div className="flex items-center gap-2">
                      {isUser ? (
                        <div className="w-7 h-7 rounded-full bg-primary/20 border-2 border-primary flex items-center justify-center flex-shrink-0">
                          <span className="text-xs font-bold text-primary">U</span>
                        </div>
                      ) : resChar ? <CharacterAvatar character={resChar} size="sm" /> : null}
                      <span className="text-sm text-foreground flex-1">{displayName}</span>
                      {isUser && <span className="text-xs text-primary/60">Player</span>}
                      <button onClick={() => update("resident_character_ids", residentIds.filter((_, i) => i !== idx))} className="p-1 text-muted-foreground hover:text-destructive transition-colors rounded-lg">
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <ResidentSleepingZoneSelect zones={((form.residential_units || []).find(u => (u.occupant_character_ids || []).includes(resId))?.zone_names || (form.zones || []).map(z => z.zone_name)).map(n => (typeof n === "string" ? { zone_name: n } : n))} value={housingContext[`sleep_zone:${resId}`]} onChange={(zoneName) => update("resident_housing_context", { ...housingContext, [`sleep_zone:${resId}`]: zoneName })} />
                    {(form.category === 'outdoor' || form.category === 'community' || form.category === 'public') && (
                      <div className="flex gap-2">
                        {['shelter', 'homeless'].map(status => (
                          <button
                            key={status}
                            onClick={() => update("resident_housing_context", { ...housingContext, [resId]: status })}
                            className={`flex-1 px-2 py-1.5 rounded-lg text-xs border transition-colors capitalize ${resHousingContext === status ? "bg-primary text-primary-foreground border-primary" : "bg-card border-border text-muted-foreground hover:border-primary/40"}`}
                          >
                            {status === 'shelter' ? '🏠 Shelter' : '🌙 Homeless'}
                          </button>
                        ))}
                      </div>
                    )}
                    {isWhollyUnhoused && (
                      <p className="text-[10px] text-muted-foreground">
                        🌙 Homeless — this is an established place to stay, not housing.
                      </p>
                    )}
                  </div>
                );
              })}
              {form.resident_family_members?.map((fam, idx) => {
                // Resolve avatar: match by name against character entities first, then use embedded photo_url
                const matchedChar = [...activeChars, ...assignableNpcs].find(c =>
                  c.name?.trim().toLowerCase() === fam.name?.trim().toLowerCase()
                );
                const resolvedAvatar = matchedChar?.avatar_url || resolveAvatar({
                  id: fam.source_character_id,
                  name: fam.name,
                  avatar_url: fam.avatar_url,
                  photo_url: fam.photo_url,
                });
                return (
                <div key={`fam-${idx}`} className="flex items-center gap-2 p-2 rounded-lg bg-secondary border border-border">
                  {resolvedAvatar ? (
                    <img src={resolvedAvatar} alt={fam.name} className="w-7 h-7 rounded-full object-cover flex-shrink-0" />
                  ) : (
                    <div className="w-7 h-7 rounded-full bg-primary/20 flex items-center justify-center flex-shrink-0 text-xs font-semibold text-primary">{fam.name?.[0]?.toUpperCase() || "?"}</div>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="text-sm text-foreground">{fam.name}</p>
                    <p className="text-xs text-muted-foreground/70 capitalize">{fam.relationship_type}</p>
                  </div>
                  <button onClick={() => update("resident_family_members", form.resident_family_members.filter((_, i) => i !== idx))} className="p-1 text-muted-foreground hover:text-destructive transition-colors rounded-lg">
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
                );
              })}
            </div>
            {(form.category === 'home' || form.category === 'generic') && (residentIds.length + (form.residents?.length || 0) + (form.resident_family_members?.length || 0)) > 1 && (
              <div className="mt-3 p-3 rounded-xl bg-primary/5 border border-primary/20 space-y-2">
                <label className="text-xs font-semibold text-foreground uppercase">Split costs</label>
                <div className="flex gap-2">
                  {["even", "custom"].map(method => (
                    <button key={method} onClick={() => update("cost_split_method", method)}
                      className={`flex-1 py-1.5 rounded-lg text-xs border transition-colors capitalize ${form.cost_split_method === method ? "bg-primary text-primary-foreground border-primary" : "bg-card border-border text-foreground hover:border-primary/40"}`}>
                      {method === "even" ? "Split evenly" : "Custom split"}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </>
        ) : (
          <p className="text-xs text-muted-foreground italic">No residents added yet.</p>
        )}
      </div>
      {/* Resident selector with search */}
      {(() => {
        const q = residentSearch.toLowerCase();

        const npcFamilyChars = allNpcsRaw
          .filter(c => c.character_type === 'npc_family_member' && c.status !== 'deleted' && c.status !== 'moved_away')
          .sort((a, b) => (a.name || '').localeCompare(b.name || ''));

        const userId = currentUser?.id;
        const playerMatchesSearch = !q || worldName.toLowerCase().includes(q);
        const filteredActive = activeChars.filter(c => !q || (c.display_name || c.name || '').toLowerCase().includes(q));
        const filteredNpcFict = assignableNpcs.filter(c => c.character_type === 'npc_fictitious' && (!q || (c.display_name || c.name || '').toLowerCase().includes(q)));
        const filteredNpcFamily = npcFamilyChars.filter(c => !q || (c.name || '').toLowerCase().includes(q));

        const SectionHeader = ({ label, count }) => (
          <div className="sticky top-0 z-10 flex items-center justify-between px-2 py-1 bg-card border-b border-border/50">
            <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">{label}</p>
            <span className="text-[10px] text-muted-foreground/60 bg-secondary px-1.5 py-0.5 rounded-full">{count}</span>
          </div>
        );

        return (
          <div className={`space-y-1 ${residentsExpanded ? "" : "hidden"}`}>
            {/* Search input */}
            <div className="relative">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground pointer-events-none" />
              <input
                type="text"
                value={residentSearch}
                onChange={e => setResidentSearch(e.target.value)}
                placeholder="Search characters..."
                className="w-full h-8 pl-8 pr-7 rounded-lg bg-secondary border border-border text-xs text-foreground placeholder:text-muted-foreground outline-none focus:ring-1 focus:ring-primary/50"
              />
              {residentSearch && (
                <button onClick={() => setResidentSearch("")} className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground">
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>

            {/* Scrollable list */}
            <div className="max-h-96 overflow-y-auto rounded-xl border border-border bg-card">
              {/* The Player */}
              {playerMatchesSearch && (
                <>
                  <SectionHeader label="The Player" count={1} />
                  {(() => {
                    const alreadyResident = userId && residentIds.includes(userId);
                    return (
                      <button onClick={() => { if (!alreadyResident && userId) update("resident_character_ids", [...residentIds, userId]); }}
                        disabled={alreadyResident || !userId}
                        className={`w-full flex items-center gap-3 p-2.5 text-left transition-colors ${alreadyResident ? "bg-primary/10 border-l-2 border-primary opacity-50 cursor-default" : "hover:bg-secondary"}`}>
                        {userAvatarUrl ? <img src={userAvatarUrl} alt={worldName} className="w-7 h-7 rounded-full object-cover flex-shrink-0" /> : (
                          <div className="w-7 h-7 rounded-full bg-primary/20 border-2 border-primary flex items-center justify-center flex-shrink-0">
                            <span className="text-xs font-bold text-primary">{worldName[0]?.toUpperCase()}</span>
                          </div>
                        )}
                        <span className="text-sm text-foreground font-medium flex-1">{worldName}</span>
                        {alreadyResident && <span className="text-xs text-primary font-medium">✓ Resident</span>}
                      </button>
                    );
                  })()}
                </>
              )}

              {/* Active Characters */}
              {filteredActive.length > 0 && (
                <>
                  <SectionHeader label="Active Characters" count={filteredActive.length} />
                  {filteredActive.map(char => {
                    const alreadyResident = residentIds.includes(char.id);
                    return (
                      <button key={char.id} onClick={() => { if (!alreadyResident) update("resident_character_ids", [...residentIds, char.id]); }} disabled={alreadyResident}
                        className={`w-full flex items-center gap-3 p-2.5 text-left transition-colors ${alreadyResident ? "bg-primary/10 border-l-2 border-primary opacity-50 cursor-default" : "hover:bg-secondary"}`}>
                        <CharacterAvatar character={char} size="sm" />
                        <div className="flex-1 min-w-0">
                          <p className="text-sm text-foreground font-medium truncate">{char.name}</p>
                          <p className="text-[10px] text-muted-foreground mt-0.5">
                            {describeCharacterResidence(char, allLocations, editingLocation?.id).label}
                          </p>
                        </div>
                        {alreadyResident && <span className="text-xs text-primary font-medium flex-shrink-0">✓ Resident</span>}
                      </button>
                    );
                  })}
                </>
              )}

              {/* NPC Fictitious */}
              {filteredNpcFict.filter(c => c.character_type === 'npc_fictitious').length > 0 && (
                <>
                  <SectionHeader label="NPC Fictitious" count={filteredNpcFict.filter(c => c.character_type === 'npc_fictitious').length} />
                  {filteredNpcFict.filter(c => c.character_type === 'npc_fictitious').map(npc => {
                    const alreadyResident = residentIds.includes(npc.id);
                    return (
                      <button key={npc.id} onClick={() => { if (!alreadyResident) update("resident_character_ids", [...residentIds, npc.id]); }} disabled={alreadyResident}
                        className={`w-full flex items-center gap-3 p-2.5 text-left transition-colors ${alreadyResident ? "bg-primary/10 border-l-2 border-primary opacity-50 cursor-default" : "hover:bg-secondary"}`}>
                        <CharacterAvatar character={npc} size="sm" />
                        <div className="flex-1 min-w-0">
                          <p className="text-sm text-foreground font-medium truncate">{npc.name}</p>
                          <p className="text-[10px] text-muted-foreground mt-0.5">
                            {describeCharacterResidence(npc, allLocations, editingLocation?.id).label}
                          </p>
                        </div>
                        {alreadyResident && <span className="text-xs text-primary font-medium flex-shrink-0">✓ Resident</span>}
                      </button>
                    );
                  })}
                </>
              )}

              {/* NPC Family Members */}
              {filteredNpcFamily.length > 0 && (
                <>
                  <SectionHeader label="NPC Family Members" count={filteredNpcFamily.length} />
                  {filteredNpcFamily.map(npc => {
                    const alreadyResident = residentIds.includes(npc.id);
                    return (
                      <button key={npc.id} onClick={() => { if (!alreadyResident) update("resident_character_ids", [...residentIds, npc.id]); }} disabled={alreadyResident}
                        className={`w-full flex items-center gap-3 p-2.5 text-left transition-colors ${alreadyResident ? "bg-primary/10 border-l-2 border-primary opacity-50 cursor-default" : "hover:bg-secondary"}`}>
                        <CharacterAvatar character={npc} size="sm" />
                        <div className="flex-1 min-w-0">
                          <p className="text-sm text-foreground font-medium truncate">
                            {npc.name}
                            <span className="text-[10px] text-muted-foreground/60 font-normal ml-1.5">Family</span>
                          </p>
                          <p className="text-[10px] text-muted-foreground mt-0.5">
                            {describeCharacterResidence(npc, allLocations, editingLocation?.id).label}
                          </p>
                        </div>
                        {alreadyResident && <span className="text-xs text-primary font-medium flex-shrink-0">✓ Resident</span>}
                      </button>
                    );
                  })}
                </>
              )}

              {/* Empty state */}
              {!playerMatchesSearch && filteredActive.length === 0 && filteredNpcFict.length === 0 && filteredNpcFamily.length === 0 && (
                <p className="text-xs text-muted-foreground text-center py-4">No characters match "{residentSearch}"</p>
              )}
            </div>
          </div>
        );
      })()}
    </div>
  );
}