import { Briefcase, MapPin } from "lucide-react";

/**
 * WorkHistorySection
 *
 * Two distinct kinds of information, kept apart from the systems that own the real thing:
 *
 *  - WORK HISTORY is the professional background entered during character creation. It is a
 *    résumé entry. It is never an in-world job: employment, its workplace, its schedule and its
 *    income belong to the employment assignment and hiring pathways, and are shown by the
 *    character's own job block.
 *  - PLACE OF ORIGIN is where the character comes from. It is never a residence: the actual
 *    residence is the character's Home Location and its assigned unit.
 *
 * Nothing here is derived from employment, and nothing here assigns either.
 */
export default function WorkHistorySection({ character }) {
  if (!character) return null;

  const history = character.work_details?.history || null;
  const origin = [character.city, character.state].filter(Boolean).join(", ");

  const hasHistory = !!(history && (history.job_title || history.workplace_type || history.work_environment));
  if (!hasHistory && !origin) return null;

  return (
    <div className="space-y-3">
      {hasHistory && (
        <div className="rounded-xl border border-border bg-card p-3">
          <div className="flex items-center gap-1.5 mb-1">
            <Briefcase className="w-3.5 h-3.5 text-muted-foreground" />
            <p className="text-[10px] font-semibold uppercase tracking-widest text-muted-foreground">
              Work History
            </p>
          </div>
          <p className="text-sm text-foreground">
            {[history.job_title, history.workplace_type].filter(Boolean).join(" · ") || "Background"}
          </p>
          {history.work_environment && (
            <p className="text-xs text-muted-foreground mt-1 leading-relaxed">{history.work_environment}</p>
          )}
          <p className="text-[10px] text-muted-foreground/70 mt-2">
            Professional background. Not an in-world job or income.
          </p>
        </div>
      )}

      {origin && (
        <div className="rounded-xl border border-border bg-card p-3">
          <div className="flex items-center gap-1.5 mb-1">
            <MapPin className="w-3.5 h-3.5 text-muted-foreground" />
            <p className="text-[10px] font-semibold uppercase tracking-widest text-muted-foreground">
              Place of Origin
            </p>
          </div>
          <p className="text-sm text-foreground">{origin}</p>
          <p className="text-[10px] text-muted-foreground/70 mt-2">
            Where they come from. Not their residence in DigiSideLife.
          </p>
        </div>
      )}
    </div>
  );
}