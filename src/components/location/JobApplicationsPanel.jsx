import React, { useEffect, useState } from "react";
import { ClipboardList, Check, X, Clock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { base44 } from "@/api/base44Client";
import JobApplicationsReviewModal from "@/components/scene/JobApplicationsReviewModal";
import { shiftLabel } from "@/lib/jobApplications";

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
 * JobApplicationsPanel — the owner's applications for one business, on the Location page.
 *
 * It reads the same JobApplication records Scenes reads. Responding here is the same
 * decision as responding there; nothing is copied and no second application is created.
 * Pass a workplaceId for one business inside a property, or omit it for every business
 * at this location (each row still names its own workspace).
 */
export default function JobApplicationsPanel({ locationId, workplaceId = undefined, title = "Employment Applications" }) {
  const [applications, setApplications] = useState([]);
  const [loading, setLoading] = useState(false);
  const [reviewOpen, setReviewOpen] = useState(false);

  const load = async () => {
    if (!locationId) return;
    setLoading(true);
    try {
      const query = { location_id: locationId };
      if (workplaceId !== undefined && workplaceId !== null) query.workplace_id = workplaceId;
      const list = await base44.entities.JobApplication.filter(query, { sort: "-submitted_at", limit: 100 });
      setApplications(list?.items || list || []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, [locationId, workplaceId]);

  const pending = applications.filter((a) => a.status === "pending");
  const decided = applications.filter((a) => a.status !== "pending").slice(0, 6);

  return (
    <div className="space-y-2 rounded-lg border border-border bg-card/60 p-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <ClipboardList className="w-3.5 h-3.5 text-primary" />
          <span className="text-xs font-semibold text-foreground">{title}</span>
          {pending.length > 0 && (
            <span className="text-[9px] px-1.5 py-0.5 rounded-full bg-amber-500/15 text-amber-500 border border-amber-500/30">
              {pending.length} pending
            </span>
          )}
        </div>
        <Button size="sm" variant="outline" className="h-7 text-[10px] rounded-lg" onClick={() => setReviewOpen(true)}>
          Review
        </Button>
      </div>

      {loading ? (
        <p className="text-[11px] text-muted-foreground">Loading…</p>
      ) : applications.length === 0 ? (
        <p className="text-[11px] text-muted-foreground">No applications yet.</p>
      ) : (
        <div className="space-y-1">
          {[...pending, ...decided].map((app) => (
            <div key={app.id} className="flex items-center gap-2 rounded-lg border border-border bg-secondary/60 px-2 py-1.5">
              <div className="min-w-0 flex-1">
                <p className="text-[11px] text-foreground truncate">
                  {app.applicant_name}
                  {app.workplace_name ? <span className="text-muted-foreground/70"> · {app.workplace_name}</span> : null}
                </p>
                <p className="text-[9px] text-muted-foreground truncate">
                  {app.position_title || "No position stated"} · {shiftLabel(app.requested_days, app.requested_start_time, app.requested_end_time)}
                </p>
              </div>
              <span className={`text-[9px] px-1.5 py-0.5 rounded-full border ${STATUS_STYLE[app.status] || STATUS_STYLE.pending}`}>
                {app.status === "pending" ? <span className="inline-flex items-center gap-0.5"><Clock className="w-2.5 h-2.5" />pending</span>
                  : app.status === "accepted" ? <span className="inline-flex items-center gap-0.5"><Check className="w-2.5 h-2.5" />hired</span>
                    : <span className="inline-flex items-center gap-0.5"><X className="w-2.5 h-2.5" />not hired</span>}
              </span>
              <span className="text-[9px] text-muted-foreground/60 flex-shrink-0">{etDate(app.submitted_at)}</span>
            </div>
          ))}
        </div>
      )}

      <JobApplicationsReviewModal
        open={reviewOpen}
        locationId={locationId}
        workplaceId={workplaceId}
        businessName={title}
        onClose={() => setReviewOpen(false)}
        onChanged={() => load()}
      />
    </div>
  );
}