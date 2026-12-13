import React, { useEffect, useState } from "react";
import { Clock, Check } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { TIME_ZONE_OPTIONS, loadAccountTimeZone, saveAccountTimeZone } from "@/lib/timeZoneSettings";
import { formatClockTime, formatFullDate } from "@/lib/timeZone";

/**
 * TimeZoneField — the account's Application Time.
 *
 * Settings and Profile render this same control, and it reads and writes the same
 * authoritative account record, so the two can never disagree. It governs the account
 * holder's own standalone places and their Away time; a World keeps its own time.
 */
export default function TimeZoneField({ user }) {
  const [zone, setZone] = useState("America/New_York");
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    let cancelled = false;
    loadAccountTimeZone(user?.email)
      .then((z) => { if (!cancelled) setZone(z); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [user?.email]);

  const change = async (next) => {
    setZone(next);
    setSaving(true);
    setError(null);
    try {
      await saveAccountTimeZone({ email: user?.email, userId: user?.id, timeZone: next });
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
        <Clock className="w-4 h-4 text-primary" />
        <p className="text-sm font-semibold text-foreground">Application Time</p>
        {saved && <span className="inline-flex items-center gap-1 text-[10px] text-emerald-400"><Check className="w-3 h-3" /> saved</span>}
      </div>
      <p className="text-xs text-muted-foreground">
        The time zone for your own places and for you when you are Away. It never overrides a World, which keeps its own time.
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