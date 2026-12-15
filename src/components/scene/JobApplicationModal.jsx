import React, { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { motion } from "framer-motion";
import { Briefcase, Users, AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { base44 } from "@/api/base44Client";
import { DAY_LABELS, staffingLabel } from "@/lib/jobApplications";

/**
 * JobApplicationModal — the employment application pop-up.
 *
 * It collects exactly what the existing employment system needs to establish an
 * assignment: the character, the business (or workspace), the position, the workdays and
 * the shift hours. Submitting creates a PENDING application. It never hires anyone.
 */
export default function JobApplicationModal({ open, target, candidates = [], defaultCharacterId = null, onClose, onSubmitted }) {
  const [characterId, setCharacterId] = useState(defaultCharacterId || "");
  const [chosenWorkplaceId, setChosenWorkplaceId] = useState("");
  const [positionTitle, setPositionTitle] = useState("");
  const [days, setDays] = useState([1, 2, 3, 4, 5]);
  const [startTime, setStartTime] = useState("09:00");
  const [endTime, setEndTime] = useState("17:00");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [fullyStaffed, setFullyStaffed] = useState(false);
  const [submitted, setSubmitted] = useState(null);

  useEffect(() => {
    if (!open) return;
    setCharacterId(defaultCharacterId || candidates[0]?.id || "");
    setPositionTitle("");
    setDays([1, 2, 3, 4, 5]);
    setStartTime("09:00");
    setEndTime("17:00");
    setNote("");
    setError("");
    setFullyStaffed(false);
    setSubmitted(null);
    setChosenWorkplaceId("");
  }, [open, defaultCharacterId, target?.workplaceId, target?.locationId]);

  if (!open || !target) return null;

  // At a property that contains businesses, the applicant says which business they mean.
  const businesses = target.businesses || [];
  const workplaceId = target.workplaceId || chosenWorkplaceId || businesses[0]?.workplace_id || "";
  const chosenBusiness = businesses.find((b) => b.workplace_id === workplaceId) || null;
  const businessFull = chosenBusiness?.fullyStaffed || false;

  const toggleDay = (index) => {
    setDays((prev) => (prev.includes(index) ? prev.filter((d) => d !== index) : [...prev, index].sort()));
  };

  const submit = async () => {
    if (!characterId) { setError("Choose the character applying."); return; }
    setSaving(true);
    setError("");
    try {
      const res = await base44.functions.invoke("submitJobApplication", {
        characterId,
        locationId: target.locationId,
        workplaceId: workplaceId || undefined,
        positionTitle,
        days,
        startTime,
        endTime,
        note,
      });
      const data = res?.data || res;
      if (data?.fully_staffed) { setFullyStaffed(true); return; }
      if (data?.error) { setError(data.error); return; }
      setSubmitted(data);
      onSubmitted?.(data);
    } catch (err) {
      setError(err?.message || "Could not submit this application.");
    } finally {
      setSaving(false);
    }
  };

  return createPortal(
    <div className="fixed inset-0 z-[197] flex items-center justify-center bg-black/70 p-4" onClick={onClose}>
      <motion.div
        initial={{ opacity: 0, scale: 0.96 }}
        animate={{ opacity: 1, scale: 1 }}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md max-h-[88vh] overflow-y-auto rounded-2xl bg-card border border-border p-4 space-y-3"
      >
        <div className="flex items-center gap-2">
          <div className="w-9 h-9 rounded-xl bg-primary/10 border border-primary/20 flex items-center justify-center">
            <Briefcase className="w-4 h-4 text-primary" />
          </div>
          <div className="min-w-0">
            <p className="text-sm font-bold text-foreground truncate">Apply for a Job</p>
            <p className="text-[11px] text-muted-foreground truncate">{businesses.length > 0 ? `${chosenBusiness?.name || target.locationName} · ${target.locationName}` : `${target.businessName}${target.workplaceId ? ` · ${target.locationName}` : ""}`}</p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 text-[10px] text-muted-foreground">
          <Users className="w-3 h-3" />
          <span>{staffingLabel(businesses.length > 0 ? (chosenBusiness?.employeeCount || 0) : target.employeeCount)}</span>
        </div>

        {fullyStaffed || businessFull ? (
          <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 flex gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-500 flex-shrink-0 mt-0.5" />
            <p className="text-xs text-foreground leading-relaxed">
              This location is fully staffed. No more employment applications are being accepted.
            </p>
          </div>
        ) : submitted ? (
          <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3 space-y-1">
            <p className="text-xs font-semibold text-foreground">Application submitted</p>
            <p className="text-[11px] text-muted-foreground leading-relaxed">
              {submitted.message || "The owner will review it."} {submitted.duplicate ? "You already have an application waiting here." : "You are waiting for a call back — you are not employed here yet."}
            </p>
          </div>
        ) : (
          <>
            {businesses.length > 0 && (
              <div className="space-y-1">
                <label className="text-[10px] uppercase tracking-wider text-muted-foreground">Which business</label>
                <select
                  value={workplaceId}
                  onChange={(e) => setChosenWorkplaceId(e.target.value)}
                  className="w-full text-xs px-2 py-1.5 bg-input border border-border rounded-lg text-foreground"
                >
                  {businesses.map((b) => (
                    <option key={b.workplace_id} value={b.workplace_id}>{b.name} — {staffingLabel(b.employeeCount)}</option>
                  ))}
                </select>
              </div>
            )}

            <div className="space-y-1">
              <label className="text-[10px] uppercase tracking-wider text-muted-foreground">Who is applying</label>
              <select
                value={characterId}
                onChange={(e) => setCharacterId(e.target.value)}
                className="w-full text-xs px-2 py-1.5 bg-input border border-border rounded-lg text-foreground"
              >
                <option value="">Choose a character</option>
                {candidates.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </div>

            <div className="space-y-1">
              <label className="text-[10px] uppercase tracking-wider text-muted-foreground">Position</label>
              <Input value={positionTitle} onChange={(e) => setPositionTitle(e.target.value)} placeholder="Server, cashier, office assistant…" className="h-8 text-xs" />
            </div>

            <div className="space-y-1">
              <label className="text-[10px] uppercase tracking-wider text-muted-foreground">Requested workdays</label>
              <div className="flex gap-1 flex-wrap">
                {DAY_LABELS.map((label, index) => (
                  <button
                    key={index}
                    type="button"
                    onClick={() => toggleDay(index)}
                    className={`w-7 h-7 rounded-full text-[10px] font-medium border transition-colors ${days.includes(index) ? "bg-primary text-primary-foreground border-primary" : "bg-card border-border text-muted-foreground hover:border-primary/40"}`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <label className="text-[10px] uppercase tracking-wider text-muted-foreground">Start</label>
                <Input type="time" value={startTime} onChange={(e) => setStartTime(e.target.value)} className="h-8 text-xs" />
              </div>
              <div className="space-y-1">
                <label className="text-[10px] uppercase tracking-wider text-muted-foreground">End</label>
                <Input type="time" value={endTime} onChange={(e) => setEndTime(e.target.value)} className="h-8 text-xs" />
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-[10px] uppercase tracking-wider text-muted-foreground">Anything for the owner (optional)</label>
              <Textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} className="text-xs resize-none" placeholder="Experience, availability…" />
            </div>

            {error && <p className="text-[11px] text-destructive">{error}</p>}
          </>
        )}

        <div className="flex justify-end gap-2 pt-1">
          {submitted || fullyStaffed ? (
            <Button onClick={onClose} className="rounded-xl">Done</Button>
          ) : (
            <>
              <Button variant="ghost" onClick={onClose} className="rounded-xl" disabled={saving}>Cancel</Button>
              <Button onClick={submit} className="rounded-xl" disabled={saving || !characterId}>
                {saving ? "Submitting…" : "Submit application"}
              </Button>
            </>
          )}
        </div>
      </motion.div>
    </div>,
    document.body
  );
}