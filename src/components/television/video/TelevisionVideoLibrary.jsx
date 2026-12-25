import React, { useMemo, useState } from "react";
import { Play, Pencil, Trash2, Eye, EyeOff, Film, Loader2, AlertTriangle } from "lucide-react";
import { VIDEO_CATEGORIES, videoTypeLabel, categoryForVideoType } from "@/lib/televisionVideoCategories";

/**
 * TelevisionVideoLibrary — the uploaded videos on Digi TV.
 *
 * Videos sit in the same guide as the generated programming: they are grouped by the category
 * their type puts them in, and a music video is always in Entertainment. Playing one plays the
 * file that was uploaded.
 *
 * An administrator also sees their own unpublished drafts here, and can edit, publish or
 * remove any video. A video whose contents could not be examined is marked as such rather than
 * presented as understood.
 */

function durationLabel(seconds) {
  const total = Math.round(Number(seconds) || 0);
  if (!total) return "";
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

function VideoTile({ video, isAdmin, onPlay, onEdit, onDelete, onTogglePublish, onRetryAnalysis }) {
  const status = video.analysis?.status || "none";
  const analysing = status === "analyzing";
  const needsExamining = status === "failed" || status === "none";
  return (
    <div className="relative overflow-hidden rounded-xl border border-border bg-card">
      <button onClick={() => onPlay(video)} className="block w-full text-left">
        <div className="relative aspect-video bg-black">
          {video.thumbnail_url ? (
            <img src={video.thumbnail_url} alt="" className="w-full h-full object-cover" />
          ) : (
            <div className="w-full h-full flex items-center justify-center">
              <Film className="w-6 h-6 text-white/30" />
            </div>
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/20 to-transparent" />
          <div className="absolute inset-0 flex items-center justify-center">
            <span className="w-9 h-9 rounded-full bg-black/55 flex items-center justify-center">
              <Play className="w-4 h-4 text-white" />
            </span>
          </div>
          {durationLabel(video.duration_seconds) && (
            <span className="absolute bottom-1.5 right-1.5 px-1.5 py-0.5 rounded bg-black/70 text-[11px] text-white/85">
              {durationLabel(video.duration_seconds)}
            </span>
          )}
          {!video.is_published && (
            <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded bg-amber-500/85 text-[11px] font-semibold text-black">
              Draft
            </span>
          )}
        </div>
        <div className="px-2.5 py-2">
          <p className="text-sm font-semibold text-foreground leading-tight line-clamp-1">{video.title}</p>
          <p className="text-xs text-muted-foreground line-clamp-1">
            {videoTypeLabel(video.video_type)}
            {video.performing_artist ? ` · ${video.performing_artist}` : ""}
          </p>
          {analysing && (
            <p className="mt-1 flex items-center gap-1 text-[11px] text-primary">
              <Loader2 className="w-3 h-3 animate-spin" /> Examining…
            </p>
          )}
          {status === "failed" && (
            <p className="mt-1 flex items-center gap-1 text-[11px] text-amber-400">
              <AlertTriangle className="w-3 h-3" /> Examination failed
            </p>
          )}
        </div>
      </button>

      {isAdmin && (
        <div className="flex items-center justify-end gap-1 px-2 pb-2">
          {needsExamining && onRetryAnalysis && (
            <button onClick={() => onRetryAnalysis(video)} aria-label="Examine this video"
              className="px-2 min-h-11 rounded-lg bg-secondary text-xs text-primary hover:text-foreground">
              Examine
            </button>
          )}
          <button onClick={() => onTogglePublish(video)} aria-label={video.is_published ? "Unpublish" : "Publish"}
            className="p-2 min-h-11 min-w-11 flex items-center justify-center rounded-lg bg-secondary text-muted-foreground hover:text-foreground">
            {video.is_published ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
          </button>
          <button onClick={() => onEdit(video)} aria-label="Edit video"
            className="p-2 min-h-11 min-w-11 flex items-center justify-center rounded-lg bg-secondary text-muted-foreground hover:text-foreground">
            <Pencil className="w-3.5 h-3.5" />
          </button>
          <button onClick={() => onDelete(video)} aria-label="Remove video"
            className="p-2 min-h-11 min-w-11 flex items-center justify-center rounded-lg bg-secondary text-muted-foreground hover:text-destructive">
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}

export default function TelevisionVideoLibrary({ videos = [], isAdmin, onPlay, onEdit, onDelete, onTogglePublish, onRetryAnalysis }) {
  const [category, setCategory] = useState("all");

  const present = useMemo(() => {
    const set = new Set(videos.map((video) => video.category || categoryForVideoType(video.video_type)));
    return VIDEO_CATEGORIES.filter((entry) => set.has(entry.value));
  }, [videos]);

  const shown = useMemo(
    () => (category === "all"
      ? videos
      : videos.filter((video) => (video.category || categoryForVideoType(video.video_type)) === category)),
    [videos, category],
  );

  if (videos.length === 0) return null;

  return (
    <div className="space-y-2">
      <p className="text-xs font-semibold text-foreground">Videos on Digi TV</p>

      <div className="flex gap-1.5 overflow-x-auto scrollbar-hide pb-0.5">
        <button onClick={() => setCategory("all")}
          className={`px-2.5 py-1.5 rounded-lg text-xs whitespace-nowrap border ${category === "all" ? "bg-primary/15 border-primary text-foreground" : "bg-secondary border-border text-muted-foreground"}`}>
          All
        </button>
        {present.map((entry) => (
          <button key={entry.value} onClick={() => setCategory(entry.value)}
            className={`px-2.5 py-1.5 rounded-lg text-xs whitespace-nowrap border ${category === entry.value ? "bg-primary/15 border-primary text-foreground" : "bg-secondary border-border text-muted-foreground"}`}>
            {entry.label}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-2 gap-2">
        {shown.map((video) => (
          <VideoTile key={video.id} video={video} isAdmin={isAdmin}
            onPlay={onPlay} onEdit={onEdit} onDelete={onDelete} onTogglePublish={onTogglePublish}
            onRetryAnalysis={onRetryAnalysis} />
        ))}
      </div>
    </div>
  );
}