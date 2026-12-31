/**
 * MemoryReelCreator
 *
 * SOURCE-LOCK ARCHITECTURE:
 * - The reel is built entirely from user-selected Media Grid images.
 * - Image-to-video generation uses the source image as existing_image_urls (source frame).
 * - A ReelGenerationJob entity persists the job state so navigation away does not lose work.
 * - The client-side ReelPlayer renders the final montage from the locked clip_results.
 * - No freeform AI video generation that could invent random people or scenes.
 *
 * ACTIVATION FLOW:
 * Moments → "Create Memory Reel" → inactive start screen → "Start Building Reel"
 * → only then queries the selected month of media → user selects → "Create Vid" → background job
 * → user can navigate away → returns and resumes job → ReelPlayer on completion
 */

import React, { useState, useEffect, useCallback, useRef } from "react";
import { Link } from "react-router-dom";
import { base44 } from "@/api/base44Client";
import { useQuery } from "@tanstack/react-query";
import { motion, AnimatePresence } from "framer-motion";
import {
  ArrowLeft, Film, Play, Download, Send, Trash2, Sparkles, Camera,
  CheckSquare, Square, Zap, AlertTriangle, Loader2, X,
  ChevronDown, ChevronUp, Image, RefreshCw, StopCircle, Edit3
} from "lucide-react";
import ReelPlayer from "@/components/moments/ReelPlayer";
import MyMemoryMontages from "@/components/moments/MyMemoryMontages";
import {
  montageMonthOptions, monthLabel, fetchMontageImages, fetchMontageMemories,
  fetchAvailableMonths, adminMonthOptions,
} from "@/lib/montageMedia";
import { saveCompletedMontage, downloadPersonalVideo } from "@/lib/personalVideos";

// ── STATUS LABELS ─────────────────────────────────────────────────────────────
const STATUS_LABELS = {
  queued:     { label: "Queued",                    pct: 5  },
  preparing:  { label: "Preparing images",          pct: 15 },
  animating:  { label: "Animating selected clips",  pct: 40 },
  assembling: { label: "Assembling your montage",    pct: 80 },
  validating: { label: "Validating selected images", pct: 92 },
  complete:   { label: "Complete",                  pct: 100 },
  failed:     { label: "Failed",                    pct: 100 },
  cancelled:  { label: "Cancelled",                 pct: 0  },
};

const POLL_INTERVAL = 6000; // ms — poll job status every 6s while processing

