import React, { useEffect, useState } from "react";
import { Globe2, Check } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { TIME_ZONE_OPTIONS, saveWorldTimeZone, loadWorldZoneMap } from "@/lib/timeZoneSettings";
import { formatClockTime, formatFullDate } from "@/lib/timeZone";

/**
 * WorldTimeZoneField — one World's own World Time, configured in the World editor.
 *
 * Every location inside the World reads by this clock: residences, businesses, hotels,
 * workplaces, airports. A visitor experiences this local time while they are here, and
 * their own Application Time never overrides it.
 */
export default function WorldTimeZoneField({ world, user, initialZone = null }) {
  const [zone, setZone] = useState(initialZone || "America/New_York");
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState(null);

  // The World's own recorded time, read from the one authoritative record for it.
  useEffect(() => {
    if (initialZone || !world?.id) return;
    let cancelled = false;
    loadWorldZoneMap()
      .then((map) => { if (!cancelled && map[world.id]) setZone(map[world.id]); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [initialZone, world?.id]);

  const change = async (next) => {
    setZone(next);
    setSaving(true);
    setError(null);
    try {
      await saveWorldTimeZone({ world, timeZone: next, email: user?.email, userId: user?.id });
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
    } catch (e) {
      setError(e?.message || "That could not be saved.");
    } finally {
      setSaving(false);
    }
  };

  const now = new Date().toISOString();

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2">
        <Globe2 className="w-4 h-4 text-primary" />
        <p className="text-sm font-semibold text-foreground">World Time</p>
        {saved && <span className="inline-flex items-center gap-1 text-[10px] text-emerald-400"><Check className="w-3 h-3" /> saved</span>}
      </div>
      <p className="text-xs text-muted-foreground">
        The local time for everything inside {world?.name || "this World"}. Anyone visiting here experiences this clock.
      </p>
      <Select value={zone} onValueChange={change} disabled={saving}>
        <SelectTrigger className="h-9 text-xs">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {TIME_ZONE_OPTIONS.map((opt) => (
            <SelectItem key={opt.value} value={opt.value}>{opt.label}</SelectItem>
          ))}
        </SelectContent>
      </Select>
      <p className="text-[11px] text-muted-foreground">
        Right now that reads {formatClockTime(now, zone)} on {formatFullDate(now, zone)}.
      </p>
      {error && <p className="text-[11px] text-destructive">{error}</p>}
    </div>
  );
}