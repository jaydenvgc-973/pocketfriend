import React, { useEffect, useState } from "react";
import { ClipboardList, Check, X, Clock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { base44 } from "@/api/base44Client";
import JobApplicationsReviewModal from "@/components/scene/JobApplicationsReviewModal";

function etDate(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric" });
}

const STATUS_STYLE = {
  pending: "bg-amber-500/10 text-amber-500 border-amber-500/30",
  accepted: "bg-emerald-500/10 text-emerald-500 border-emerald-500/30",
  rejected: "bg-destructive/10 text-destructive border-destructive/30",
};

/**
 * OwnerJobApplications — the employment applications this account hires for, on its homepage.
 *
 * It reads and decides the SAME JobApplication records the Location page and Scenes read.
 * Accepting here runs the existing approval (reviewJobApplication), so a decision made here
 * is immediately the decision shown there, and a decision made there appears here through
 * the live subscription. No second application, no second employment record.
 */
export default function OwnerJobApplications({ ownerEmail }) {
  const [applications, setApplications] = useState([]);
  const [loading, setLoading] = useState(true);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [error, setError] = useState("");

  const load = async () => {
    if (!ownerEmail) return;
    try {
      const list = await base44.entities.JobApplication.filter(
        { owner_email: ownerEmail },
        { sort: "-submitted_at", limit: 100 }
      );
      setApplications(list?.items || list || []);
      setError("");
    } catch (err) {
      setError(err?.message || "Applications could not load.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, [ownerEmail]);

  // A decision taken in the location interface arrives here without a refresh.
  useEffect(() => {
    if (!ownerEmail) return undefined;
    const unsubscribe = base44.entities.JobApplication.subscribe((event) => {
      const record = event?.data;
      if (!record || record.owner_email !== ownerEmail) return;
      if (event.type === "delete") {
        setApplications((prev) => prev.filter((a) => a.id !== record.id));
        return;
      }
      setApplications((prev) => {
        const index = prev.findIndex((a) => a.id === record.id);
        if (index === -1) return [record, ...prev];
        return prev.map((a) => (a.id === record.id ? record : a));
      });
    });
    return unsubscribe;
  }, [ownerEmail]);

  // The actionable list holds only applications still awaiting a final decision. A decided
  // application (hired, accepted, rejected, or expired) leaves this list immediately; the
  // record and its employment history are never deleted, and the Location page still keeps
  // the full history. "Callback" style intermediate statuses stay actionable by this rule.
  const isActionable = (a) => !a.decision_reason && !["accepted", "rejected"].includes(a.status);
  const pending = applications.filter(isActionable);

  // Nothing awaiting a decision: the section stays out of the way entirely.
  if (!loading && pending.length === 0 && !error) return null;

  return (
    <div className="rounded-xl border border-border bg-card p-3 space-y-2">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <ClipboardList className="w-3.5 h-3.5 text-primary flex-shrink-0" />
          <span className="text-xs font-semibold text-foreground truncate">Job Applications</span>
          {pending.length > 0 && (
            <span className="text-[9px] px-1.5 py-0.5 rounded-full bg-amber-500/15 text-amber-500 border border-amber-500/30 flex-shrink-0">
              {pending.length} pending
            </span>
          )}
        </div>
        {pending.length > 0 && (
          <Button size="sm" variant="outline" className="h-7 text-[10px] rounded-lg flex-shrink-0" onClick={() => setReviewOpen(true)}>
            Review
          </Button>
        )}
      </div>

      {loading ? (
        <p className="text-[11px] text-muted-foreground">Loading…</p>
      ) : error ? (
        <div className="flex items-center gap-2">
          <p className="text-[11px] text-muted-foreground flex-1">{error}</p>
          <Button size="sm" variant="outline" className="h-7 text-[10px] rounded-lg" onClick={load}>Try again</Button>
        </div>
      ) : (
        <div className="space-y-1">
          {pending.map((app) => (
            <div key={app.id} className="flex items-center gap-2 rounded-lg border border-border bg-secondary/60 px-2 py-1.5">
              <div className="min-w-0 flex-1">
                <p className="text-[11px] text-foreground truncate">{app.applicant_name}</p>
                <p className="text-[9px] text-muted-foreground truncate">
                  {app.position_title || "No position stated"}
                  {app.workplace_name || app.location_name ? ` · ${app.workplace_name || app.location_name}` : ""}
                </p>
              </div>
              <span className={`text-[9px] px-1.5 py-0.5 rounded-full border flex-shrink-0 ${STATUS_STYLE[app.status] || STATUS_STYLE.pending}`}>
                {app.status === "pending"
                  ? <span className="inline-flex items-center gap-0.5"><Clock className="w-2.5 h-2.5" />pending</span>
                  : app.status === "accepted"
                    ? <span className="inline-flex items-center gap-0.5"><Check className="w-2.5 h-2.5" />hired</span>
                    : <span className="inline-flex items-center gap-0.5"><X className="w-2.5 h-2.5" />not hired</span>}
              </span>
              <span className="text-[9px] text-muted-foreground/60 flex-shrink-0">{etDate(app.submitted_at)}</span>
            </div>
          ))}
        </div>
      )}

      <JobApplicationsReviewModal
        open={reviewOpen}
        ownerEmail={ownerEmail}
        businessName="Your businesses"
        onClose={() => setReviewOpen(false)}
        onChanged={() => load()}
      />
    </div>
  );
}