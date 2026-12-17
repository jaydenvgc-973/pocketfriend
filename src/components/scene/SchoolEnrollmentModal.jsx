import React, { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { motion } from "framer-motion";
import { GraduationCap, Home, MapPin } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { base44 } from "@/api/base44Client";
import { DAY_LABELS } from "@/lib/jobApplications";

/**
 * SchoolEnrollmentModal — enrollment through the existing education pathway.
 *
 * It collects what enrollCharacterInSchool already needs: the institution, the program,
 * the class days and hours, and whether the student lives on campus. Residential status
 * follows the institution's own type — a high school cannot enroll a residential student,
 * a boarding school always does — and the existing pathway assigns the housing.
 */
/** Which kind of residence an existing unit of this institution is. Never guessed from nothing. */
function residenceKindOf(unit) {
  const text = `${unit?.residence_type || ""} ${unit?.unit_name || ""}`.toLowerCase();
  if (/studio/.test(text)) return "studio";
  if (/dorm|residence hall|student housing|shared room|suite/.test(text)) return "dorm";
  return null;
}

export default function SchoolEnrollmentModal({ open, target, candidates = [], defaultCharacterId = null, onClose, onEnrolled }) {
  const [characterId, setCharacterId] = useState(defaultCharacterId || "");
  const [program, setProgram] = useState("");
  const [residential, setResidential] = useState(false);
  const [residenceKind, setResidenceKind] = useState("dorm");
  const [unitId, setUnitId] = useState("");
  const [units, setUnits] = useState([]);
  const [loadingUnits, setLoadingUnits] = useState(false);
  const [days, setDays] = useState([1, 2, 3, 4, 5]);
  const [startTime, setStartTime] = useState("08:30");
  const [endTime, setEndTime] = useState("15:00");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(null);

  useEffect(() => {
    if (!open) return;
    setCharacterId(defaultCharacterId || candidates[0]?.id || "");
    setProgram(target?.name || "");
    setResidential(target?.forcedResidential === true);
    setResidenceKind("dorm");
    setUnitId("");
    setUnits([]);
    setDays([1, 2, 3, 4, 5]);
    setStartTime("08:30");
    setEndTime("15:00");
    setError("");
    setDone(null);
  }, [open, defaultCharacterId, target?.locationId]);

  // A residential student lives in an actual space of the institution. The institution's
  // own residences are read as they are — nothing is created to make a place to live.
  useEffect(() => {
    if (!open || !target?.locationId || !residential) return undefined;
    let cancelled = false;
    setLoadingUnits(true);
    base44.entities.LocationReference.filter({ id: target.locationId })
      .then((rows) => {
        if (cancelled) return;
        setUnits(Array.isArray(rows?.[0]?.residential_units) ? rows[0].residential_units : []);
      })
      .catch(() => { if (!cancelled) setUnits([]); })
      .finally(() => { if (!cancelled) setLoadingUnits(false); });
    return () => { cancelled = true; };
  }, [open, target?.locationId, residential]);

  if (!open || !target) return null;

  const kindUnits = units.filter((u) => residenceKindOf(u) === residenceKind);
  const residentialBlocked = residential && !loadingUnits && kindUnits.length === 0;
  const residentialNeedsSpace = residential && !residentialBlocked && !unitId;

  const alreadyEnrolled = characterId && target.enrolledCharacterIds.includes(characterId);

  const submit = async () => {
    if (!characterId) { setError("Choose the character enrolling."); return; }
    setSaving(true);
    setError("");
    try {
      const academicSchedule = days.map((day) => ({ day_of_week: day, start_time: startTime, end_time: endTime }));
      const res = await base44.functions.invoke("enrollCharacterInSchool", {
        character_id: characterId,
        enrollment_type: "full_school",
        mode: "in_person",
        location_id: target.locationId,
        course_name: (program || target.name).trim(),
        institution: target.name,
        lives_on_campus: target.offersResidential ? residential : false,
        residential_unit_id: residential ? (unitId || null) : null,
        schedule: { days, start_time: startTime, end_time: endTime },
        academic_schedule: academicSchedule,
      });
      const data = res?.data || res;
      if (data?.error) { setError(data.error); return; }
      setDone(data);
      onEnrolled?.(data);
    } catch (err) {
      setError(err?.message || "Could not complete this enrollment.");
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
            <GraduationCap className="w-4 h-4 text-primary" />
          </div>
          <div className="min-w-0">
            <p className="text-sm font-bold text-foreground truncate">Enroll in School</p>
            <p className="text-[11px] text-muted-foreground truncate">{target.name}</p>
          </div>
        </div>

        {done ? (
          <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3 space-y-1">
            <p className="text-xs font-semibold text-foreground">Enrolled</p>
            <p className="text-[11px] text-muted-foreground leading-relaxed">{done.message || "The enrollment is complete."}</p>
          </div>
        ) : (
          <>
            <div className="space-y-1">
              <label className="text-[10px] uppercase tracking-wider text-muted-foreground">Who is enrolling</label>
              <select
                value={characterId}
                onChange={(e) => setCharacterId(e.target.value)}
                className="w-full text-xs px-2 py-1.5 bg-input border border-border rounded-lg text-foreground"
              >
                <option value="">Choose a character</option>
                {candidates.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
              {alreadyEnrolled && <p className="text-[10px] text-amber-500">This character is already an active student here.</p>}
            </div>

            <div className="space-y-1">
              <label className="text-[10px] uppercase tracking-wider text-muted-foreground">Program or course of study</label>
              <Input value={program} onChange={(e) => setProgram(e.target.value)} placeholder="Program name" className="h-8 text-xs" />
            </div>

            {target.offersResidential && (
              <div className="space-y-1">
                <label className="text-[10px] uppercase tracking-wider text-muted-foreground">Student status</label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={target.forcedResidential}
                    onClick={() => setResidential(false)}
                    className={`flex items-center gap-1.5 rounded-lg border px-2 py-1.5 text-[11px] transition-colors ${!residential ? "border-primary/50 bg-primary/10 text-foreground" : "border-border text-muted-foreground"}`}
                  >
                    <MapPin className="w-3 h-3" /> Non-residential
                  </button>
                  <button
                    type="button"
                    onClick={() => setResidential(true)}
                    className={`flex items-center gap-1.5 rounded-lg border px-2 py-1.5 text-[11px] transition-colors ${residential ? "border-primary/50 bg-primary/10 text-foreground" : "border-border text-muted-foreground"}`}
                  >
                    <Home className="w-3 h-3" /> Residential
                  </button>
                </div>
                <p className="text-[10px] text-muted-foreground">
                  {target.forcedResidential
                    ? "This institution is always residential — students live on campus."
                    : residential
                      ? "Residential students live in the institution's student housing."
                      : "Non-residential students keep their current home."}
                </p>
              </div>
            )}

            {target.offersResidential && residential && (
              <div className="space-y-1">
                <label className="text-[10px] uppercase tracking-wider text-muted-foreground">Where they will live</label>
                <div className="grid grid-cols-2 gap-2">
                  {["dorm", "studio"].map((kind) => (
                    <button
                      key={kind}
                      type="button"
                      onClick={() => { setResidenceKind(kind); setUnitId(""); }}
                      className={`rounded-lg border px-2 py-1.5 text-[11px] capitalize transition-colors ${residenceKind === kind ? "border-primary/50 bg-primary/10 text-foreground" : "border-border text-muted-foreground"}`}
                    >
                      {kind}
                    </button>
                  ))}
                </div>
                {loadingUnits ? (
                  <p className="text-[10px] text-muted-foreground">Loading available spaces…</p>
                ) : residentialBlocked ? (
                  <p className="text-[10px] text-amber-500">
                    No {residenceKind}s are available at this institution. Nothing is created automatically — a residence has to exist here first.
                  </p>
                ) : (
                  <select
                    value={unitId}
                    onChange={(e) => setUnitId(e.target.value)}
                    className="w-full text-xs px-2 py-1.5 bg-input border border-border rounded-lg text-foreground"
                  >
                    <option value="">Choose a {residenceKind}</option>
                    {kindUnits.map((u) => <option key={u.unit_id} value={u.unit_id}>{u.unit_name}</option>)}
                  </select>
                )}
              </div>
            )}

            <div className="space-y-1">
              <label className="text-[10px] uppercase tracking-wider text-muted-foreground">Class days</label>
              <div className="flex gap-1 flex-wrap">
                {DAY_LABELS.map((label, index) => (
                  <button
                    key={index}
                    type="button"
                    onClick={() => setDays((prev) => (prev.includes(index) ? prev.filter((d) => d !== index) : [...prev, index].sort()))}
                    className={`w-7 h-7 rounded-full text-[10px] font-medium border transition-colors ${days.includes(index) ? "bg-primary text-primary-foreground border-primary" : "bg-card border-border text-muted-foreground"}`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <label className="text-[10px] uppercase tracking-wider text-muted-foreground">Class start</label>
                <Input type="time" value={startTime} onChange={(e) => setStartTime(e.target.value)} className="h-8 text-xs" />
              </div>
              <div className="space-y-1">
                <label className="text-[10px] uppercase tracking-wider text-muted-foreground">Class end</label>
                <Input type="time" value={endTime} onChange={(e) => setEndTime(e.target.value)} className="h-8 text-xs" />
              </div>
            </div>

            {error && <p className="text-[11px] text-destructive">{error}</p>}
          </>
        )}

        <div className="flex justify-end gap-2 pt-1">
          {done ? (
            <Button onClick={onClose} className="rounded-xl">Done</Button>
          ) : (
            <>
              <Button variant="ghost" onClick={onClose} className="rounded-xl" disabled={saving}>Cancel</Button>
              <Button onClick={submit} className="rounded-xl" disabled={saving || !characterId || alreadyEnrolled || residentialBlocked || residentialNeedsSpace}>
                {saving ? "Enrolling…" : "Enroll"}
              </Button>
            </>
          )}
        </div>
      </motion.div>
    </div>,
    document.body
  );
}