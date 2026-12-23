import React, { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { base44 } from "@/api/base44Client";
import { ArrowLeft, Tv, Loader2 } from "lucide-react";
import ProgramGuide from "@/components/television/ProgramGuide";
import TelevisionPlayer from "@/components/television/TelevisionPlayer";

/**
 * Television — the set, opened on its own.
 *
 * The same programs the Watch Party plays, from the same records. Opening a program here
 * changes nothing in the world: it is watched, not performed.
 */
export default function Television() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const requestedProgramId = searchParams.get("program");

  const [me, setMe] = useState(null);
  const [programs, setPrograms] = useState([]);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(null);
  const [active, setActive] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const user = await base44.auth.me().catch(() => null);
      if (cancelled) return;
      setMe(user);
      // The schedule holds this account's own programming plus the community broadcasts
      // shared across accounts, so a completed community event's broadcast is reachable
      // from any account that can see the event.
      const list = user
        ? await base44.entities.TelevisionProgram.filter(
          { $or: [{ owner_email: user.email }, { is_network: true }] },
          "-created_date",
          40
        ).catch(() => [])
        : [];
      if (cancelled) return;
      setPrograms(list);
      if (requestedProgramId) {
        const found = list.find((p) => p.id === requestedProgramId)
          || await base44.entities.TelevisionProgram.get(requestedProgramId).catch(() => null);
        if (!cancelled && found) setActive(found);
      }
      setLoading(false);
    })();
    return () => { cancelled = true; };
  }, [requestedProgramId]);

  const generate = async (kind) => {
    setGenerating(kind);
    setError(null);
    try {
      const response = await base44.functions.invoke("generateTelevisionProgram", { kind });
      const program = response.data?.program;
      if (program) {
        setPrograms((current) => [program, ...current.filter((p) => p.id !== program.id)]);
        setActive(program);
      } else {
        setError(response.data?.error || "That program could not be put on air.");
      }
    } catch (err) {
      setError(err?.response?.data?.error || "That program could not be put on air.");
    }
    setGenerating(null);
  };

  return (
    <div className="min-h-screen bg-background">
      <div className="sticky top-0 z-20 bg-background/85 backdrop-blur-xl border-b border-border px-3 py-2.5 flex items-center gap-2">
        <button onClick={() => navigate(-1)} className="text-muted-foreground hover:text-foreground" title="Back">
          <ArrowLeft className="w-5 h-5" />
        </button>
        <Tv className="w-4 h-4 text-primary" />
        <div className="flex-1 min-w-0">
          <h1 className="text-sm font-bold text-foreground">Television</h1>
          <p className="text-[10px] text-muted-foreground">{me?.email ? "Your schedule" : ""}</p>
        </div>
      </div>

      <div className="p-3 space-y-3 max-w-2xl mx-auto">
        {active && (
          <div className="rounded-2xl overflow-hidden border border-border bg-black">
            <div className="relative aspect-video">
              <TelevisionPlayer program={active} onClose={() => setActive(null)} />
            </div>
            <div className="px-3 py-2 bg-card">
              <p className="text-xs font-semibold text-foreground">{active.title}</p>
              <p className="text-[10px] text-muted-foreground">
                {active.channel}{active.air_date ? ` · ${active.air_date}` : ""}
              </p>
            </div>
          </div>
        )}

        {error && (
          <p className="text-xs text-destructive bg-destructive/10 border border-destructive/30 rounded-lg px-3 py-2">{error}</p>
        )}

        {loading ? (
          <div className="flex items-center justify-center py-10">
            <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" />
          </div>
        ) : (
          <ProgramGuide
            programs={programs}
            generating={generating}
            onGenerate={generate}
            onPlay={setActive}
          />
        )}
      </div>
    </div>
  );
}