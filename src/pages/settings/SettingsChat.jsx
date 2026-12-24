import React from "react";
import { useUserSettings } from "@/hooks/useUserSettings";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import SettingsHeader from "@/components/settings/ui/SettingsHeader";
import SettingsScreen from "@/components/settings/ui/SettingsScreen";
import SettingsGroup from "@/components/settings/ui/SettingsGroup";
import SettingsSectionLabel from "@/components/settings/ui/SettingsSectionLabel";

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
 * Chat & Responses — how characters reply: length, emotional intensity, voice input and the
 * two timing controls. Every option and every stored value is the one already in use.
 */
export default function SettingsChat() {
  const { settings: loadedSettings, updateSettings, isLoading } = useUserSettings();
  const settings = loadedSettings || {};
  const save = (data) => { if (!isLoading) updateSettings(data); };

  return (
    <>
      <SettingsHeader title="Chat & Responses" subtitle="How characters reply to you" />
      <SettingsScreen>
        <SettingsSectionLabel>Replies</SettingsSectionLabel>
        <SettingsGroup>
          <div className="px-3.5 py-3 space-y-2">
            <Label className="text-sm text-foreground">Response Length</Label>
            <Select value={settings.response_length || "medium"} onValueChange={v => save({ response_length: v })}>
              <SelectTrigger className="rounded-xl"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="short">Short</SelectItem>
                <SelectItem value="medium">Medium</SelectItem>
                <SelectItem value="long">Long</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="px-3.5 py-3 space-y-2">
            <Label className="text-sm text-foreground">Emotional Intensity</Label>
            <Select value={settings.emotional_intensity || "medium"} onValueChange={v => save({ emotional_intensity: v })}>
              <SelectTrigger className="rounded-xl"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="low">Low</SelectItem>
                <SelectItem value="medium">Medium</SelectItem>
                <SelectItem value="high">High</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <Row title="Voice Input" description="Let characters hear you instead of only reading your messages">
            <Switch checked={settings.voice_enabled || false} onCheckedChange={v => save({ voice_enabled: v })} />
          </Row>
        </SettingsGroup>

        <SettingsSectionLabel className="pt-1">Timing</SettingsSectionLabel>
        <SettingsGroup>
          <Row title="Response Lag" description="Characters wait a realistic time before replying">
            <Switch checked={settings.response_lag_enabled !== false} onCheckedChange={v => save({ response_lag_enabled: v })} />
          </Row>
          <Row title="Typing Speed Delay" description="Simulate realistic typing before the message appears">
            <Switch checked={settings.typing_speed_enabled !== false} onCheckedChange={v => save({ typing_speed_enabled: v })} />
          </Row>
          {settings.typing_speed_enabled !== false && (
            <div className="px-3.5 py-3 space-y-2">
              <div className="flex justify-between items-center">
                <Label className="text-sm text-foreground">Typing Speed</Label>
                <span className="text-xs text-muted-foreground font-medium">{settings.words_per_minute || 41} WPM</span>
              </div>
              <input
                type="range"
                min={15}
                max={120}
                step={1}
                value={settings.words_per_minute || 41}
                onChange={e => save({ words_per_minute: Number(e.target.value) })}
                className="w-full accent-primary"
              />
              <div className="flex justify-between text-[10px] text-muted-foreground">
                <span>15 WPM (slow)</span>
                <span>120 WPM (fast)</span>
              </div>
            </div>
          )}
        </SettingsGroup>
      </SettingsScreen>
    </>
  );
}