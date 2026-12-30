import React, { useCallback, useEffect, useState } from "react";
import { ArrowLeft, Film, Loader2, Plus, AlertTriangle } from "lucide-react";
import PersonalVideoCard from "@/components/moments/PersonalVideoCard";
import { listPersonalVideos } from "@/lib/personalVideos";

/**
 * My Memory Montages — the account's own saved montages, newest first.
 *
 * It reads the same saved records as DiGi TV → Personal Videos: one video, two places. Nothing
 * here is time-limited, so a montage made from November photographs is still here next year.
 */
export default function MyMemoryMontages({ onBack, onCreate }) {
  const [videos, setVideos] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const list = await listPersonalVideos();
      setVideos(list || []);
    } catch (_) {
      setError("Your saved montages could not be loaded.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  return (
    <div className="min-h-screen bg-background pb-28">
      <div className="sticky top-0 z-40 bg-background/90 backdrop-blur-xl border-b border-border px-4 py-3 flex items-center gap-3">
        <button onClick={onBack} className="p-2 -ml-2 min-h-11 min-w-11 text-muted-foreground hover:text-foreground" aria-label="Back">
          <ArrowLeft className="w-5 h-5" />
        </button>
        <div className="flex-1 min-w-0">
          <h1 className="text-sm font-bold text-foreground">My Memory Montages</h1>
          <p className="text-xs text-muted-foreground">
            {loading ? "Loading…" : `${videos.length} saved video${videos.length === 1 ? "" : "s"}`}
          </p>
        </div>
        {onCreate && (
          <button
            onClick={onCreate}
            className="flex items-center gap-1 px-3 min-h-11 rounded-xl bg-primary text-primary-foreground text-xs font-semibold"
          >
            <Plus className="w-3.5 h-3.5" /> Create
          </button>
        )}
      </div>

      <div className="px-4 py-4 space-y-3 max-w-2xl mx-auto">
        {loading && (
          <div className="flex items-center justify-center py-10">
            <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" />
          </div>
        )}

        {error && (
          <div className="rounded-xl border border-destructive/40 bg-destructive/5 p-3 text-xs text-destructive flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 flex-shrink-0" /> {error}
          </div>
        )}

        {!loading && !error && videos.length === 0 && (
          <div className="rounded-2xl border border-border bg-card p-8 text-center space-y-2">
            <Film className="w-8 h-8 text-muted-foreground mx-auto" />
            <p className="text-sm font-medium text-foreground">No saved montages yet</p>
            <p className="text-xs text-muted-foreground">
              Every montage you finish is saved here automatically, and in DiGi TV → Personal Videos.
            </p>
            {onCreate && (
              <button
                onClick={onCreate}
                className="mt-2 px-4 min-h-11 rounded-xl bg-primary text-primary-foreground text-xs font-semibold"
              >
                Create a Memory Montage
              </button>
            )}
          </div>
        )}

        {videos.map((video) => (
          <PersonalVideoCard key={video.id} video={video} onChanged={load} />
        ))}
      </div>
    </div>
  );
}