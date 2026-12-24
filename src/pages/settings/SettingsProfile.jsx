import React from "react";
import { useQuery } from "@tanstack/react-query";
import { base44 } from "@/api/base44Client";
import { useUserSettings } from "@/hooks/useUserSettings";
import SettingsHeader from "@/components/settings/ui/SettingsHeader";
import SettingsScreen from "@/components/settings/ui/SettingsScreen";
import SettingsGroup from "@/components/settings/ui/SettingsGroup";
import SettingsSectionLabel from "@/components/settings/ui/SettingsSectionLabel";
import SettingsTextFields from "@/components/settings/SettingsTextFields";
import UserPhotoUploader from "@/components/user/UserPhotoUploader";

/**
 * Profile & Avatar — who the account holder is in this world, and the avatar that represents
 * them everywhere. The personal fields and the avatar controls keep their existing save paths.
 */
export default function SettingsProfile() {
  const { settings: loadedSettings, updateSettings } = useUserSettings();
  const settings = loadedSettings || {};

  const { data: user = {} } = useQuery({
    queryKey: ["user"],
    queryFn: () => base44.auth.me(),
  });

  // Used only so a saved birthday also reaches the Life Journal, exactly as before.
  const { data: firstCharacterId = null } = useQuery({
    queryKey: ["first-active-character", user?.email],
    queryFn: async () => {
      if (!user?.email) return null;
      const list = await base44.entities.Character.filter(
        { owner_email: user.email, character_type: "active_created_character", status: "active" },
        "name",
        1,
      );
      return list?.[0]?.id || null;
    },
    enabled: !!user?.email,
  });

  return (
    <>
      <SettingsHeader title="Profile & Avatar" subtitle="How you appear in this world" />
      <SettingsScreen>
        <SettingsSectionLabel>Personal Information</SettingsSectionLabel>
        <SettingsGroup>
          <div className="p-4">
            <SettingsTextFields
              settings={settings}
              onSave={(data) => updateSettings(data)}
              firstCharacterId={firstCharacterId}
            />
          </div>
        </SettingsGroup>

        <SettingsSectionLabel className="pt-1">Avatar</SettingsSectionLabel>
        <SettingsGroup>
          <div className="p-4">
            <UserPhotoUploader
              referenceImages={user.reference_image_urls || []}
              generatedAvatars={user.generated_avatar_urls || []}
              initialDescription={user.avatar_appearance_description || ""}
            />
          </div>
        </SettingsGroup>
      </SettingsScreen>
    </>
  );
}