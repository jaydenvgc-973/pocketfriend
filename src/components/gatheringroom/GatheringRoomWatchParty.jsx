import React, { useState, useEffect } from "react";
import { X, Play, AlertTriangle, Tv, Loader2, Video, Square, Eye, EyeOff, ChevronUp, ChevronDown, Share2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { sanitizeVideoInput } from "@/lib/videoEmbedSanitizer";
import { base44 } from "@/api/base44Client";
import TelevisionPlayer from "@/components/television/TelevisionPlayer";

/**
 * GatheringRoomWatchParty
 *
 * Reuses the EXACT Scenes video path:
 *   - same sanitizeVideoInput sanitizer (all providers, same acceptance rules)
 *   - same player rendering: <iframe> for iframe-type, <video> for direct media
 *   - same allow/referrerPolicy attributes as WatchVideoPanel
 *
 * Three independent local UI states (all local — never affect other occupants):
 *   1. isSceneCollapsed — whether the scene image area is collapsed
 *   2. isWatching — whether the video player is open on this screen
 *   3. showInputPanel — whether the start-watch-party form is open (controlled by parent)
 *
 * Shared room media state lives on GatheringRoom.active_media (propagated via realtime).
 *
 * Collapsing the scene image or closing the player is LOCAL only.
 * Stopping the watch party (onStopWatchParty) clears shared media for everyone.
 */
export default function GatheringRoomWatchParty({
  room,
  isInRoom,
  showInputPanel,
  onCloseInputPanel,
  onStartWatchParty,
  onStopWatchParty,
  onShareImage,
}) {
  const [isWatching, setIsWatching] = useState(false);
  const [isSceneCollapsed, setIsSceneCollapsed] = useState(false);
  const [rawInput, setRawInput] = useState("");
  const [title, setTitle] = useState("");
  const [videoType, setVideoType] = useState("");
  const [error, setError] = useState(null);
  const [isStarting, setIsStarting] = useState(false);

  const activeMedia = room?.active_media;
  // Shared media is watchable whether it is a pasted video link or a DiGiSideLife program.
  const isProgram = activeMedia?.media_type === "program" && !!activeMedia?.program_id;
  const hasActiveVideo = !!activeMedia && (isProgram || (activeMedia.media_type === "video" && !!activeMedia.url));
  const sceneImage = room?.scene_image_url || room?.image_url;
  const [programs, setPrograms] = useState([]);
  const [activeProgram, setActiveProgram] = useState(null);

  // Reset local states when shared media is cleared by anyone.
  useEffect(() => {
    if (!hasActiveVideo) setIsWatching(false);
  }, [hasActiveVideo]);

  // The guide is read when the panel opens — opening it changes nothing.
  useEffect(() => {
    if (!showInputPanel) return;
    let cancelled = false;
    base44.entities.TelevisionProgram.list("-created_date", 12)
      .then((list) => { if (!cancelled) setPrograms(list || []); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [showInputPanel]);

  // Everyone in the room watches the same program record.
  useEffect(() => {
    if (!isProgram) { setActiveProgram(null); return; }
    let cancelled = false;
    base44.entities.TelevisionProgram.get(activeMedia.program_id)
      .then((record) => { if (!cancelled) setActiveProgram(record); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [isProgram, activeMedia?.program_id]);

  // ── Start a watch party — same sanitizer + same provider handling as Scenes ──
  const handleStart = async () => {
    const result = sanitizeVideoInput(rawInput);
    if (!result.valid) {
      setError(result.error);
      return;
    }
    setError(null);
    setIsStarting(true);
    try {
      await onStartWatchParty({
        url: result.embedUrl,
        title: title.trim() || null,
        embed_type: result.type,
        provider: result.provider,
        video_type: videoType.trim() || null,
      });
      setIsWatching(true);
      setIsSceneCollapsed(false);
      setRawInput("");
      setTitle("");
      setVideoType("");
      onCloseInputPanel();
    } catch (err) {
      setError("Failed to start watch party");
    }
    setIsStarting(false);
  };

  // ── Start watching a DiGiSideLife program — the same shared media state as a video link ──
  const startProgram = async (program) => {
    setIsStarting(true);
    setError(null);
    try {
      await onStartWatchParty({ media_type: "program", program_id: program.id, title: program.title });
      setIsWatching(true);
      setIsSceneCollapsed(false);
      onCloseInputPanel();
    } catch (err) {
      setError("Failed to start watch party");
    }
    setIsStarting(false);
  };

  const handleCloseInput = () => {
    setRawInput("");
    setTitle("");
    setVideoType("");
    setError(null);
    onCloseInputPanel();
  };

  // The video player is independent of scene collapse — it stays visible when watching.
  const showVideoPlayer = hasActiveVideo && isWatching && !showInputPanel;
  const showSceneImage = !showVideoPlayer && !showInputPanel && !isSceneCollapsed;
  const showCollapsedBar = !showVideoPlayer && !showInputPanel && isSceneCollapsed;

  return (
    <>
      {/* ── Scene / Player area ──────────────────────────────────────────────────────
          The image keeps its established full-width, centred presentation, but it is now
          allowed to give height back on a short screen (landscape phone, open keyboard)
          so the header and the message toolbar always stay on screen. ── */}
      <div className={showCollapsedBar ? "flex-shrink-0" : "flex-shrink min-h-[80px] h-44 sm:h-56"}>
        {showCollapsedBar && (
          <div className="h-9 flex items-center justify-between px-4 bg-secondary border-b border-border">
            <span className="text-[11px] text-muted-foreground truncate">
              {hasActiveVideo ? `🎬 ${activeMedia.title || "Watch party active"}` : "Scene collapsed"}
            </span>
            <button
              onClick={() => setIsSceneCollapsed(false)}
              className="flex items-center gap-1 text-[11px] text-primary hover:text-primary/80 transition-colors"
            >
              Show <ChevronDown className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {(showSceneImage || showVideoPlayer || showInputPanel) && (
          <div className="relative w-full h-full overflow-hidden bg-black">
            {/* Input panel — same form fields and sanitizer as WatchVideoPanel */}
            {showInputPanel && (
              <div className="absolute inset-0 z-20 bg-black flex flex-col">
                <div className="flex items-center justify-between px-3 py-2 bg-black/90 border-b border-zinc-800 flex-shrink-0">
                  <div className="flex items-center gap-2 text-white">
                    <Tv className="w-4 h-4 text-primary" />
                    <span className="text-xs font-medium">Watch Party</span>
                  </div>
                  <button onClick={handleCloseInput} className="p-1.5 rounded-lg text-white/70 hover:text-white hover:bg-white/10 transition-colors">
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <div className="flex-1 overflow-y-auto px-4 py-4 space-y-3">
                  <div className="text-center space-y-1">
                    <p className="text-sm text-white/90 font-medium">Watch something together</p>
                    <p className="text-[11px] text-white/50">
                      Paste any publicly accessible video link — YouTube, Vimeo, news articles with embedded video, or direct MP4/WebM. Everyone in the room can choose to watch.
                    </p>
                  </div>
                  <input type="url" value={rawInput} onChange={(e) => setRawInput(e.target.value)}
                    placeholder="Paste any public video link…"
                    className="w-full px-3 py-2.5 rounded-xl bg-zinc-900 border border-zinc-700 text-white text-sm placeholder:text-zinc-500 focus:outline-none focus:border-primary" />
                  <div className="grid grid-cols-2 gap-2">
                    <input type="text" value={title} onChange={(e) => setTitle(e.target.value)}
                      placeholder="Title / label (optional)"
                      className="px-3 py-2 rounded-xl bg-zinc-900 border border-zinc-700 text-white text-xs placeholder:text-zinc-500 focus:outline-none focus:border-primary" />
                    <input type="text" value={videoType} onChange={(e) => setVideoType(e.target.value)}
                      placeholder="Type: movie, game, tutorial…"
                      className="px-3 py-2 rounded-xl bg-zinc-900 border border-zinc-700 text-white text-xs placeholder:text-zinc-500 focus:outline-none focus:border-primary" />
                  </div>
                  {error && (
                    <div className="flex items-start gap-2 px-3 py-2 rounded-lg bg-red-500/10 border border-red-500/30">
                      <AlertTriangle className="w-4 h-4 text-red-400 flex-shrink-0 mt-0.5" />
                      <p className="text-xs text-red-300">{error}</p>
                    </div>
                  )}
                  <Button onClick={handleStart} disabled={!rawInput.trim() || isStarting} className="w-full rounded-xl" size="sm">
                    {isStarting ? <><Loader2 className="w-4 h-4 mr-1.5 animate-spin" /> Starting…</> : <><Play className="w-4 h-4 mr-1.5" /> Start Watching</>}
                  </Button>

                  {/* ── DiGiSideLife television — the same programs, played for the room ── */}
                  <div className="pt-3 mt-1 border-t border-zinc-800 space-y-2">
                    <div className="flex items-center gap-1.5 text-white/80">
                      <Tv className="w-3.5 h-3.5 text-primary" />
                      <p className="text-[11px] font-medium">Or watch DiGiSideLife TV</p>
                    </div>
                    {programs.length === 0 ? (
                      <p className="text-[10px] text-white/40">Nothing is scheduled yet. Programs can be put on air from Television.</p>
                    ) : (
                      <div className="space-y-1.5 max-h-40 overflow-y-auto">
                        {programs.map((program) => (
                          <button
                            key={program.id}
                            onClick={() => startProgram(program)}
                            disabled={isStarting}
                            className="w-full text-left px-2.5 py-1.5 rounded-lg bg-zinc-900 border border-zinc-800 hover:border-primary/60 transition-colors disabled:opacity-60"
                          >
                            <p className="text-[11px] text-white truncate">{program.title}</p>
                            <p className="text-[9px] text-white/50 truncate">
                              {program.channel}{program.kind === "weekly_broadcast" ? " · The Weekly Broadcast" : ""}
                            </p>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* Player — EXACT same rendering as WatchVideoPanel */}
            {showVideoPlayer && (
              <div className="absolute inset-0">
                {isProgram ? (
                  <TelevisionPlayer program={activeProgram} compact onClose={() => setIsWatching(false)} />
                ) : activeMedia.embed_type === "iframe" ? (
                  <iframe
                    src={activeMedia.url}
                    className="w-full h-full"
                    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen"
                    allowFullScreen
                    title="Watch party"
                    referrerPolicy="strict-origin-when-cross-origin"
                  />
                ) : (
                  <video src={activeMedia.url} className="w-full h-full" controls playsInline />
                )}
                {/* Local close button — does NOT stop the room watch party */}
                <button
                  onClick={() => setIsWatching(false)}
                  className="absolute top-2 right-2 p-1.5 rounded-lg bg-black/70 text-white/80 hover:text-white hover:bg-black/90 transition-colors z-10"
                  title="Close player (room watch party stays active)"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}

            {/* Scene image — shown when no video, or when video is active but user chose not to watch */}
            {showSceneImage && (
              <>
                {sceneImage ? (
                  <img src={sceneImage} alt={room?.name || ""} className="w-full h-full object-cover" />
                ) : (
                  <div className="w-full h-full bg-gradient-to-br from-primary/20 via-secondary to-background flex items-center justify-center">
                    <Tv className="w-12 h-12 text-muted-foreground/40" />
                  </div>
                )}
                <div className="absolute inset-0 bg-gradient-to-t from-background via-background/30 to-transparent" />

                {/* "Watch" button overlay — when shared media is active but this user isn't watching */}
                {hasActiveVideo && !isWatching && (
                  <button
                    onClick={() => setIsWatching(true)}
                    className="absolute inset-0 flex items-center justify-center group"
                  >
                    <div className="flex flex-col items-center gap-2 bg-black/60 backdrop-blur-sm rounded-2xl px-6 py-4 group-hover:bg-black/70 transition-colors">
                      <div className="w-12 h-12 rounded-full bg-primary flex items-center justify-center">
                        <Play className="w-6 h-6 text-primary-foreground" fill="currentColor" />
                      </div>
                      <p className="text-sm text-white font-medium">{activeMedia.title || "Watch Party"}</p>
                      <p className="text-[10px] text-white/60">Tap to watch together</p>
                    </div>
                  </button>
                )}

                {room?.description && !hasActiveVideo && (
                  <p className="absolute bottom-2 left-4 right-4 text-xs text-foreground/70 line-clamp-2">{room.description}</p>
                )}
              </>
            )}

            {/* Share + Collapse buttons — only on scene image, not on video player or input panel */}
            {showSceneImage && (
              <div className="absolute top-2 right-2 flex items-center gap-1.5 z-10">
                {isInRoom && sceneImage && onShareImage && (
                  <button
                    onClick={onShareImage}
                    className="p-1.5 rounded-lg bg-black/50 text-white/70 hover:text-white hover:bg-black/70 transition-colors"
                    title="Share room image"
                  >
                    <Share2 className="w-4 h-4" />
                  </button>
                )}
                <button
                  onClick={() => setIsSceneCollapsed(true)}
                  className="p-1.5 rounded-lg bg-black/50 text-white/70 hover:text-white hover:bg-black/70 transition-colors"
                  title="Collapse scene image"
                >
                  <ChevronUp className="w-4 h-4" />
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* ── Active media bar — shared room media state ── */}
      {hasActiveVideo && (
        <div className="flex-shrink-0 px-4 py-2 bg-secondary/50 border-b border-border flex items-center gap-2">
          <Video className="w-4 h-4 text-primary flex-shrink-0" />
          <div className="flex-1 min-w-0">
            <p className="text-xs font-medium text-foreground truncate">{activeMedia.title || "Watch Party"}</p>
            <p className="text-[10px] text-muted-foreground">
              Started by {activeMedia.started_by_participant_name}
              {isWatching ? " · You're watching" : " · Available to watch"}
            </p>
          </div>
          {/* Local viewing toggle — independent per user */}
          {isInRoom && (
            <button
              onClick={() => setIsWatching(w => !w)}
              className="p-1.5 rounded-lg text-muted-foreground hover:text-primary hover:bg-primary/10 transition-colors"
              title={isWatching ? "Close player" : "Watch"}
            >
              {isWatching ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
            </button>
          )}
          {/* Stop Watch Party — shared action, clears media for everyone */}
          {isInRoom && (
            <button
              onClick={onStopWatchParty}
              className="p-1.5 rounded-lg text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-colors"
              title="Stop watch party for everyone"
            >
              <Square className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      )}
    </>
  );
}