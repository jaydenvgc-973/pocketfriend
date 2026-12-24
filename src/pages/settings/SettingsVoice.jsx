import React from "react";
import { useQuery } from "@tanstack/react-query";
import { base44 } from "@/api/base44Client";
import { Volume2 } from "lucide-react";
import { useUserSettings } from "@/hooks/useUserSettings";
import SettingsHeader from "@/components/settings/ui/SettingsHeader";
import SettingsScreen from "@/components/settings/ui/SettingsScreen";
import SettingsGroup from "@/components/settings/ui/SettingsGroup";
import SettingsSectionLabel from "@/components/settings/ui/SettingsSectionLabel";
import VoiceAudioSettings from "@/components/settings/VoiceAudioSettings";
import CharacterVoiceRow from "@/components/settings/CharacterVoiceRow";
import CharacterAvatar from "@/components/chat/CharacterAvatar";

/**
 * Voice & Audio — the master voice configuration, then one compact expandable row per
 * character. A character's nickname and voice open only when that character is selected, so
 * the page no longer shows every character's full voice editor at once.
 */
export default function SettingsVoice() {
  const { settings: loadedSettings, updateSettings, isLoading } = useUserSettings();
  const settings = loadedSettings || {};

  const { data: user = {} } = useQuery({
    queryKey: ["user"],
    queryFn: () => base44.auth.me(),
  });

  const { data: characters = [] } = useQuery({
    queryKey: ["characters", user?.email],
    queryFn: async () => {
      if (!user?.email) return [];
      return base44.entities.Character.filter({ owner_email: user.email }, "-created_date", 300);
    },
    enabled: !!user?.email,
  });

  const alpha = (a, b) => (a.name || "").localeCompare(b.name || "");

  // Voice controls belong to the account's own active characters; anyone who moved away keeps
  // their own section below, exactly as before.
  const voiceCharacters = characters
    .filter(c => c.status === "active" && c.owner_email === user?.email &&
      c.character_type === "active_created_character")
    .sort(alpha);

  const awayCharacters = characters
    .filter(c => c.status === "moved_away" && c.owner_email === user?.email)
    .sort(alpha);

  const familyCharacters = characters
    .filter(c => c.character_type === "npc_family_member" && c.status === "active" && !c.exclude_from_roster)
    .sort(alpha);

  return (
    <>
      <SettingsHeader title="Voice & Audio" subtitle="Voices & nicknames" />
      <SettingsScreen>
        <SettingsGroup>
          <div className="p-4">
            <VoiceAudioSettings
              settings={settings}
              onUpdate={(field, value) => updateSettings({ [field]: value })}
              isSaving={isLoading}
            />
          </div>
        </SettingsGroup>

        <SettingsSectionLabel className="pt-1">
          Nicknames &amp; Voices {voiceCharacters.length > 0 ? `(${voiceCharacters.length})` : ""}
        </SettingsSectionLabel>
        <SettingsGroup>
          {voiceCharacters.length === 0 ? (
            <p className="px-3.5 py-4 text-xs text-muted-foreground">No active characters yet.</p>
          ) : voiceCharacters.map(char => (
            <CharacterVoiceRow
              key={char.id}
              character={char}
              nicknamePlaceholder={settings.fictional_world_name || "nickname..."}
            />
          ))}
        </SettingsGroup>

        {awayCharacters.length > 0 && (
          <>
            <SettingsSectionLabel className="pt-1">Moved Away ({awayCharacters.length})</SettingsSectionLabel>
            <SettingsGroup>
              {awayCharacters.map(char => (
                <CharacterVoiceRow
                  key={char.id}
                  character={char}
                  nicknamePlaceholder={settings.fictional_world_name || "nickname..."}
                />
              ))}
            </SettingsGroup>
          </>
        )}

        {familyCharacters.length > 0 && (
          <>
            <SettingsSectionLabel className="pt-1">NPC Family ({familyCharacters.length})</SettingsSectionLabel>
            <SettingsGroup>
              {familyCharacters.map(char => (
                <div key={char.id} className="flex items-center gap-3 px-3.5 py-3">
                  <CharacterAvatar character={char} size="sm" />
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-foreground truncate">{char.name}</p>
                    <p className="text-xs text-muted-foreground capitalize flex items-center gap-1">
                      <Volume2 className="w-3 h-3" /> {char.status}
                    </p>
                  </div>
                </div>
              ))}
            </SettingsGroup>
          </>
        )}
      </SettingsScreen>
    </>
  );
}