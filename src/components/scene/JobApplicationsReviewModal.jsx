import React, { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { motion } from "framer-motion";
import { ClipboardList, Check, X, AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { resolveAvatar } from "@/lib/avatarRegistry";

/** The applicant's own avatar, from the account that owns them. */
const applicantAvatar = (app) => resolveAvatar({
  id: app?.applicant_character_id,
  name: app?.applicant_name,
  avatar_url: app?.applicant_avatar_url,
});
import { base44 } from "@/api/base44Client";
import { DAY_LABELS, formatTime, shiftLabel } from "@/lib/jobApplications";

function etDate(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", year: "numeric" });
}

/**
 * JobApplicationsReviewModal — the hiring owner's review of one business's applications.
 *
 * The same pending records the Location page reads: responding here and responding there
 * is the same decision on the same application, never a second one. Accepting completes
 * the existing employment assignment; it never exceeds six employees.
 */
export default function JobApplicationsReviewModal({ open, locationId = null, workplaceId = null, businessName = "", ownerEmail = null, onClose, onChanged }) {
  const [applications, setApplications] = useState([]);
  const [loading, setLoading] = useState(false);
  const [selectedId, setSelectedId] = useState(null);
  const [jobTitle, setJobTitle] = useState("");
  const [days, setDays] = useState([]);
  const [startTime, setStartTime] = useState("09:00");
  const [endTime, setEndTime] = useState("17:00");
  const [payRate, setPayRate] = useState("15");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const load = async () => {
    if (!locationId && !ownerEmail) return;
    setLoading(true);
    try {
      // No workplaceId means every pending application at this location, each still
      // labeled with the business it belongs to. An ownerEmail instead gathers every
      // pending application this account hires for — the same records, from the homepage.
      const query = ownerEmail
        ? { owner_email: ownerEmail, status: "pending" }
        : { location_id: locationId, status: "pending" };
      if (!ownerEmail && workplaceId !== undefined && workplaceId !== null) query.workplace_id = workplaceId;
      const list = await base44.entities.JobApplication.filter(query, { sort: "-submitted_at", limit: 50 });
      setApplications(list?.items || list || []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { if (open) { setSelectedId(null); setError(""); load(); } }, [open, locationId, workplaceId, ownerEmail]);

  if (!open) return null;

  const selected = applications.find((a) => a.id === selectedId) || null;

  const choose = (app) => {
    setSelectedId(app.id);
    setJobTitle(app.position_title || "");
    setDays(app.requested_days || []);
    setStartTime(app.requested_start_time || "09:00");
    setEndTime(app.requested_end_time || "17:00");
    setPayRate(String(app.approved_pay_rate ?? 15));
    setError("");
  };

  const respond = async (decision) => {
    if (!selected) return;
    setSaving(true);
    setError("");
    try {
      const res = await base44.functions.invoke("reviewJobApplication", {
        applicationId: selected.id,
        decision,
        approved: decision === "accept"
          ? { job_title: jobTitle, days, start_time: startTime, end_time: endTime, pay_rate: Number(payRate) || 0 }
          : {},
      });
      const data = res?.data || res;
      if (data?.fully_staffed) {
        setError("This location is fully staffed. No more employment applications are being accepted.");
        return;
      }
      if (data?.error) { setError(data.error); return; }
      setSelectedId(null);
      await load();
      onChanged?.(data);
    } catch (err) {
      setError(err?.message || "Could not respond to this application.");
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
            <ClipboardList className="w-4 h-4 text-primary" />
          </div>
          <div className="min-w-0">
            <p className="text-sm font-bold text-foreground truncate">Job Applications</p>
            <p className="text-[11px] text-muted-foreground truncate">{businessName}</p>
          </div>
        </div>

        {loading ? (
          <p className="text-xs text-muted-foreground py-3">Loading applications…</p>
        ) : applications.length === 0 ? (
          <p className="text-xs text-muted-foreground py-3">No pending applications here.</p>
        ) : (
          <div className="space-y-1.5">
            {applications.map((app) => (
              <button
                key={app.id}
                onClick={() => choose(app)}
                className={`w-full text-left rounded-xl border p-2 transition-colors ${selectedId === app.id ? "border-primary/50 bg-primary/10" : "border-border bg-secondary hover:border-primary/30"}`}
              >
                <div className="flex items-center gap-2">
                  {applicantAvatar(app)
                    ? <img src={applicantAvatar(app)} alt={app.applicant_name} className="w-7 h-7 rounded-full object-cover" />
                    : <div className="w-7 h-7 rounded-full bg-muted flex items-center justify-center text-[10px] text-muted-foreground">{app.applicant_name?.[0] || "?"}</div>}
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-semibold text-foreground truncate">{app.applicant_name}</p>
                    <p className="text-[10px] text-muted-foreground truncate">
                      {app.position_title || "No position stated"} · {shiftLabel(app.requested_days, app.requested_start_time, app.requested_end_time)}
                    </p>
                    {(app.workplace_name || app.location_name) && (
                      <p className="text-[9px] text-muted-foreground/70 truncate">
                        {app.workplace_name || app.location_name}
                      </p>
                    )}
                  </div>
                  <span className="text-[9px] text-muted-foreground/70 flex-shrink-0">{etDate(app.submitted_at)}</span>
                </div>
                {app.note ? <p className="text-[10px] text-muted-foreground mt-1 leading-relaxed">{app.note}</p> : null}
              </button>
            ))}
          </div>
        )}

        {selected && (
          <div className="rounded-xl border border-border p-2.5 space-y-2">
            <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Approve {selected.applicant_name}'s employment</p>
            <div className="grid grid-cols-2 gap-2">
              <Input value={jobTitle} onChange={(e) => setJobTitle(e.target.value)} placeholder="Position" className="h-8 text-xs" />
              <Input type="number" value={payRate} onChange={(e) => setPayRate(e.target.value)} placeholder="Rate" className="h-8 text-xs" />
            </div>
            <div className="flex gap-1 flex-wrap">
              {DAY_LABELS.map((label, index) => (
                <button
                  key={index}
                  type="button"
                  onClick={() => setDays((prev) => (prev.includes(index) ? prev.filter((d) => d !== index) : [...prev, index].sort()))}
                  className={`w-6 h-6 rounded-full text-[9px] font-medium border transition-colors ${days.includes(index) ? "bg-primary text-primary-foreground border-primary" : "bg-card border-border text-muted-foreground"}`}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Input type="time" value={startTime} onChange={(e) => setStartTime(e.target.value)} className="h-8 text-xs" />
              <Input type="time" value={endTime} onChange={(e) => setEndTime(e.target.value)} className="h-8 text-xs" />
            </div>
            <p className="text-[10px] text-muted-foreground">Shift: {formatTime(startTime)} – {formatTime(endTime)}</p>
            <div className="flex gap-2">
              <Button onClick={() => respond("accept")} disabled={saving} className="flex-1 rounded-xl h-8 text-xs">
                <Check className="w-3.5 h-3.5" /> Accept
              </Button>
              <Button onClick={() => respond("reject")} disabled={saving} variant="destructive" className="flex-1 rounded-xl h-8 text-xs">
                <X className="w-3.5 h-3.5" /> Reject
              </Button>
            </div>
          </div>
        )}

        {error && (
          <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-2 flex gap-2">
            <AlertTriangle className="w-3.5 h-3.5 text-amber-500 flex-shrink-0 mt-0.5" />
            <p className="text-[11px] text-foreground leading-relaxed">{error}</p>
          </div>
        )}

        <div className="flex justify-end">
          <Button variant="ghost" onClick={onClose} className="rounded-xl">Close</Button>
        </div>
      </motion.div>
    </div>,
    document.body
  );
}