// ── IMAGE CARD ────────────────────────────────────────────────────────────────
function ImageCard({ item, onToggle, onAnimateToggle, onCaptionChange }) {
  const [showCaption, setShowCaption] = useState(false);

  return (
    <motion.div
      layout
      initial={{ opacity: 0, scale: 0.97 }}
      animate={{ opacity: 1, scale: 1 }}
      className={`rounded-2xl border overflow-hidden transition-all ${
        item.included ? "border-primary/60 bg-primary/5" : "border-border bg-card"
      }`}
    >
      <div className="relative aspect-square">
        <img
          src={item.image_url}
          alt={item.character_name || "Memory"}
          className="w-full h-full object-cover"
          draggable={false}
        />
        <button
          onClick={() => onToggle(item.id)}
          className="absolute top-2 left-2 p-1 rounded-lg bg-black/50 hover:bg-black/70 transition-colors"
        >
          {item.included
            ? <CheckSquare className="w-4 h-4 text-primary" />
            : <Square className="w-4 h-4 text-white/80" />
          }
        </button>
        {item.included && (
          <button
            onClick={() => onAnimateToggle(item.id)}
            title={item.animate ? "Animate: ON — will use image-to-video" : "Static: image will be a photo slide"}
            className={`absolute top-2 right-2 px-2 py-1 rounded-lg text-[10px] font-semibold transition-colors flex items-center gap-1 ${
              item.animate
                ? "bg-primary text-primary-foreground"
                : "bg-black/50 text-white/70 hover:bg-black/70"
            }`}
          >
            <Zap className="w-2.5 h-2.5" />
            {item.animate ? "Animate" : "Static"}
          </button>
        )}
      </div>

      <div className="p-2.5 space-y-1.5">
        <div className="flex items-center gap-1.5">
          {item.avatar_url && (
            <img src={item.avatar_url} alt="" className="w-4 h-4 rounded-full object-cover flex-shrink-0" />
          )}
          <p className="text-xs font-medium text-foreground truncate">{item.character_name || "Unknown"}</p>
          <span className="text-[10px] text-muted-foreground ml-auto flex-shrink-0">{item.date_label}</span>
        </div>

        {item.prompt_preview ? (
          <p className="text-[10px] text-muted-foreground/70 italic line-clamp-2">"{item.prompt_preview}"</p>
        ) : (
          <p className="text-[10px] text-amber-400/70 flex items-center gap-1">
            <AlertTriangle className="w-2.5 h-2.5" /> No prompt — static slide only
          </p>
        )}

        {item.included && (
          <div>
            <button
              onClick={() => setShowCaption(v => !v)}
              className="text-[10px] text-primary/70 hover:text-primary flex items-center gap-1"
            >
              {showCaption ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
              Caption
            </button>
            {showCaption && (
              <input
                type="text"
                value={item.caption || ""}
                onChange={e => onCaptionChange(item.id, e.target.value)}
                placeholder="Add a caption..."
                maxLength={80}
                className="mt-1 w-full bg-secondary text-foreground text-xs rounded-lg px-2 py-1.5 outline-none border border-transparent focus:border-primary/50 placeholder:text-muted-foreground"
              />
            )}
          </div>
        )}
      </div>
    </motion.div>
  );
}

// ── CLIP DEBUG ROW ────────────────────────────────────────────────────────────
// Shows the full per-clip result so you can verify which provider ran and what happened.
function ClipDebugRow({ index, clip }) {
  const [expanded, setExpanded] = useState(false);
  const [showVideo, setShowVideo] = useState(false);

  const isAnimated = clip.clip_type === 'animated';
  const hasFailed = clip.status?.includes('rejected') || clip.status?.includes('failed') || clip.status?.includes('error') || clip.status?.includes('not_configured') || clip.status?.includes('COMFYUI') || clip.status?.includes('WORKFLOW') || clip.status?.includes('EXECUTION') || clip.status?.includes('TIMEOUT');
  const isStatic = clip.clip_type === 'static' || !clip.clip_url;

  const statusColor = isAnimated
    ? 'text-emerald-400 border-emerald-500/30 bg-emerald-500/5'
    : hasFailed
    ? 'text-red-400 border-red-500/30 bg-red-500/5'
    : 'text-muted-foreground border-border bg-secondary/30';

  return (
    <div className={`rounded-xl border px-3 py-2.5 space-y-2 ${statusColor}`}>
      <div className="flex items-center gap-3">
        {/* Thumbnail */}
        <div className="relative flex-shrink-0">
          <img src={clip.image_url} alt="" className="w-10 h-10 rounded-lg object-cover" />
          {isAnimated && (
            <div className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-emerald-500 flex items-center justify-center">
              <Zap className="w-2.5 h-2.5 text-white" />
            </div>
          )}
        </div>

        {/* Summary */}
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <p className="text-xs font-semibold text-foreground">Clip {index + 1}</p>
            <span className={`text-[10px] font-mono px-1.5 py-0.5 rounded ${isAnimated ? 'bg-emerald-500/20 text-emerald-300' : hasFailed ? 'bg-red-500/20 text-red-300' : 'bg-secondary text-muted-foreground'}`}>
              {clip.clip_type || 'static'}
            </span>
            <span className="text-[10px] font-mono text-muted-foreground/60 truncate max-w-[120px]">
              {clip.status || '—'}
            </span>
          </div>
          <p className="text-[10px] text-muted-foreground mt-0.5">
            Provider: <span className="font-mono">{clip.animation_provider || '—'}</span>
            {clip.animate ? ' · requested animate' : ' · static slide'}
          </p>
        </div>

        <button
          onClick={() => setExpanded(v => !v)}
          className="flex-shrink-0 p-1 text-muted-foreground hover:text-foreground"
        >
          {expanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
        </button>
      </div>

      {expanded && (
        <div className="space-y-2 pt-1 border-t border-border/40">
          {/* Provider + status row */}
          <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-[10px]">
            <span className="text-muted-foreground">Provider</span>
            <span className="font-mono text-foreground">{clip.animation_provider || '—'}</span>
            <span className="text-muted-foreground">Clip type</span>
            <span className="font-mono text-foreground">{clip.clip_type || '—'}</span>
            <span className="text-muted-foreground">Status</span>
            <span className="font-mono text-foreground break-all">{clip.status || '—'}</span>
            <span className="text-muted-foreground">Animate flag</span>
            <span className="font-mono text-foreground">{String(!!clip.animate)}</span>
            <span className="text-muted-foreground">Clip URL</span>
            <span className="font-mono text-foreground break-all">{clip.clip_url ? clip.clip_url.slice(-40) : 'null'}</span>
          </div>

          {/* Error text */}
          {clip.error && (
            <div className="rounded-lg bg-red-950/40 border border-red-800/40 px-2 py-2">
              <p className="text-[10px] font-semibold text-red-400 mb-1">Error</p>
              <p className="text-[10px] font-mono text-red-300/80 break-all leading-relaxed">{clip.error}</p>
            </div>
          )}

          {/* Identity validation */}
          {clip.identity_validation && (
            <div className={`rounded-lg border px-2 py-2 ${clip.identity_validation.preserved ? 'border-emerald-800/40 bg-emerald-950/30' : 'border-amber-800/40 bg-amber-950/30'}`}>
              <p className={`text-[10px] font-semibold mb-1 ${clip.identity_validation.preserved ? 'text-emerald-400' : 'text-amber-400'}`}>
                Identity Validation: {clip.identity_validation.preserved ? '✓ Preserved' : '✗ Drifted'} ({clip.identity_validation.confidence})
              </p>
              <p className="text-[10px] text-muted-foreground leading-relaxed">{clip.identity_validation.reason}</p>
            </div>
          )}

          {/* Side-by-side: source vs generated video */}
          {clip.clip_url && (
            <div className="space-y-1.5">
              <button
                onClick={() => setShowVideo(v => !v)}
                className="text-[10px] text-primary hover:underline flex items-center gap-1"
              >
                <Play className="w-3 h-3" />
                {showVideo ? 'Hide' : 'Compare source vs generated video'}
              </button>
              {showVideo && (
                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1">
                    <p className="text-[9px] text-muted-foreground text-center uppercase tracking-wider">Source image</p>
                    <img src={clip.image_url} alt="Source" className="w-full aspect-[9/16] object-cover rounded-lg" />
                  </div>
                  <div className="space-y-1">
                    <p className="text-[9px] text-muted-foreground text-center uppercase tracking-wider">Generated video</p>
                    <video
                      src={clip.clip_url}
                      controls
                      loop
                      playsInline
                      className="w-full aspect-[9/16] object-cover rounded-lg bg-black"
                    />
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ── MAIN PAGE ─────────────────────────────────────────────────────────────────
export default function MemoryReelCreator() {
  const [activated, setActivated] = useState(false);
  const [loading, setLoading] = useState(false);
  const [mediaItems, setMediaItems] = useState([]);
  const [charFilter, setCharFilter] = useState("all");
  const [memories, setMemories] = useState([]);
  const [loadError, setLoadError] = useState(null);

  // The calendar month being created from: the current month or the one before it, and — for an
  // administrator — any month their own Media Gallery holds, back to its first photograph.
  const [monthOptions, setMonthOptions] = useState(() => montageMonthOptions());
  const [monthKey, setMonthKey] = useState(() => montageMonthOptions()[0].key);
  const [loadingMonths, setLoadingMonths] = useState(false);
  const [galleryPage, setGalleryPage] = useState(1);
  const [hasMoreImages, setHasMoreImages] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);

  // Persistent job tracking
  const [activeJob, setActiveJob] = useState(null); // ReelGenerationJob record
  const [jobSubmitting, setJobSubmitting] = useState(false);
  const [jobError, setJobError] = useState(null);
  const pollTimerRef = useRef(null);
  // Remembers which state of the job has already been handed back to its own generation, so a
  // stalled montage is resumed once per state and never repeatedly.
  const resumeRef = useRef(null);

  // Post-completion UI
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deleting, setDeleting] = useState(false);

  // Saving the finished montage as one video, and the saved video itself.
  const [savingVideo, setSavingVideo] = useState(false);
  const [downloadingVideo, setDownloadingVideo] = useState(false);
  const [saveProgress, setSaveProgress] = useState(0);
  const [saveError, setSaveError] = useState(null);
  const [saveAttempt, setSaveAttempt] = useState(0);
  const [savedVideo, setSavedVideo] = useState(null);
  const [showLibrary, setShowLibrary] = useState(false);

  // Partial preview
  const [showPartialPreview, setShowPartialPreview] = useState(false);

  // Job controls
  const [showRestartConfirm, setShowRestartConfirm] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [restarting, setRestarting] = useState(false);

  // ── PROVIDER TOGGLE (dev/test control) ─────────────────────────────────────
  const [useExperimentalIdentityAnimation, setUseExperimentalIdentityAnimation] = useState(false);

  const { data: currentUser = null } = useQuery({
    queryKey: ["user"],
    queryFn: () => base44.auth.me(),
  });

  const { data: characters = [] } = useQuery({
    queryKey: ["characters", currentUser?.email],
    queryFn: () => currentUser?.email
      ? base44.entities.Character.filter({ status: "active", owner_email: currentUser.email })
      : [],
    enabled: !!currentUser?.email,
  });

  // Eligibility is the account's own administrator role — never a fixed list of addresses — so any
  // account holding it is offered its whole history, and an account that loses it returns to the
  // established two-month window.
  const isAdministrator = currentUser?.role === "admin";

  useEffect(() => {
    if (!isAdministrator) {
      const established = montageMonthOptions();
      setMonthOptions(established);
      setMonthKey((key) => (established.some((option) => option.key === key) ? key : established[0].key));
      return;
    }
    if (!activated) return;
    let cancelled = false;
    setLoadingMonths(true);
    fetchAvailableMonths()
      .then((months) => { if (!cancelled) setMonthOptions(adminMonthOptions(months)); })
      .catch(() => {})
      .finally(() => { if (!cancelled) setLoadingMonths(false); });
    return () => { cancelled = true; };
  }, [activated, isAdministrator]);

  // On mount: check for an existing in-progress or completed job
  useEffect(() => {
    if (!currentUser?.email) return;
    base44.entities.ReelGenerationJob
      .filter({ owner_email: currentUser.email }, "-created_date", 5)
      .then(jobs => {
        // The montage the account was last working on is the one that comes back: one still
        // being produced, then one that finished, then one that stopped with footage that can
        // still be watched and continued.
        const inProgress = jobs.find(j => ['queued','preparing','animating','assembling','validating'].includes(j.status));
        const complete = jobs.find(j => j.status === 'complete');
        const stopped = jobs.find(j =>
          j.status === 'failed' &&
          (j.clip_results || []).some(c => c?.status && !['pending', 'video_submitted', 'video_pending'].includes(c.status))
        );
        const job = inProgress || complete || stopped;
        if (!job) return;
        setActiveJob(job);
        setActivated(true);
        if (inProgress) startPolling(inProgress.id);
      })
      .catch(() => {});
  }, [currentUser?.email]);

  // ── POLLING ─────────────────────────────────────────────────────────────────
  // The montage reports its own state; this only reads it, and stops the moment the montage is
  // finished, stopped or cancelled. A job whose progress has not advanced for two minutes is
  // handed back to its own generation once, so a run the runtime ended early can never leave
  // the montage showing as processing with nothing producing it.
  const startPolling = useCallback((jobId) => {
    if (pollTimerRef.current) clearInterval(pollTimerRef.current);
    pollTimerRef.current = setInterval(async () => {
      try {
        const jobs = await base44.entities.ReelGenerationJob.filter({ owner_email: currentUser?.email }, "-created_date", 5);
        const job = jobs.find(j => j.id === jobId);
        if (!job) return;
        setActiveJob(job);
        if (['complete', 'failed', 'cancelled'].includes(job.status)) {
          clearInterval(pollTimerRef.current);
          pollTimerRef.current = null;
          return;
        }
        const lastAdvance = new Date(job.last_progress_at || job.updated_date || 0).getTime();
        const key = `${job.id}:${job.updated_date}`;
        if (Date.now() - lastAdvance > 120000 && resumeRef.current !== key) {
          resumeRef.current = key;
          base44.functions.invoke('processReelGenerationJob', { job_id: job.id }).catch(() => {});
        }
      } catch (_) {}
    }, POLL_INTERVAL);
  }, [currentUser?.email]);



  useEffect(() => {
    return () => {
      if (pollTimerRef.current) clearInterval(pollTimerRef.current);
    };
  }, []);

  // ── SAVE THE FINISHED MONTAGE AS ONE VIDEO ──────────────────────────────────
  // A completed montage is assembled once, from the clips and photographs it already has, and
  // saved to this account. Both libraries read that one record, so it is never stored twice and
  // never assembled twice — a montage already saved is simply shown as saved.
  // A montage the owner deliberately deleted is never assembled again on its own.
  const savingRef = useRef(null);
  useEffect(() => {
    const job = activeJob;
    if (!job || job.status !== 'complete' || !currentUser?.email) return;
    if (job.save_state === 'deleted') { setSavedVideo(null); return; }
    const attemptKey = `${job.id}:${saveAttempt}`;
    if (savingRef.current === attemptKey) return;
    savingRef.current = attemptKey;
    let cancelled = false;
    setSavingVideo(true);
    setSaveError(null);
    setSaveProgress(0);
    (async () => {
      try {
        const saved = await saveCompletedMontage({
          job,
          ownerEmail: currentUser.email,
          onProgress: (pct) => { if (!cancelled) setSaveProgress(pct); },
        });
        if (!cancelled) setSavedVideo(saved);
      } catch (err) {
        if (!cancelled) setSaveError(err?.message || 'The video could not be assembled from this footage.');
      } finally {
        if (!cancelled) setSavingVideo(false);
      }
    })();
    return () => { cancelled = true; };
  }, [activeJob?.id, activeJob?.status, activeJob?.save_state, currentUser?.email, saveAttempt]);

  // ── RETRIEVAL ────────────────────────────────────────────────────────────────
  // Photographs come from the Media Gallery itself, for the selected calendar month, so every
  // source the gallery already holds is eligible — Media Grid, chat, text, Scene, Story Event,
  // user uploads and novel plates alike. Memories come from the account's own saved character
  // memories for that same month.
  const loadMonth = useCallback(async (key, { append = false, page = 1 } = {}) => {
    if (!currentUser?.email) return;
    if (append) setLoadingMore(true);
    else { setLoading(true); setLoadError(null); }

    try {
      const ownedCharacterIds = characters.map(c => c.id).filter(Boolean);
      const [gallery, highlights] = await Promise.all([
        fetchMontageImages({ monthKey: key, page, pageSize: 40 }),
        append ? Promise.resolve(null) : fetchMontageMemories({ monthKey: key, characterIds: ownedCharacterIds }),
      ]);

      setMediaItems(prev => {
        if (!append) return gallery.items;
        const seen = new Set(prev.map(i => i.id));
        return [...prev, ...gallery.items.filter(i => !seen.has(i.id))];
      });
      setHasMoreImages(gallery.hasMore);
      setGalleryPage(page);
      if (highlights) setMemories(highlights);
    } catch (err) {
      // A failed request is not an empty month.
      setLoadError(err?.message || "This month's Media Gallery could not be loaded. Please try again.");
    } finally {
      if (append) setLoadingMore(false);
      else setLoading(false);
    }
  }, [currentUser?.email, characters]);

  const handleActivate = useCallback(async () => {
    if (!currentUser?.email) return;
    setActivated(true);
  }, [currentUser?.email]);

  // Opening the creator and changing the month are the only things that retrieve anything.
  useEffect(() => {
    if (!activated || !currentUser?.email) return;
    loadMonth(monthKey);
  }, [activated, monthKey, currentUser?.email]);

  const toggleInclude = (id) => setMediaItems(prev => prev.map(m => m.id === id ? { ...m, included: !m.included } : m));
  const toggleAnimate = (id) => setMediaItems(prev => prev.map(m => m.id === id ? { ...m, animate: !m.animate } : m));
  const setCaption = (id, caption) => setMediaItems(prev => prev.map(m => m.id === id ? { ...m, caption } : m));

  const selectedItems = mediaItems.filter(m => m.included);
  const filteredItems = charFilter === "all" ? mediaItems : mediaItems.filter(m => m.character_id === charFilter);
  const mediaCharIds = [...new Set(mediaItems.map(m => m.character_id).filter(Boolean))];
  const filterChars = characters.filter(c => mediaCharIds.includes(c.id));

  // ── CREATE VID — creates persistent job then kicks off backend processing ──
  const handleGenerate = async () => {
    if (selectedItems.length === 0 || jobSubmitting) return;
    setJobSubmitting(true);
    setJobError(null);

    try {
      const charNames = [...new Set(selectedItems.map(i => i.character_name))].join(", ");
      const memoryHighlights = memories.slice(0, 5).map(m => m.summary).filter(Boolean);

      // Build clip_results pre-populated with animate flags and captions
      // (the backend will fill in clip_url after generation)
      const preClipResults = selectedItems.map(item => ({
        image_id: item.id,
        image_url: item.image_url,
        clip_url: null,
        clip_type: 'static',
        animate: item.animate && !!(item.full_prompt),
        caption: item.caption || '',
        // The photograph's own account of what is happening in it.
        description: item.description || '',
        // Everyone actually depicted, by canonical id — the gallery's People in Image, not just
        // whoever supplied the photograph.
        people_in_image: item.people_in_image || [],
        sender_character_id: item.sender_character_id || null,
        // Where the moment happened, as the gallery recorded it — down to the room or area.
        location_name: item.location_name || '',
        location_id: item.location_id || '',
        zone_name: item.zone_name || '',
        // When it was recorded, kept with the clip so the saved video can say which past day a
        // moment came from, whatever month it is watched in.
        recorded_date: item.recorded_date || item.created_date || null,
        source_month_key: monthKey,
        status: 'pending',
      }));

      // Create the persistent job record
      const job = await base44.entities.ReelGenerationJob.create({
        owner_email: currentUser.email,
        status: 'queued',
        progress_percent: 0,
        // The month of the photographs, never the month it was made: a montage built in
        // December from November photographs is "November 2026 Memories".
        source_month_key: monthKey,
        source_month_label: monthLabel(monthKey),
        selected_image_ids: selectedItems.map(i => i.id),
        selected_image_urls: selectedItems.map(i => i.image_url),
        selected_character_ids: [...new Set(selectedItems.map(i => i.character_id).filter(Boolean))],
        clip_results: preClipResults,
        char_names: charNames,
        memory_highlights: memoryHighlights,
        thumbnail_url: selectedItems[0]?.image_url || null,
        started_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
        estimated_time_remaining: preClipResults.some(c => c.animate) ? '3–6 minutes' : '1–2 minutes',
        use_experimental_identity_animation: useExperimentalIdentityAnimation,
      });

      setActiveJob(job);
      startPolling(job.id);

      // Kick off backend processing (fire-and-forget style — job persists independently)
      base44.functions.invoke('processReelGenerationJob', { job_id: job.id }).catch(err => {
        console.error('[MemoryReelCreator] Backend job invoke failed:', err?.message);
        // Job status will remain 'queued' — user can retry
      });

    } catch (err) {
      setJobError(err?.message || "Failed to start the montage.");
    } finally {
      setJobSubmitting(false);
    }
  };

  // ── RETRY failed job ────────────────────────────────────────────────────────
  const handleRetry = async () => {
    if (!activeJob) return;
    // Continue the existing montage: the clips already produced are kept, and only the clips
    // that were never produced are generated.
    await base44.entities.ReelGenerationJob.update(activeJob.id, {
      status: 'queued',
      error_message: null,
      no_progress_count: 0,
      lease_until: null,
      updated_at: new Date().toISOString(),
    }).catch(() => {});
    const refreshed = await base44.entities.ReelGenerationJob.filter({ owner_email: currentUser.email }, "-created_date", 5);
    const job = refreshed.find(j => j.id === activeJob.id);
    if (job) setActiveJob(job);
    startPolling(job?.id || activeJob.id);
    base44.functions.invoke('processReelGenerationJob', { job_id: activeJob.id }).catch(() => {});
  };

  // ── CANCEL GENERATION ─────────────────────────────────────────────────────
  const handleCancel = async () => {
    if (!activeJob || cancelling) return;
    setCancelling(true);
    try {
      await base44.entities.ReelGenerationJob.update(activeJob.id, {
        status: 'cancelled',
        updated_at: new Date().toISOString(),
      });
      if (pollTimerRef.current) {
        clearInterval(pollTimerRef.current);
        pollTimerRef.current = null;
      }
      // Refresh job state
      const refreshed = await base44.entities.ReelGenerationJob.filter({ owner_email: currentUser.email }, "-created_date", 5);
      const job = refreshed.find(j => j.id === activeJob.id);
      if (job) setActiveJob(job);
    } finally {
      setCancelling(false);
    }
  };

  // ── RESTART GENERATION ────────────────────────────────────────────────────
  // Cancels the active job, creates a new job reusing selected images + settings
  const handleRestart = async () => {
    if (!activeJob || restarting) return;
    setRestarting(true);
    setShowRestartConfirm(false);
    try {
      // Cancel active job first
      await base44.entities.ReelGenerationJob.update(activeJob.id, {
        status: 'cancelled',
        updated_at: new Date().toISOString(),
      }).catch(() => {});
      if (pollTimerRef.current) {
        clearInterval(pollTimerRef.current);
        pollTimerRef.current = null;
      }

      // Reuse original selections from the cancelled job
      const prevClips = activeJob.clip_results || [];
      const preClipResults = prevClips.map(c => ({
        image_id: c.image_id,
        image_url: c.image_url,
        clip_url: null,
        clip_type: 'static',
        animate: c.animate,
        caption: c.caption || '',
        // What the photograph is and when it was taken travel with the restarted montage, so
        // the saved video still knows each moment's own day.
        description: c.description || '',
        people_in_image: c.people_in_image || [],
        sender_character_id: c.sender_character_id || null,
        location_name: c.location_name || '',
        location_id: c.location_id || '',
        zone_name: c.zone_name || '',
        recorded_date: c.recorded_date || c.photo_date || null,
        source_month_key: c.source_month_key || activeJob.source_month_key || monthKey,
        status: 'pending',
      }));

      const newJob = await base44.entities.ReelGenerationJob.create({
        owner_email: currentUser.email,
        status: 'queued',
        progress_percent: 0,
        source_month_key: activeJob.source_month_key || monthKey,
        source_month_label: activeJob.source_month_label || monthLabel(monthKey),
        selected_image_ids: activeJob.selected_image_ids || [],
        selected_image_urls: activeJob.selected_image_urls || [],
        selected_character_ids: activeJob.selected_character_ids || [],
        clip_results: preClipResults,
        char_names: activeJob.char_names || '',
        memory_highlights: activeJob.memory_highlights || [],
        thumbnail_url: activeJob.thumbnail_url || null,
        started_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
        estimated_time_remaining: preClipResults.some(c => c.animate) ? '3–6 minutes' : '1–2 minutes',
        use_experimental_identity_animation: useExperimentalIdentityAnimation,
      });

      setActiveJob(newJob);
      startPolling(newJob.id);
      base44.functions.invoke('processReelGenerationJob', { job_id: newJob.id }).catch(() => {});
    } finally {
      setRestarting(false);
    }
  };

  // ── EDIT SELECTION (after cancel) ─────────────────────────────────────────
  // Restores the media selection UI from the cancelled job's data
  const handleEditSelection = () => {
    if (!activeJob) return;
    // Restore mediaItems from the cancelled job's clip_results
    const prevClips = activeJob.clip_results || [];
    if (prevClips.length > 0) {
      setMediaItems(prevClips.map(c => ({
        id: c.image_id,
        message_id: c.image_id,
        image_url: c.image_url,
        character_id: null,
        character_name: 'Unknown',
        avatar_url: null,
        prompt_preview: null,
        full_prompt: null,
        date_label: '',
        created_date: '',
        included: true,
        animate: c.animate || false,
        caption: c.caption || '',
      })));
    }
    setActiveJob(null);
    if (pollTimerRef.current) clearInterval(pollTimerRef.current);
  };

  // ── (Removed) SEND TO CHARACTER ───────────────────────────────────────────
  // A finished montage is no longer delivered into a character chat. It is saved to My Memory
  // Montages and DiGi TV → Personal Videos, and watched with characters through the existing
  // Watch Party in Scenes.
  // ── DELETE ─────────────────────────────────────────────────────────────────
  const handleDeleteReel = async () => {
    if (!activeJob) return;
    setDeleting(true);
    try {
      await base44.entities.ReelGenerationJob.delete(activeJob.id).catch(() => {});
      setActiveJob(null);
      setShowDeleteConfirm(false);
    } finally {
      setDeleting(false);
    }
  };

  // ── SAVE THE FINISHED VIDEO TO THE DEVICE ──────────────────────────────────
  const saveVideoToDevice = async () => {
    if (!savedVideo || downloadingVideo) return;
    setDownloadingVideo(true);
    setSaveError(null);
    try {
      await downloadPersonalVideo(savedVideo);
    } catch (err) {
      setSaveError(err?.message || "This video could not be downloaded.");
    } finally {
      setDownloadingVideo(false);
    }
  };

  // ── MY MEMORY MONTAGES ────────────────────────────────────────────────────
  // The same saved videos DiGi TV → Personal Videos shows: one record, two places.
  if (showLibrary) {
    return (
      <MyMemoryMontages
        onBack={() => setShowLibrary(false)}
        onCreate={() => { setShowLibrary(false); setActiveJob(null); }}
      />
    );
  }

  // ── INACTIVE START SCREEN ─────────────────────────────────────────────────
  if (!activated) {
    return (
      <div className="min-h-screen bg-background flex flex-col">
        <div className="flex items-center gap-3 px-4 py-3 border-b border-border bg-background/90 backdrop-blur-xl sticky top-0 z-50">
          <Link to="/moments" className="p-2 -ml-2 text-muted-foreground hover:text-foreground transition-colors">
            <ArrowLeft className="w-5 h-5" />
          </Link>
          <div>
            <h1 className="text-sm font-bold text-foreground">Memory Montage Creator</h1>
            <p className="text-xs text-muted-foreground">Bring your memories to life.</p>
          </div>
        </div>

        <div className="flex-1 flex flex-col items-center justify-center px-6 gap-8">
          <div className="text-center space-y-4">
            <div className="w-20 h-20 rounded-3xl bg-primary/10 flex items-center justify-center mx-auto">
              <Film className="w-10 h-10 text-primary" />
            </div>
            <div>
              <h2 className="text-xl font-bold text-foreground">Memory Montage Creator</h2>
              <p className="text-sm font-medium text-foreground mt-2 max-w-xs mx-auto">Bring your memories to life.</p>
              <p className="text-xs text-muted-foreground mt-2 max-w-xs mx-auto">
                Relive the moments that matter. Create a personalized video using your photos, shared experiences and memories.
              </p>
            </div>
          </div>

          <div className="w-full max-w-xs space-y-3 text-xs text-muted-foreground">
            {[
              { icon: Camera,   text: "Choose photos from your Media Gallery." },
              { icon: Sparkles, text: "Rediscover meaningful memories and shared experiences." },
              { icon: Zap,      text: "Optionally bring selected photos to life with animation." },
              { icon: Film,     text: "Create a vertical video montage." },
              { icon: Send,     text: "Share your creation directly with a character." },
            ].map(({ icon: Icon, text }, i) => (
              <div key={i} className="flex items-center gap-3 px-4 py-3 rounded-xl bg-secondary/50">
                <Icon className="w-4 h-4 text-primary flex-shrink-0" />
                <span>{text}</span>
              </div>
            ))}
          </div>

          <div className="w-full max-w-xs space-y-2">
            <button
              onClick={handleActivate}
              disabled={!currentUser?.email || characters.length === 0}
              className="w-full py-3.5 rounded-2xl bg-primary text-primary-foreground text-sm font-semibold flex items-center justify-center gap-2 hover:bg-primary/90 transition-colors disabled:opacity-50"
            >
              <Play className="w-4 h-4" />
              Start Creating
            </button>
            <button
              onClick={() => setShowLibrary(true)}
              className="w-full py-3 rounded-2xl border border-border text-foreground text-sm font-medium flex items-center justify-center gap-2 hover:border-primary/40 transition-colors"
            >
              <Film className="w-4 h-4" />
              My Memory Montages
            </button>
            {characters.length === 0 && (
              <p className="text-[10px] text-muted-foreground text-center">You need at least one active character.</p>
            )}
          </div>
        </div>
      </div>
    );
  }

  // ── LOADING ───────────────────────────────────────────────────────────────
  if (loading) {
    return (
      <div className="min-h-screen bg-background flex flex-col">
        <div className="flex items-center gap-3 px-4 py-3 border-b border-border bg-background/90 backdrop-blur-xl sticky top-0 z-50">
          <Link to="/moments" className="p-2 -ml-2 text-muted-foreground hover:text-foreground transition-colors">
            <ArrowLeft className="w-5 h-5" />
          </Link>
          <h1 className="text-sm font-bold text-foreground">Memory Montage Creator</h1>
        </div>
        <div className="flex-1 flex flex-col items-center justify-center gap-4">
          <Loader2 className="w-8 h-8 text-primary animate-spin" />
          <p className="text-sm text-muted-foreground">Gathering your photos and memories…</p>
          <p className="text-xs text-muted-foreground/60">{monthLabel(monthKey)}</p>
        </div>
      </div>
    );
  }

  // ── ACTIVE JOB: if a job is in-flight or complete, show its status ─────────
  if (activeJob) {
    const isProcessing = ['queued','preparing','animating','assembling','validating'].includes(activeJob.status);
    const isComplete = activeJob.status === 'complete';
    const isFailed = activeJob.status === 'failed';
    const isCancelled = activeJob.status === 'cancelled';
    const statusInfo = STATUS_LABELS[activeJob.status] || STATUS_LABELS.queued;
    const clips = (activeJob.clip_results || []).filter(c => c.image_url);

    // What has actually been produced. A clip is playable once it has been decided — real
    // generated footage, or a finished photo slide. 'pending' means it has not been produced yet.
    const totalClips = (activeJob.selected_image_urls || []).length || clips.length;
    const playableClips = (activeJob.clip_results || []).filter(
      // A clip the provider has not settled yet is not playable footage and is not counted.
      c => c?.image_url && c.status && !['pending', 'video_submitted', 'video_pending'].includes(c.status)
    );
    const playableShare = totalClips > 0 ? playableClips.length / totalClips : 0;
    // The preview opens once at least a quarter of this montage is actually playable.
    const canPreviewPartial = playableShare >= 0.25 && playableClips.length > 0;

    return (
      <div className="min-h-screen bg-background pb-24">
        <div className="flex items-center gap-3 px-4 py-3 border-b border-border bg-background/90 backdrop-blur-xl sticky top-0 z-50">
          <Link to="/moments" className="p-2 -ml-2 text-muted-foreground hover:text-foreground transition-colors">
            <ArrowLeft className="w-5 h-5" />
          </Link>
          <div className="flex-1 min-w-0">
            <h1 className="text-sm font-bold text-foreground">Memory Montage Creator</h1>
            <p className="text-xs text-muted-foreground">
              {isProcessing ? `${statusInfo.label}…` : isComplete ? "Your montage is ready!" : isCancelled ? "Generation cancelled" : "Generation failed"}
            </p>
          </div>
          {isProcessing && (
            <span className="text-xs text-primary/80 font-medium">{activeJob.progress_percent || 0}%</span>
          )}
        </div>

        <div className="px-4 py-5 space-y-6">

          {/* Partial preview button — appears once a quarter of the montage is playable */}
          {isProcessing && canPreviewPartial && (
            <div className="rounded-xl border border-primary/40 bg-primary/8 px-4 py-3 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Play className="w-4 h-4 text-primary flex-shrink-0" />
                <p className="text-xs text-foreground">
                  <span className="font-semibold">{playableClips.length} of {totalClips}</span> clips ready to preview
                </p>
              </div>
              <button
                onClick={() => setShowPartialPreview(v => !v)}
                className="flex-shrink-0 px-3 py-1.5 rounded-xl bg-primary text-primary-foreground text-xs font-semibold"
              >
                {showPartialPreview ? 'Close' : 'Preview Video'}
              </button>
            </div>
          )}

          {/* Partial preview panel */}
          <AnimatePresence>
            {showPartialPreview && isProcessing && (() => {
              const validatedClips = playableClips;
              if (validatedClips.length === 0) return null;
              return (
                <motion.div
                  key="partial-preview"
                  initial={{ opacity: 0, y: -8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -8 }}
                  className="rounded-2xl border border-primary/30 bg-primary/5 overflow-hidden"
                >
                  <div className="flex items-center justify-between px-4 py-2 border-b border-primary/20">
                    <div className="flex items-center gap-2">
                      <Loader2 className="w-3.5 h-3.5 text-primary animate-spin" />
                      <span className="text-xs font-semibold text-primary">Previewing partial montage</span>
                    </div>
                    <p className="text-[10px] text-muted-foreground">Rest still generating…</p>
                  </div>
                  <div className="p-3">
                    <ReelPlayer clips={validatedClips} autoPlay={false} />
                  </div>
                </motion.div>
              );
            })()}
          </AnimatePresence>

          {/* In-progress status card */}
          {isProcessing && (
            <div className="rounded-2xl border border-primary/30 bg-primary/5 p-5 space-y-4">
              <div className="flex items-center gap-3">
                <Loader2 className="w-5 h-5 text-primary animate-spin flex-shrink-0" />
                <div>
                  <p className="text-sm font-semibold text-foreground">{statusInfo.label}</p>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    {playableClips.length} of {totalClips} clips produced
                  </p>
                  {activeJob.estimated_time_remaining === 'estimating…' ? (
                    <p className="text-xs text-muted-foreground/70 mt-0.5">
                      Working out the remaining time from what has been produced so far
                    </p>
                  ) : activeJob.estimated_time_remaining && activeJob.estimated_time_remaining !== '0' ? (
                    <p className="text-xs text-muted-foreground/70 mt-0.5">
                      Est. {activeJob.estimated_time_remaining} remaining
                    </p>
                  ) : null}
                </div>
              </div>

              {/* Progress bar */}
              <div className="w-full h-2 bg-secondary rounded-full overflow-hidden">
                <motion.div
                  animate={{ width: `${activeJob.progress_percent || 0}%` }}
                  transition={{ duration: 0.6 }}
                  className="h-full bg-primary rounded-full"
                />
              </div>

              {/* Per-clip progress */}
              {clips.length > 0 && (
                <div className="flex gap-2 overflow-x-auto pb-1 scrollbar-hide">
                  {clips.map((clip, i) => (
                    <div key={i} className="flex-shrink-0 relative">
                      <img src={clip.image_url} alt="" className="w-10 h-10 rounded-lg object-cover opacity-60" />
                      {clip.status === 'success' && (
                        <div className="absolute inset-0 rounded-lg bg-primary/30 flex items-center justify-center">
                          <Zap className="w-3 h-3 text-primary" />
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}

              <p className="text-[10px] text-muted-foreground/60 text-center">
                You can navigate away and return — this job continues in the background
              </p>

              {/* Job controls: Cancel + Restart */}
              <div className="flex gap-2 pt-1">
                <button
                  onClick={() => setShowRestartConfirm(true)}
                  disabled={restarting || cancelling}
                  className="flex-1 py-2 rounded-xl border border-border text-xs text-muted-foreground hover:text-foreground hover:border-foreground/30 transition-colors flex items-center justify-center gap-1.5 disabled:opacity-40"
                >
                  <RefreshCw className="w-3.5 h-3.5" /> Restart Generation
                </button>
                <button
                  onClick={handleCancel}
                  disabled={cancelling || restarting}
                  className="flex-1 py-2 rounded-xl border border-destructive/40 text-destructive text-xs hover:bg-destructive/5 transition-colors flex items-center justify-center gap-1.5 disabled:opacity-40"
                >
                  {cancelling ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <StopCircle className="w-3.5 h-3.5" />}
                  Cancel Generation
                </button>
              </div>
            </div>
          )}

          {/* Failure state */}
          {isFailed && (
            <div className="rounded-2xl border border-destructive/30 bg-destructive/5 p-4 space-y-3">
              <div className="flex items-start gap-2">
                <AlertTriangle className="w-5 h-5 text-destructive flex-shrink-0 mt-0.5" />
                <div>
                  <p className="text-sm font-semibold text-destructive">Montage generation failed</p>
                  <p className="text-xs text-muted-foreground mt-1">{activeJob.error_message || "An error occurred."}</p>
                </div>
              </div>
              {(activeJob.validation_notes || []).length > 0 && (
                <div className="space-y-1">
                  {activeJob.validation_notes.map((n, i) => (
                    <p key={i} className="text-[10px] text-muted-foreground flex items-start gap-1">
                      <AlertTriangle className="w-2.5 h-2.5 flex-shrink-0 mt-0.5 text-amber-400" /> {n}
                    </p>
                  ))}
                </div>
              )}
              {playableClips.length > 0 && (
                <div className="space-y-2">
                  <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">
                    {playableClips.length} of {totalClips} clips were produced — this footage is kept
                  </p>
                  <ReelPlayer clips={playableClips} autoPlay={false} />
                </div>
              )}
              <div className="flex gap-2">
                <button onClick={handleRetry} className="flex-1 py-2.5 rounded-xl bg-primary text-primary-foreground text-sm font-medium flex items-center justify-center gap-2">
                  <RefreshCw className="w-4 h-4" /> {playableClips.length > 0 ? 'Continue Generation' : 'Retry'}
                </button>
                <button
                  onClick={() => setShowDeleteConfirm(true)}
                  className="py-2.5 px-4 rounded-xl border border-destructive/40 text-destructive text-sm flex items-center gap-2"
                >
                  <Trash2 className="w-4 h-4" /> Discard
                </button>
              </div>
            </div>
          )}

          {/* Cancelled state */}
          {isCancelled && (
            <div className="rounded-2xl border border-border bg-secondary/30 p-5 space-y-4">
              <div className="flex items-start gap-3">
                <StopCircle className="w-5 h-5 text-muted-foreground flex-shrink-0 mt-0.5" />
                <div>
                  <p className="text-sm font-semibold text-foreground">Generation cancelled</p>
                  <p className="text-xs text-muted-foreground mt-1">
                    Your selected photos, captions, and settings were preserved. No original images or media records were changed.
                  </p>
                </div>
              </div>
              <div className="flex flex-col gap-2">
                <button
                  onClick={() => setShowRestartConfirm(true)}
                  disabled={restarting}
                  className="w-full py-2.5 rounded-xl bg-primary text-primary-foreground text-sm font-medium flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  {restarting ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
                  Start Again
                </button>
                <button
                  onClick={handleEditSelection}
                  className="w-full py-2.5 rounded-xl border border-border text-sm text-foreground flex items-center justify-center gap-2 hover:border-primary/40 transition-colors"
                >
                  <Edit3 className="w-4 h-4" /> Edit Selection
                </button>
                <button
                  onClick={() => setShowDeleteConfirm(true)}
                  className="w-full py-2.5 rounded-xl border border-destructive/30 text-destructive text-sm flex items-center justify-center gap-2 hover:bg-destructive/5 transition-colors"
                >
                  <Trash2 className="w-4 h-4" /> Delete Draft
                </button>
              </div>
            </div>
          )}

          {/* Complete: Reel Player + actions */}
          {isComplete && clips.length > 0 && (
            <div className="space-y-4">
              <div className="flex items-center gap-2">
                <Film className="w-5 h-5 text-primary" />
                <h3 className="text-sm font-bold text-foreground">Your Memory Montage is Ready</h3>
              </div>

              {/* Source-locked reel player */}
              <ReelPlayer clips={clips} autoPlay={false} />

              {/* Source validation notes */}
              {(activeJob.validation_notes || []).filter(n => n.startsWith('WARN')).length > 0 && (
                <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 px-3 py-2 space-y-1">
                  {activeJob.validation_notes.filter(n => n.startsWith('WARN')).map((n, i) => (
                    <p key={i} className="text-[10px] text-amber-400 flex items-start gap-1">
                      <AlertTriangle className="w-2.5 h-2.5 flex-shrink-0 mt-0.5" /> {n.replace('WARN: ', '')}
                    </p>
                  ))}
                </div>
              )}

              {/* The finished montage is saved as one video, in both libraries. */}
              {activeJob?.save_state === 'deleted' && (
                <div className="rounded-xl bg-secondary border border-border px-3 py-2 text-xs text-muted-foreground">
                  This montage's saved video was deleted from My Memory Montages and DiGi TV → Personal Videos.
                  The footage above is still here.
                </div>
              )}
              {savingVideo && (
                <div className="rounded-xl bg-primary/10 border border-primary/30 px-3 py-2 text-xs text-primary flex items-center gap-2">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Preparing your video… {saveProgress > 0 ? `${saveProgress}%` : ""}
                </div>
              )}
              {saveError && (
                <div className="rounded-xl bg-destructive/10 border border-destructive/30 px-3 py-2 space-y-2">
                  <p className="text-xs text-destructive flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 flex-shrink-0" /> {saveError}
                  </p>
                  <p className="text-[10px] text-muted-foreground">
                    Your footage is kept exactly as it was generated. Trying again uses it as it is —
                    nothing is regenerated and no credits are spent.
                  </p>
                  <button
                    onClick={() => { savingRef.current = null; setSaveError(null); setSaveAttempt(n => n + 1); }}
                    className="w-full min-h-11 rounded-xl bg-primary text-primary-foreground text-xs font-semibold"
                  >
                    Try assembling again
                  </button>
                </div>
              )}
              {savedVideo && (
                <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/30 px-3 py-2 text-xs text-emerald-400 flex items-center gap-2">
                  <CheckSquare className="w-4 h-4" /> Saved to My Memory Montages and DiGi TV → Personal Videos
                </div>
              )}

              {/* Actions */}
              <div className="grid grid-cols-3 gap-2">
                <button
                  onClick={saveVideoToDevice}
                  disabled={!savedVideo || downloadingVideo}
                  className="flex flex-col items-center gap-1.5 px-3 py-3 rounded-xl bg-primary text-primary-foreground text-xs font-medium hover:bg-primary/90 transition-colors disabled:opacity-40"
                >
                  {downloadingVideo ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
                  Save to Device
                </button>
                <button
                  onClick={() => setShowLibrary(true)}
                  className="flex flex-col items-center gap-1.5 px-3 py-3 rounded-xl bg-secondary border border-border text-foreground text-xs font-medium hover:border-primary/40 transition-colors"
                >
                  <Film className="w-4 h-4" />
                  My Montages
                </button>
                <button
                  onClick={() => setShowDeleteConfirm(true)}
                  className="flex flex-col items-center gap-1.5 px-3 py-3 rounded-xl bg-secondary border border-border text-foreground text-xs font-medium hover:border-destructive/40 hover:text-destructive transition-colors"
                >
                  <Trash2 className="w-4 h-4" />
                  Delete
                </button>
              </div>

              {/* Provider diagnostic panel */}
              {(() => {
                const provider = activeJob?.animation_provider || 'base44_generate_video';
                const providerReady = activeJob?.animation_provider_ready !== false;
                const providerReason = activeJob?.animation_provider_reason || null;
                const driftRejected = clips.filter(c => c.status === 'identity_drift_rejected');
                const comfyuiNotConfigured = clips.filter(c => c.status === 'comfyui_not_configured' || c.status === 'COMFYUI_NOT_CONFIGURED');
                const comfyuiStub = clips.filter(c => c.status === 'COMFYUI_BRIDGE_STUB' || c.status === 'comfyui_failed');

                return (
                  <div className="space-y-2">
                    {/* Provider badge */}
                    <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-secondary/40 border border-border">
                      <div className={`w-2 h-2 rounded-full flex-shrink-0 ${provider === 'comfyui_external' ? (providerReady ? 'bg-amber-400' : 'bg-zinc-500') : 'bg-blue-400'}`} />
                      <p className="text-[10px] text-muted-foreground flex-1">
                        Animation provider: <span className="text-foreground font-medium">
                          {provider === 'comfyui_external' ? 'ComfyUI External (experimental)' : 'Base44 AI Gateway · Veo 3.1 Fast'}
                        </span>
                      </p>
                    </div>

                    {/* ComfyUI not configured warning */}
                    {(comfyuiNotConfigured.length > 0 || (provider === 'comfyui_external' && !providerReady)) && (
                      <div className="rounded-xl border border-zinc-600/40 bg-zinc-800/30 px-3 py-3 space-y-1.5">
                        <div className="flex items-center gap-2">
                          <AlertTriangle className="w-4 h-4 text-zinc-400 flex-shrink-0" />
                          <p className="text-xs font-semibold text-zinc-300">ComfyUI server not configured</p>
                        </div>
                        <p className="text-[10px] text-zinc-400/80 leading-relaxed">
                          Identity-preserving animation requires an external ComfyUI server with GPU (AnimateDiff + IP-Adapter FaceID). 
                          Base44 has no local GPU runtime — these models cannot run inside Base44. 
                          No identity animation was attempted. Clips are static slides.
                          To enable: set <span className="font-mono text-zinc-300">COMFYUI_SERVER_URL</span> in your dashboard secrets.
                        </p>
                      </div>
                    )}

                    {/* ComfyUI execution/workflow failure */}
                    {comfyuiStub.length > 0 && (
                      <div className="rounded-xl border border-zinc-600/40 bg-zinc-800/30 px-3 py-3 space-y-1.5">
                        <div className="flex items-center gap-2">
                          <AlertTriangle className="w-4 h-4 text-zinc-400 flex-shrink-0" />
                          <p className="text-xs font-semibold text-zinc-300">ComfyUI animation failed on server</p>
                        </div>
                        <p className="text-[10px] text-zinc-400/80 leading-relaxed">
                          The ComfyUI server was reachable but animation failed. Check the clip error details below — the server's exact error is recorded. 
                          Common causes: missing model files (<span className="font-mono">v1-5-pruned-emaonly.ckpt</span>, <span className="font-mono">mm_sd_v15_v2.ckpt</span>), 
                          missing custom nodes (<span className="font-mono">ComfyUI-AnimateDiff-Evolved</span>, <span className="font-mono">ComfyUI-VideoHelperSuite</span>), 
                          or wrong model filenames (override via secrets <span className="font-mono">COMFYUI_CHECKPOINT</span> / <span className="font-mono">COMFYUI_MOTION_MODULE</span>).
                        </p>
                        {clips.filter(c => c.status === 'COMFYUI_BRIDGE_STUB' || c.status === 'comfyui_failed' || c.status === 'WORKFLOW_REJECTED' || c.status === 'EXECUTION_ERROR').map((clip, idx) => (
                          clip.error ? (
                            <div key={idx} className="mt-1 px-2 py-1 bg-zinc-900/60 rounded text-[10px] font-mono text-zinc-400 break-all">
                              {clip.error.slice(0, 300)}
                            </div>
                          ) : null
                        ))}
                      </div>
                    )}

                    {/* Identity drift rejection warning */}
                    {driftRejected.length > 0 && (
                      <div className="rounded-xl border border-amber-500/40 bg-amber-500/8 px-3 py-3 space-y-1.5">
                        <div className="flex items-center gap-2">
                          <AlertTriangle className="w-4 h-4 text-amber-400 flex-shrink-0" />
                          <p className="text-xs font-semibold text-amber-400">
                            {driftRejected.length} clip{driftRejected.length !== 1 ? 's' : ''} rejected — identity drift detected
                          </p>
                        </div>
                        <p className="text-[10px] text-amber-300/80 leading-relaxed">
                          The animation provider generated a different person instead of animating the source image subject. These clips were rejected and kept as static slides. A video showing a different face is not an acceptable result.
                        </p>
                      </div>
                    )}
                  </div>
                );
              })()}

              <p className="text-[10px] text-muted-foreground/60 text-center">
                {clips.length} image{clips.length !== 1 ? "s" : ""} · {clips.filter(c => c.clip_type === 'animated').length} animated · source-locked
              </p>

              {/* ── PER-CLIP DEBUG TABLE ─────────────────────────────────── */}
              <div className="space-y-2">
                <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">Clip-by-Clip Result</p>
                {clips.map((clip, i) => (
                  <ClipDebugRow key={i} index={i} clip={clip} />
                ))}
              </div>
            </div>
          )}

          {/* New reel button */}
          {(isComplete || isFailed) && (
            <button
              onClick={() => { setActiveJob(null); }}
              className="w-full py-3 rounded-xl border border-border text-xs text-muted-foreground hover:text-foreground transition-colors"
            >
              Start a new montage
            </button>
          )}

        </div>

        {/* Restart confirm modal */}
        <AnimatePresence>
          {showRestartConfirm && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" onClick={() => setShowRestartConfirm(false)}>
              <motion.div
                initial={{ scale: 0.95, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                exit={{ scale: 0.95, opacity: 0 }}
                onClick={e => e.stopPropagation()}
                className="w-full max-w-sm bg-card border border-border rounded-2xl p-5 space-y-4"
              >
                <div className="flex items-start gap-3">
                  <RefreshCw className="w-5 h-5 text-primary flex-shrink-0 mt-0.5" />
                  <div>
                    <p className="text-sm font-semibold text-foreground">Restart montage generation?</p>
                    <p className="text-xs text-muted-foreground mt-1">
                      The current render will stop, but your selected photos and settings will stay.
                    </p>
                  </div>
                </div>
                <div className="flex gap-2">
                  <button onClick={() => setShowRestartConfirm(false)} className="flex-1 py-2.5 rounded-xl border border-border text-sm text-muted-foreground hover:text-foreground transition-colors">
                    Keep going
                  </button>
                  <button
                    onClick={handleRestart}
                    disabled={restarting}
                    className="flex-1 py-2.5 rounded-xl bg-primary text-primary-foreground text-sm font-medium disabled:opacity-50 flex items-center justify-center gap-2"
                  >
                    {restarting ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
                    Restart
                  </button>
                </div>
              </motion.div>
            </div>
          )}
        </AnimatePresence>

        {/* Delete confirm */}
        <AnimatePresence>
          {showDeleteConfirm && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" onClick={() => setShowDeleteConfirm(false)}>
              <motion.div
                initial={{ scale: 0.95, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                exit={{ scale: 0.95, opacity: 0 }}
                onClick={e => e.stopPropagation()}
                className="w-full max-w-sm bg-card border border-border rounded-2xl p-5 space-y-4"
              >
                <div className="flex items-start gap-3">
                  <Trash2 className="w-5 h-5 text-destructive flex-shrink-0 mt-0.5" />
                  <div>
                    <p className="text-sm font-semibold text-foreground">Delete this memory montage?</p>
                    <p className="text-xs text-muted-foreground mt-1">
                      This removes the generated reel job and clips. Original images, memories, and characters are never deleted. Sent messages are not removed.
                    </p>
                  </div>
                </div>
                <div className="flex gap-2">
                  <button onClick={() => setShowDeleteConfirm(false)} className="flex-1 py-2.5 rounded-xl border border-border text-sm text-muted-foreground hover:text-foreground transition-colors">Cancel</button>
                  <button onClick={handleDeleteReel} disabled={deleting} className="flex-1 py-2.5 rounded-xl bg-destructive text-destructive-foreground text-sm font-medium disabled:opacity-50 flex items-center justify-center gap-2">
                    {deleting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />}
                    Delete
                  </button>
                </div>
              </motion.div>
            </div>
          )}
        </AnimatePresence>
      </div>
    );
  }

  // ── EDITOR: media selection ───────────────────────────────────────────────
  return (
    <div className="min-h-screen bg-background pb-32">
      <div className="flex items-center gap-3 px-4 py-3 border-b border-border bg-background/90 backdrop-blur-xl sticky top-0 z-50">
        <Link to="/moments" className="p-2 -ml-2 text-muted-foreground hover:text-foreground transition-colors">
          <ArrowLeft className="w-5 h-5" />
        </Link>
        <div className="flex-1 min-w-0">
          <h1 className="text-sm font-bold text-foreground">Memory Montage Creator</h1>
          <p className="text-xs text-muted-foreground">{monthLabel(monthKey)} · {mediaItems.length} images · {selectedItems.length} selected</p>
        </div>
      </div>

      <div className="px-4 py-4 space-y-6">

        {/* Month selector — the current calendar month or the one before it. */}
        <div>
          <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider mb-2">Month</p>
          <div className={`flex gap-2 ${monthOptions.length > 2 ? "overflow-x-auto pb-1 scrollbar-hide" : ""}`}>
            {monthOptions.map((option) => (
              <button
                key={option.key}
                onClick={() => setMonthKey(option.key)}
                className={`min-h-11 px-3 rounded-xl text-xs font-medium border transition-colors ${
                  monthOptions.length > 2 ? "flex-shrink-0" : "flex-1"
                } ${
                  monthKey === option.key
                    ? "bg-primary text-primary-foreground border-primary"
                    : "bg-secondary/40 text-muted-foreground border-border hover:border-primary/40"
                }`}
              >
                {option.label}
              </button>
            ))}
          </div>
          {isAdministrator && (
            <p className="text-[10px] text-muted-foreground/70 mt-2">
              {loadingMonths
                ? "Loading every month in your Media Gallery…"
                : "Every month in your own Media Gallery is available."}
            </p>
          )}
        </div>

        {loadError && (
          <div className="rounded-xl border border-destructive/40 bg-destructive/5 p-3 text-xs text-destructive flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 flex-shrink-0" /> {loadError}
          </div>
        )}

        {jobError && (
          <div className="rounded-xl border border-destructive/40 bg-destructive/5 p-3 text-xs text-destructive flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 flex-shrink-0" /> {jobError}
          </div>
        )}

        {/* Character filter pills */}
        {filterChars.length > 1 && (
          <div className="flex gap-2 overflow-x-auto pb-1 scrollbar-hide">
            <button
              onClick={() => setCharFilter("all")}
              className={`flex-shrink-0 px-3 py-1.5 rounded-full text-xs font-medium transition-colors ${charFilter === "all" ? "bg-primary text-primary-foreground" : "bg-secondary text-muted-foreground"}`}
            >
              All
            </button>
            {filterChars.map(c => (
              <button
                key={c.id}
                onClick={() => setCharFilter(c.id)}
                className={`flex-shrink-0 flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium transition-colors ${charFilter === c.id ? "bg-primary text-primary-foreground" : "bg-secondary text-muted-foreground"}`}
              >
                {c.avatar_url && <img src={c.avatar_url} alt="" className="w-4 h-4 rounded-full object-cover" />}
                {c.name}
              </button>
            ))}
          </div>
        )}

        {/* Media grid */}
        {!loadError && mediaItems.length === 0 ? (
          <div className="rounded-2xl border border-border bg-card p-8 text-center space-y-2">
            <Image className="w-8 h-8 text-muted-foreground mx-auto" />
            <p className="text-sm font-medium text-foreground">No images found for this month</p>
            <p className="text-xs text-muted-foreground">Eligible photos from your Media Gallery will appear here.</p>
          </div>
        ) : (
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">📸 Select Images</h2>
              <div className="flex gap-2">
                <button onClick={() => setMediaItems(prev => prev.map(m => ({ ...m, included: true })))} className="text-[10px] text-primary hover:underline">Select all</button>
                <span className="text-[10px] text-muted-foreground">·</span>
                <button onClick={() => setMediaItems(prev => prev.map(m => ({ ...m, included: false })))} className="text-[10px] text-muted-foreground hover:underline">Clear</button>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              {filteredItems.map(item => (
                <ImageCard
                  key={item.id}
                  item={item}
                  onToggle={toggleInclude}
                  onAnimateToggle={toggleAnimate}
                  onCaptionChange={setCaption}
                />
              ))}
            </div>
            {hasMoreImages && (
              <button
                onClick={() => loadMonth(monthKey, { append: true, page: galleryPage + 1 })}
                disabled={loadingMore}
                className="w-full min-h-11 rounded-xl border border-border text-xs text-muted-foreground hover:text-foreground transition-colors flex items-center justify-center gap-2 disabled:opacity-50"
              >
                {loadingMore && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                {loadingMore ? "Loading more…" : "Load more photos"}
              </button>
            )}
          </section>
        )}

        {/* Memory highlights */}
        <section className="space-y-2">
          <h2 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">💭 Memory Highlights</h2>
          {memories.length === 0 ? (
            <div className="rounded-xl border border-border bg-card px-3 py-4 text-center">
              <p className="text-xs font-medium text-foreground">No memory highlights found for this month.</p>
            </div>
          ) : (
            <div className="space-y-2">
              {memories.slice(0, 5).map((mem) => (
                <div key={mem.id} className="rounded-xl bg-secondary/40 border border-border px-3 py-2.5 text-xs">
                  <p className="text-foreground/80 line-clamp-3">{mem.summary}</p>
                  <p className="text-muted-foreground/60 mt-1">{mem.date_label}</p>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Selected reel preview strip */}
        {selectedItems.length > 0 && (
          <section className="rounded-2xl border border-primary/30 bg-primary/5 p-3 space-y-2">
            <p className="text-xs font-semibold text-primary">🎬 Montage — {selectedItems.length} image{selectedItems.length !== 1 ? "s" : ""} · {selectedItems.filter(i => i.animate).length} to animate</p>
            <div className="flex gap-2 overflow-x-auto pb-1 scrollbar-hide">
              {selectedItems.map(item => (
                <div key={item.id} className="flex-shrink-0 relative">
                  <img src={item.image_url} alt="" className="w-12 h-12 rounded-lg object-cover" />
                  {item.animate && item.full_prompt && (
                    <div className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-primary flex items-center justify-center">
                      <Zap className="w-2.5 h-2.5 text-primary-foreground" />
                    </div>
                  )}
                </div>
              ))}
            </div>
            <p className="text-[10px] text-muted-foreground/60">
              ⚡ = animate (image-to-video, source-locked) · no icon = static photo slide
            </p>
          </section>
        )}

        {/* ── PROVIDER TOGGLE + PRE-GENERATION PROOF ─────────────────────────── */}
        <section className="rounded-2xl border border-border bg-card p-4 space-y-3">
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-xs font-semibold text-foreground">Animation Provider</p>
              <p className="text-[10px] text-muted-foreground mt-0.5">Controls which engine handles image-to-video</p>
            </div>
            <button
              onClick={() => setUseExperimentalIdentityAnimation(v => !v)}
              className={`relative flex-shrink-0 w-11 h-6 rounded-full transition-colors ${useExperimentalIdentityAnimation ? 'bg-amber-500' : 'bg-secondary border border-border'}`}
            >
              <span className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform ${useExperimentalIdentityAnimation ? 'translate-x-5' : 'translate-x-0'}`} />
            </button>
          </div>

          {/* Active provider display */}
          <div className={`rounded-xl border px-3 py-2.5 space-y-1 ${useExperimentalIdentityAnimation ? 'border-amber-500/40 bg-amber-500/5' : 'border-blue-500/30 bg-blue-500/5'}`}>
            <div className="flex items-center gap-2">
              <div className={`w-2 h-2 rounded-full flex-shrink-0 ${useExperimentalIdentityAnimation ? 'bg-amber-400' : 'bg-blue-400'}`} />
              <p className="text-xs font-semibold text-foreground">
                {useExperimentalIdentityAnimation ? 'ComfyUI External (experimental)' : 'Base44 AI Gateway · Veo 3.1 Fast'}
              </p>
            </div>
            <p className="text-[10px] text-muted-foreground leading-relaxed">
              {useExperimentalIdentityAnimation
                ? 'Will call your external ComfyUI server (COMFYUI_SERVER_URL). If server is not configured or workflow fails, clips will be static slides with the exact server error recorded. No silent fallback to Base44.'
                : 'Uses the Base44 AI Gateway (Veo 3.1 Fast) with the photograph submitted as the explicit first frame, so the generated footage starts from that exact photograph. No external server required.'
              }
            </p>
            <p className="text-[10px] font-mono text-muted-foreground/70">
              use_experimental_identity_animation: {String(useExperimentalIdentityAnimation)}
            </p>
          </div>

          {useExperimentalIdentityAnimation && (
            <div className="rounded-lg border border-amber-500/20 bg-amber-500/5 px-3 py-2 space-y-1">
              <p className="text-[10px] font-semibold text-amber-400">ComfyUI requirements</p>
              <p className="text-[10px] text-amber-300/70 leading-relaxed">
                Secret <span className="font-mono">COMFYUI_SERVER_URL</span> must be set · 
                Models: <span className="font-mono">v1-5-pruned-emaonly.ckpt</span> + <span className="font-mono">mm_sd_v15_v2.ckpt</span> · 
                Nodes: ComfyUI-AnimateDiff-Evolved + ComfyUI-VideoHelperSuite · 
                Override model names via <span className="font-mono">COMFYUI_CHECKPOINT</span> / <span className="font-mono">COMFYUI_MOTION_MODULE</span>
              </p>
            </div>
          )}
        </section>
      </div>

      {/* Sticky Create Vid button */}
      <div className="fixed bottom-4 left-4 right-4 z-40">
        <button
          onClick={handleGenerate}
          disabled={selectedItems.length === 0 || jobSubmitting}
          className="w-full py-4 rounded-2xl bg-primary text-primary-foreground text-sm font-bold flex items-center justify-center gap-2 hover:bg-primary/90 transition-colors disabled:opacity-40 shadow-lg shadow-primary/30"
        >
          {jobSubmitting
            ? <><Loader2 className="w-4 h-4 animate-spin" /> Starting…</>
            : <><Sparkles className="w-4 h-4" /> Create Montage{selectedItems.length > 0 ? ` (${selectedItems.length} images)` : ""}</>
          }
        </button>
        {selectedItems.length === 0 && (
          <p className="text-center text-[10px] text-muted-foreground mt-2">Select at least one image</p>
        )}
      </div>
    </div>
  );
}