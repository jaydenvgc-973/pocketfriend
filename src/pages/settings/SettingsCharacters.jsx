import React from "react";
import { useQuery } from "@tanstack/react-query";
import { base44 } from "@/api/base44Client";
import {
  Users, BookOpen, Camera, Heart, BarChart2, Sparkles, Church, Briefcase, Globe,
} from "lucide-react";
import { useUserSettings } from "@/hooks/useUserSettings";
import { getCharactersForSettingsList } from "@/lib/characterEditableListResolver";
import SettingsHeader from "@/components/settings/ui/SettingsHeader";
import SettingsScreen from "@/components/settings/ui/SettingsScreen";
import SettingsGroup from "@/components/settings/ui/SettingsGroup";
import SettingsSectionLabel from "@/components/settings/ui/SettingsSectionLabel";
import SettingsNavRow from "@/components/settings/ui/SettingsNavRow";
import ManageCharacterList from "@/components/settings/ManageCharacterList";
import HomeAnchorsEditor from "@/components/settings/HomeAnchorsEditor";
import EditCharacterType from "@/components/settings/EditCharacterType";
import SectionIsolate from "@/components/sections/SectionIsolate";

/**
 * Characters — the account's roster and every established character editing destination.
 *
 * The roster keeps its classifications, its counts and its required order; each category is
 * its own expandable section. Character editing still opens the same pages it always did.
 */
export default function SettingsCharacters() {
  const { settings: loadedSettings } = useUserSettings();
  const settings = loadedSettings || {};

  const { data: user = {} } = useQuery({
    queryKey: ["user"],
    queryFn: () => base44.auth.me(),
  });

  const { data: regularCharacters = [] } = useQuery({
    queryKey: ["characters", user?.email],
    queryFn: async () => {
      if (!user?.email) return [];
      return base44.entities.Character.filter({ owner_email: user.email }, "-created_date", 300);
    },
    enabled: !!user?.email,
  });

  const { data: npcCharactersData = [] } = useQuery({
    queryKey: ["npc-characters", user?.id],
    queryFn: async () => {
      if (!user?.id) return [];
      const res = await base44.functions.invoke('fetchNPCsForUser', {});
      // This cache key is shared with useOwnedCharacters, whose canonical value is an object.
      return res?.data || { npcs: [] };
    },
    enabled: !!user?.id,
    staleTime: 2 * 60 * 1000,
    gcTime: 15 * 60 * 1000,
    retry: 3,
    retryDelay: (attempt) => Math.min(1000 * 2 ** attempt, 8000),
    placeholderData: (prev) => prev,
  });

  const npcFictitiousFromBackend = Array.isArray(npcCharactersData)
    ? npcCharactersData
    : (npcCharactersData?.npcs || []);

  const allCharacters = (() => {
    const seen = new Set();
    return [...regularCharacters, ...npcFictitiousFromBackend].filter(c => {
      if (seen.has(c.id)) return false;
      seen.add(c.id);
      return true;
    });
  })();

  const characters = getCharactersForSettingsList(allCharacters, user?.id, user?.email, user);

  // Manage Characters also receives untyped records, so a missing type never hides a character.
  const manageCharacters = [
    ...characters,
    ...allCharacters.filter((c) =>
      !['active_created_character', 'npc_fictitious', 'npc_family_member', 'npc_regular', 'npc_world_service'].includes(c.character_type) &&
      !characters.some((known) => known.id === c.id)
    ),
  ];

  return (
    <>
      <SettingsHeader title="Characters" subtitle="Manage characters & relationships" />
      <SettingsScreen>
        <SettingsSectionLabel>Manage Characters</SettingsSectionLabel>
        <SettingsGroup>
          <SectionIsolate name="ManageCharacterList">
            <ManageCharacterList characters={manageCharacters} currentUser={user} />
          </SectionIsolate>
        </SettingsGroup>

        <SettingsSectionLabel className="pt-1">Home Anchor Characters</SettingsSectionLabel>
        <SettingsGroup>
          <div className="p-4">
            <SectionIsolate name="HomeAnchorsEditor">
              <HomeAnchorsEditor
                userSettings={settings}
                activeCharacters={characters.filter(c => c.character_type === 'active_created_character')}
              />
            </SectionIsolate>
          </div>
        </SettingsGroup>

        <SettingsSectionLabel className="pt-1">Character Editing</SettingsSectionLabel>
        <SettingsGroup>
          <SettingsNavRow to="/edit-character-story" icon={BookOpen} title="Edit Character Stories" subtitle="Backstory, situation, family history & more" />
          <SettingsNavRow to="/edit-character-photos" icon={Camera} title="Edit Character Photos" subtitle="Avatar and reference photos" />
          <SettingsNavRow to="/edit-character-emotions" icon={Heart} title="Edit Character Emotions" subtitle="Triggers, emotional state, baggage & reactions" />
          <SettingsNavRow to="/edit-character-relationships" icon={BarChart2} title="Edit Relationship Levels" subtitle="Respect, friendship, romantic, social pull & chosen family" />
          <SettingsNavRow to="/edit-character-traits" icon={Sparkles} title="Edit Character Traits & Quirks" subtitle="Photogenic, dry humor, night owl, flirty & more" />
          <SettingsNavRow to="/edit-character-religion" icon={Church} title="Edit Religion" subtitle="Religion, belief system & devoutness level" />
          <SettingsNavRow to="/edit-character-needs" icon={BarChart2} title="Edit Character Needs" subtitle="Hunger, energy, health, mental, social & more" />
          <SettingsNavRow to="/edit-character-profile" icon={Briefcase} title="Edit Occupation, Education & Voice" subtitle="Job, education and voice settings" />
          <SettingsNavRow to="/edit-character-public-relations" icon={Globe} title="Edit Character Public Relations" subtitle="Recognition, attention, respect, notoriety & public image" />
        </SettingsGroup>

        <SettingsSectionLabel className="pt-1">Character Type</SettingsSectionLabel>
        <SettingsGroup>
          <div className="p-4">
            <div className="flex items-center gap-2 mb-3">
              <Users className="w-4 h-4 text-primary" />
              <p className="text-sm font-semibold text-foreground">Edit Character Type</p>
            </div>
            <SectionIsolate name="EditCharacterType">
              <EditCharacterType characters={characters} currentUser={user} />
            </SectionIsolate>
          </div>
        </SettingsGroup>

      </SettingsScreen>
    </>
  );
}