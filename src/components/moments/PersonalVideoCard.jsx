import React, { useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Play, Pencil, Download, Trash2, Check, X, Loader2, Film, CalendarDays, Clock } from "lucide-react";
import TelevisionVideoPlayer from "@/components/television/video/TelevisionVideoPlayer";
import DeletePersonalVideoModal from "@/components/moments/DeletePersonalVideoModal";
import { readableDate, durationLabel, renamePersonalVideo, downloadPersonalVideo, deletePersonalVideo } from "@/lib/personalVideos";

/**
 * One saved Memory Montage. The same card is used in My Memory Montages and in DiGi TV →
 * Personal Videos, because both places show the same saved video: renaming or deleting here
 * changes the one record they both read.
 */
export default function PersonalVideoCard({ video, onChanged }) {
  const [playing, setPlaying] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [draft, setDraft] = useState(video?.title || "");
  const [saving, setSaving] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState(null);

  const saveTitle = async () => {
    const clean = draft.trim();
    if (!clean || clean === video.title) { setRenaming(false); setDraft(video.title); return; }
    setSaving(true);
    setError(null);
    try {
      await renamePersonalVideo(video, clean);
      setRenaming(false);
      onChanged?.();
    } catch (_) {
      setError("That name could not be saved.");
    } finally {
      setSaving(false);
    }
  };

  const saveToDevice = async () => {
    setDownloading(true);
    setError(null);
    try {
      await downloadPersonalVideo(video);
    } catch (_) {
      setError("This video could not be downloaded.");
    } finally {
      setDownloading(false);
    }
  };

  const remove = async () => {
    setDeleting(true);
    try {
      await deletePersonalVideo(video);
      setConfirmingDelete(false);
      onChanged?.();
    } catch (_) {
      setError("That video could not be deleted.");
      setDeleting(false);
    }
  };

  return (
    <div className="rounded-2xl border border-border bg-card overflow-hidden">
      <div className="flex gap-3 p-3">
        <button
          onClick={() => setPlaying(true)}
          className="relative w-24 flex-shrink-0 rounded-xl overflow-hidden bg-black"
          style={{ aspectRatio: "9/16" }}
          aria-label={`Play ${video?.title || "memory montage"}`}
        >
          {video?.thumbnail_url
            ? <img src={video.thumbnail_url} alt="" className="w-full h-full object-cover" />
            : <span className="w-full h-full flex items-center justify-center"><Film className="w-5 h-5 text-white/40" /></span>}
          <span className="absolute inset-0 flex items-center justify-center bg-black/25">
            <span className="w-9 h-9 rounded-full bg-black/60 flex items-center justify-center">
              <Play className="w-4 h-4 text-white ml-0.5" />
            </span>
          </span>
        </button>

        <div className="flex-1 min-w-0 space-y-1.5">
          {renaming ? (
            <div className="flex items-center gap-1.5">
              <input
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                maxLength={120}
                autoFocus
                className="flex-1 min-w-0 bg-secondary text-foreground text-sm rounded-lg px-2 py-1.5 outline-none border border-transparent focus:border-primary/50"
              />
              <button
                onClick={saveTitle}
                disabled={saving}
                className="p-1.5 rounded-lg text-primary hover:bg-primary/10 disabled:opacity-50"
                aria-label="Save title"
              >
                {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
              </button>
              <button
                onClick={() => { setRenaming(false); setDraft(video.title); }}
                className="p-1.5 rounded-lg text-muted-foreground hover:bg-secondary"
                aria-label="Cancel rename"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          ) : (
            <p className="text-sm font-semibold text-foreground leading-snug">{video?.title}</p>
          )}

          <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-muted-foreground">
            {video?.source_month_label && (
              <span className="flex items-center gap-1"><CalendarDays className="w-3 h-3" />{video.source_month_label}</span>
            )}
            {video?.duration_seconds ? (
              <span className="flex items-center gap-1"><Clock className="w-3 h-3" />{durationLabel(video.duration_seconds)}</span>
            ) : null}
            <span>{video?.photo_count || 0} photo{(video?.photo_count || 0) === 1 ? "" : "s"}</span>
          </div>

          <p className="text-[10px] text-muted-foreground/60">
            Created {readableDate(video?.assembled_at) || readableDate(video?.created_date)}
          </p>

          {error && <p className="text-[10px] text-destructive">{error}</p>}

          <div className="flex items-center gap-1 pt-0.5">
            <button
              onClick={() => setPlaying(true)}
              className="flex items-center gap-1 px-2 min-h-11 text-[11px] text-primary"
            >
              <Play className="w-3.5 h-3.5" /> Play
            </button>
            <button
              onClick={() => { setRenaming(true); setDraft(video?.title || ""); }}
              className="flex items-center gap-1 px-2 min-h-11 text-[11px] text-muted-foreground hover:text-foreground"
            >
              <Pencil className="w-3.5 h-3.5" /> Rename
            </button>
            <button
              onClick={saveToDevice}
              disabled={downloading}
              className="flex items-center gap-1 px-2 min-h-11 text-[11px] text-muted-foreground hover:text-foreground disabled:opacity-50"
            >
              {downloading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
              Save
            </button>
            <button
              onClick={() => setConfirmingDelete(true)}
              className="flex items-center gap-1 px-2 min-h-11 text-[11px] text-muted-foreground hover:text-destructive ml-auto"
              aria-label="Delete video"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      <AnimatePresence>
        {playing && (
          <div className="fixed inset-0 z-[60] bg-black/90 flex flex-col" onClick={() => setPlaying(false)}>
            <div className="flex items-center justify-between px-3 py-2.5 border-b border-white/10">
              <p className="text-sm text-white truncate">{video?.title}</p>
              <button onClick={() => setPlaying(false)} className="p-2 min-h-11 min-w-11 text-white/70" aria-label="Close video">
                <X className="w-5 h-5" />
              </button>
            </div>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              className="flex-1 min-h-0 flex items-center justify-center"
              onClick={(event) => event.stopPropagation()}
            >
              <div className="w-full max-w-md" style={{ maxHeight: "82vh" }}>
                <TelevisionVideoPlayer video={video} onClose={() => setPlaying(false)} />
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {confirmingDelete && (
          <DeletePersonalVideoModal
            title={video?.title}
            deleting={deleting}
            onCancel={() => setConfirmingDelete(false)}
            onConfirm={remove}
          />
        )}
      </AnimatePresence>
    </div>
  );
}