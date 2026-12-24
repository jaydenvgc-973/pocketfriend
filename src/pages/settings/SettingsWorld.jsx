import React from "react";
import { useQuery } from "@tanstack/react-query";
import { base44 } from "@/api/base44Client";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { useUserSettings } from "@/hooks/useUserSettings";
import SettingsHeader from "@/components/settings/ui/SettingsHeader";
import SettingsScreen from "@/components/settings/ui/SettingsScreen";
import SettingsGroup from "@/components/settings/ui/SettingsGroup";
import SettingsSectionLabel from "@/components/settings/ui/SettingsSectionLabel";
import TimeZoneField from "@/components/settings/TimeZoneField";

function Row({ title, description, children }) {
  return (
    <div className="flex items-start justify-between gap-3 px-3.5 py-3">
      <div className="min-w-0 flex-1">
        <Label className="text-sm text-foreground">{title}</Label>
        {description ? <p className="text-xs text-muted-foreground mt-0.5">{description}</p> : null}
      </div>
      <div className="flex-shrink-0 pt-0.5">{children}</div>
    </div>
  );
}

/**
 * World & Time — holidays, travel pressure and the account's own Application Time.
 *
 * Application Time is the account holder's time for their own places and for themselves while
 * Away. It never overrides a World, which keeps its own time.
 */
export default function SettingsWorld() {
  const { settings: loadedSettings, updateSettings, isLoading } = useUserSettings();
  const settings = loadedSettings || {};

  const { data: user = {} } = useQuery({
    queryKey: ["user"],
    queryFn: () => base44.auth.me(),
  });

  return (
    <>
      <SettingsHeader title="World & Time" subtitle="Holidays, travel and application time" />
      <SettingsScreen>
        <SettingsSectionLabel>World</SettingsSectionLabel>
        <SettingsGroup>
          <Row
            title="Holiday Observation"
            description="Real U.S. holidays affect schedules, closures, and character behavior"
          >
            <Switch
              checked={settings.holiday_observation_enabled !== false}
              onCheckedChange={v => { if (!isLoading && settings.id) updateSettings({ holiday_observation_enabled: v }); }}
            />
          </Row>
          <Row
            title="Forced Travel"
            description="When enabled, the system aggressively pushes characters into additional movement cycles based on needs and world stimulation. When disabled, characters still travel naturally for schedules, commitments, promises, relationships, work, meetings, invitations, and real-world reasons."
          >
            <Switch
              checked={settings.autonomous_travel_enabled !== false}
              onCheckedChange={v => { if (!isLoading && settings.id) updateSettings({ autonomous_travel_enabled: v }); }}
            />
          </Row>
        </SettingsGroup>

        <SettingsSectionLabel className="pt-1">Application Time</SettingsSectionLabel>
        <SettingsGroup>
          <div className="p-4">
            <TimeZoneField user={user} />
          </div>
        </SettingsGroup>
      </SettingsScreen>
    </>
  );
}