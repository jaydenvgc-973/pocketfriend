import React, { useCallback, useEffect, useState } from "react";
import { Film, Loader2, AlertTriangle } from "lucide-react";
import PersonalVideoCard from "@/components/moments/PersonalVideoCard";
import { listPersonalVideosPage } from "@/lib/personalVideos";

/**
 * DiGi TV → Personal Videos.
 *
 * The account's own saved montages, inside the television experience. These are not
 * programming: they are never scheduled, never broadcast and never shown to another account.
 * The cards are the same ones My Memory Montages uses, reading the same saved videos.
 *
 * The list is read a page at a time, so a large library stays reachable without loading all of
 * it at once — and a failed read is reported as a failure, never shown as an empty library.
 */
export default function PersonalVideosLibrary() {
  const [videos, setVideos] = useState([]);
  const [cursor, setCursor] = useState(null);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState(null);

  const loadFirstPage = useCallback(async () => {
    setError(null);
    try {
      const page = await listPersonalVideosPage({ limit: 20 });
      setVideos(page.items);
      setCursor(page.nextCursor);
      setHasMore(page.hasMore);
    } catch (_) {
      setError("Your personal videos could not be loaded.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { loadFirstPage(); }, [loadFirstPage]);

  const loadMore = async () => {
    if (!hasMore || loadingMore) return;
    setLoadingMore(true);
    try {
      const page = await listPersonalVideosPage({ limit: 20, cursor });
      setVideos((current) => {
        const seen = new Set(current.map((video) => video.id));
        return [...current, ...page.items.filter((video) => !seen.has(video.id))];
      });
      setCursor(page.nextCursor);
      setHasMore(page.hasMore);
    } catch (_) {
      setError("More of your personal videos could not be loaded.");
    } finally {
      setLoadingMore(false);
    }
  };

  return (
    <section className="space-y-2">
      <div className="flex items-center gap-2 px-1">
        <Film className="w-4 h-4 text-primary" />
        <h2 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Personal Videos</h2>
        <span className="text-[10px] text-muted-foreground/60 ml-auto">
          {loading ? "" : `${videos.length}${hasMore ? "+" : ""} video${videos.length === 1 && !hasMore ? "" : "s"}`}
        </span>
      </div>

      {error && (
        <div className="rounded-xl border border-destructive/40 bg-destructive/5 px-3 py-2 text-[11px] text-destructive flex items-start gap-2">
          <AlertTriangle className="w-3.5 h-3.5 flex-shrink-0 mt-0.5" /> {error}
        </div>
      )}

      {loading ? (
        <div className="flex items-center justify-center py-6">
          <Loader2 className="w-4 h-4 animate-spin text-muted-foreground" />
        </div>
      ) : videos.length === 0 && !error ? (
        <div className="rounded-xl border border-border bg-card px-3 py-4 text-center">
          <p className="text-xs font-medium text-foreground">No personal videos yet</p>
          <p className="text-[11px] text-muted-foreground mt-1">
            Memory Montages you finish are saved here automatically. Only you can see them.
          </p>
        </div>
      ) : (
        <div className="space-y-2">
          {videos.map((video) => (
            <PersonalVideoCard key={video.id} video={video} onChanged={loadFirstPage} />
          ))}
          {hasMore && (
            <button
              onClick={loadMore}
              disabled={loadingMore}
              className="w-full min-h-11 rounded-xl border border-border text-xs text-muted-foreground hover:text-foreground transition-colors flex items-center justify-center gap-2 disabled:opacity-50"
            >
              {loadingMore && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              {loadingMore ? "Loading more…" : "Load more videos"}
            </button>
          )}
        </div>
      )}
    </section>
  );
}