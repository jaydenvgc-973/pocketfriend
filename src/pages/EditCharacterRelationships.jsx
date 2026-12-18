import React, { useState, useMemo } from "react";
import { base44 } from "@/api/base44Client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { ArrowLeft, Check, Plus, ChevronRight } from "lucide-react";
import { useSettingsCharacters } from "@/hooks/useSettingsCharacters";
import SettingsCharacterList from "@/components/settings/SettingsCharacterList";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { AnimatePresence } from "framer-motion";
import CharacterAvatar from "@/components/chat/CharacterAvatar";
import BottomNav from "@/components/BottomNav";
import VoiceSettings from "@/components/character/VoiceSettings";
import NPCRelationshipEditor from "@/components/character/NPCRelationshipEditor";
import RelationshipDesignationPicker from "@/components/character/RelationshipDesignationPicker";
import { resolveRelationshipAvatar } from "@/lib/relationshipAvatarResolver";
import { loadLinkedCharacterRecords } from "@/lib/linkedCharacterRecords";

const LEVELS = [
  { key: "user_respect_level", label: "Respect", color: "text-blue-400" },
  { key: "trust_level", label: "Trust", color: "text-sky-400" },
  { key: "friendship_level", label: "Friendship", color: "text-emerald-400" },
  { key: "romantic_level", label: "Romantic", color: "text-pink-400" },
  { key: "attraction_level", label: "Social Pull", color: "text-orange-400" },
  { key: "chosen_family_level", label: "Chosen Family", color: "text-purple-400" },
  { key: "relational_jealousy", label: "Jealousy", color: "text-amber-400" },
];

