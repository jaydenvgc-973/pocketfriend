import React from "react";
import SettingsHeader from "@/components/settings/ui/SettingsHeader";
import SettingsScreen from "@/components/settings/ui/SettingsScreen";
import SettingsGroup from "@/components/settings/ui/SettingsGroup";
import SettingsSectionLabel from "@/components/settings/ui/SettingsSectionLabel";
import StorageBackup from "@/components/settings/StorageBackup";
import SectionIsolate from "@/components/sections/SectionIsolate";

/** Storage & Backup — primary memory storage and the optional Google Drive backup. */
export default function SettingsStorage() {
  return (
    <>
      <SettingsHeader title="Storage & Backup" subtitle="Where your history is kept" />
      <SettingsScreen>
        <SettingsSectionLabel>Storage</SettingsSectionLabel>
        <SettingsGroup>
          <div className="p-4">
            <SectionIsolate name="StorageBackup"><StorageBackup /></SectionIsolate>
          </div>
        </SettingsGroup>
      </SettingsScreen>
    </>
  );
}