export default function EditCharacterRelationships() {
  const queryClient = useQueryClient();
  const [selectedChar, setSelectedChar] = useState(null);
  const [editingNPC, setEditingNPC] = useState(null);
  // The complete designation options for one relationship, opened in place.
  const [designationRel, setDesignationRel] = useState(null);
  const [levels, setLevels] = useState({});
  const [isSaving, setIsSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  const { data: currentUser = null } = useQuery({
    queryKey: ["user"],
    queryFn: () => base44.auth.me(),
  });

  const { sections, allCharacters: characters, isLoading } = useSettingsCharacters(currentUser, "relationships");

  // Linked characters that aren't in the loaded list still have an established avatar
  // in Pocketfriend — retrieve those records so an avatar is never reported as missing.
  const missingLinkedIds = useMemo(() => {
    const known = new Set(characters.map((c) => c.id));
    const ids = (selectedChar?.fictional_relationships || [])
      .map((r) => r.related_character_id)
      .filter((id) => id && !known.has(id));
    return [...new Set(ids)];
  }, [selectedChar?.fictional_relationships, characters]);

  const { data: extraLinkedCharacters = [] } = useQuery({
    queryKey: ["relationshipLinkedCharacters", missingLinkedIds.join(",")],
    // A character on another account is invisible to a user-scoped Character query, so a
    // linked cross-account person would otherwise be shown with initials. The verified
    // contact-graph pathway returns the records this character's own relationships already
    // point at — nothing outside that graph.
    queryFn: () => loadLinkedCharacterRecords(missingLinkedIds),
    enabled: missingLinkedIds.length > 0,
  });

  const avatarLookupCharacters = useMemo(
    () => [...characters, ...extraLinkedCharacters].filter((c, i, arr) => arr.findIndex((x) => x.id === c.id) === i),
    [characters, extraLinkedCharacters]
  );

  const { data: userSettings = [] } = useQuery({
    queryKey: ["userSettings"],
    queryFn: () => base44.entities.UserSettings.list(),
  });

  const hasApiKey = userSettings[0]?.openai_api_key ? true : false;
  const [form, setForm] = useState({});

  const handleSelect = (char) => {
    setSelectedChar(char);
    setLevels({
      user_respect_level: char.user_respect_level ?? 50,
      trust_level: char.trust_level ?? 50,
      friendship_level: char.friendship_level ?? 75,
      romantic_level: char.romantic_level ?? 0,
      attraction_level: char.attraction_level ?? 0,
      chosen_family_level: char.chosen_family_level ?? 0,
      relational_jealousy: char.relational_jealousy ?? 0,
    });
    setForm({
      voice_enabled: char.voice_enabled || false,
      voice_name: char.voice_name || "",
      voice_style_note: char.voice_style_note || "",
    });
    setSaved(false);
  };

  const handleSave = async () => {
    if (!selectedChar) return;
    setIsSaving(true);
    await base44.entities.Character.update(selectedChar.id, {
      ...levels,
      voice_enabled: form.voice_enabled,
      voice_name: form.voice_name,
      voice_style_note: form.voice_style_note,
    });
    queryClient.invalidateQueries({ queryKey: ["characters", currentUser?.email] });
    queryClient.invalidateQueries({ queryKey: ["character", selectedChar.id] });
    setIsSaving(false);
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  };

  return (
    <div className="min-h-screen bg-background">
      <div className="sticky top-0 bg-background/80 backdrop-blur-xl border-b border-border px-4 py-3 flex items-center gap-3">
        {selectedChar ? (
          <button onClick={() => setSelectedChar(null)} className="text-muted-foreground hover:text-foreground">
            <ArrowLeft className="w-5 h-5" />
          </button>
        ) : (
          <Link to="/settings" className="text-muted-foreground hover:text-foreground">
            <ArrowLeft className="w-5 h-5" />
          </Link>
        )}
        <h2 className="text-sm font-semibold">
          {selectedChar ? `Edit Levels — ${selectedChar.name}` : "Edit Relationship Levels"}
        </h2>
      </div>

      <div className="max-w-lg mx-auto px-6 py-6">
        {!selectedChar ? (
          <div className="space-y-3">
            <p className="text-xs text-muted-foreground mb-4">Select a character to edit their relationship levels.</p>
            {isLoading ? (
              <div className="flex justify-center py-8"><div className="w-5 h-5 border-2 border-primary/20 border-t-primary rounded-full animate-spin" /></div>
            ) : (
              <SettingsCharacterList
                sections={sections}
                onSelect={handleSelect}
                renderSubtitle={char => char.personality_summary?.split(".")[0]}
                emptyMessage="No characters yet."
              />
            )}
          </div>
        ) : editingNPC ? (
          <NPCRelationshipEditor
            key={editingNPC.related_character_id || editingNPC.person_name}
            character={selectedChar}
            relationship={editingNPC}
            allCharacters={avatarLookupCharacters}
            onClose={async () => {
              setEditingNPC(null);
              await queryClient.invalidateQueries({ queryKey: ["characters", currentUser?.email] });
              // Reload the selected character so reopened relationships show saved values.
              const fresh = await base44.entities.Character.filter({ id: selectedChar.id }).catch(() => []);
              if (fresh?.[0]) setSelectedChar(fresh[0]);
            }}
          />
        ) : (
           <div className="space-y-6">
             <div className="space-y-3">
               <div className="flex items-center justify-between">
                 <h3 className="text-sm font-semibold text-foreground">World People</h3>
               </div>
               <p className="text-[11px] text-muted-foreground">
                 Every established relationship designation — social, romantic, employment, mentorship, conflict, familial and educational — is managed here. Open a person to edit their levels, or use Type for the full designation list.
               </p>
               {(selectedChar.fictional_relationships || []).length > 0 ? (
                 <div className="space-y-2">
                   {selectedChar.fictional_relationships.map((npc, idx) => {
                     // Their established avatar, from the same identity references used everywhere else.
                     const { avatarUrl } = resolveRelationshipAvatar(npc, avatarLookupCharacters);
                     const relKey = npc.related_character_id || `${npc.person_name}_${idx}`;
                     const designationOpen = designationRel === relKey;
                     return (
                       <div key={relKey} className="rounded-lg bg-secondary/50 border border-border">
                         <div className="w-full flex items-center gap-3 p-3">
                           <button onClick={() => setEditingNPC(npc)} className="flex items-center gap-3 flex-1 min-w-0 text-left">
                             {avatarUrl ? (
                               <img src={avatarUrl} alt={npc.person_name} className="w-10 h-10 rounded-lg object-cover flex-shrink-0" />
                             ) : (
                               <div className="w-10 h-10 rounded-lg bg-primary/20 flex items-center justify-center flex-shrink-0 text-xs font-semibold text-primary">
                                 {npc.person_name?.[0]?.toUpperCase() || "?"}
                               </div>
                             )}
                             <div className="flex-1 min-w-0">
                               <p className="text-sm font-medium text-foreground">{npc.person_name}</p>
                               <p className="text-xs text-muted-foreground">{npc.relationship_type}</p>
                             </div>
                           </button>
                           <button
                             onClick={() => setDesignationRel(designationOpen ? null : relKey)}
                             className="text-[11px] text-primary px-2 py-1 rounded-lg hover:bg-primary/10 flex-shrink-0"
                           >
                             {designationOpen ? "Close" : "Type"}
                           </button>
                           <ChevronRight className="w-4 h-4 text-muted-foreground flex-shrink-0" />
                         </div>
                         {designationOpen && (
                           <div className="px-3 pb-3">
                             <RelationshipDesignationPicker
                               character={selectedChar}
                               relationship={npc}
                               onSaved={async () => {
                                 await queryClient.invalidateQueries({ queryKey: ["characters", currentUser?.email] });
                                 const fresh = await base44.entities.Character.filter({ id: selectedChar.id }).catch(() => []);
                                 if (fresh?.[0]) setSelectedChar(fresh[0]);
                               }}
                               onClose={() => setDesignationRel(null)}
                             />
                           </div>
                         )}
                       </div>
                     );
                   })}
                 </div>
               ) : (
                 <p className="text-xs text-muted-foreground italic">No world people added yet.</p>
               )}
             </div>

             <div className="pt-4 border-t border-border space-y-3">
               <h3 className="text-sm font-semibold text-foreground">Relationship Levels</h3>
               {LEVELS.map(({ key, label, color }) => (
                 <div key={key} className="space-y-3">
                   <div className="flex items-center justify-between">
                     <label className={`text-sm font-medium ${color}`}>{label}</label>
                     <span className="text-sm font-semibold text-foreground">{levels[key] ?? 0}</span>
                   </div>
                   <Slider
                     min={0}
                     max={100}
                     step={1}
                     value={[levels[key] ?? 0]}
                     onValueChange={([v]) => setLevels(p => ({ ...p, [key]: v }))}
                     className="w-full"
                   />
                 </div>
               ))}
             </div>

             <div className="pt-4 border-t border-border">
               <VoiceSettings 
                 data={form} 
                 onUpdate={(field, value) => setForm(p => ({ ...p, [field]: value }))} 
                 hasApiKey={hasApiKey}
                 character={selectedChar}
               />
             </div>

             <Button onClick={handleSave} disabled={isSaving} className="w-full h-12 rounded-xl gap-2">
               {saved ? <><Check className="w-4 h-4" /> Saved</> : isSaving ? "Saving..." : "Save Changes"}
             </Button>
           </div>
         )}
      </div>
      <div className="pb-28" />
      <BottomNav />
    </div>
  );
}