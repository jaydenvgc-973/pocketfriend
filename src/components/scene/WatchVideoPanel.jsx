import React, { useEffect, useState } from "react";
import { X, Play, AlertTriangle, Tv, Loader2, Film } from "lucide-react";
import { Button } from "@/components/ui/button";
import { base44 } from "@/api/base44Client";
import { sanitizeVideoInput } from "@/lib/videoEmbedSanitizer";
import { analyzeSharedLinkForCharacter } from "@/lib/analyzeLinkForCharacterContext";
import TelevisionVideoPlayer from "@/components/television/video/TelevisionVideoPlayer";
import { buildVideoAwarenessContext } from "@/lib/televisionVideoAwareness";
import { listPersonalVideosPage } from "@/lib/personalVideos";

/**
 * WatchVideoPanel
 *
 * Renders inside the Scene media area when the user activates Watch Video mode.
 * Accepts a URL or iframe embed code, sanitizes it (extracts safe src only),
 * and renders either an <iframe> (YouTube/Vimeo/Dailymotion) or a <video>
 * (direct MP4/WebM). The URL is NEVER persisted to a database or entity —
 * it lives only in local component state for the current viewing session.
 *
 * Props:
 *   onClose  — exits Watch Video mode, returns media area to scene image
 *   onStarted — optional callback when a valid video begins playing
 *                 (used to add a lightweight scene activity entry)
 *   onStopped — optional callback when the user closes the panel
 */
export default function WatchVideoPanel({ onClose, onStarted, onStopped, onAnalysisComplete, onWatchPosition }) {
  const [rawInput, setRawInput] = useState("");
  const [sanitized, setSanitized] = useState(null); // { valid, provider, embedUrl, type }
  const [error, setError] = useState(null);
  const [title, setTitle] = useState("");
  const [videoType, setVideoType] = useState("");
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [televisionVideo, setTelevisionVideo] = useState(null);
  // A saved Memory Montage is presented to fill the media area, while an uploaded Digi TV
  // programme keeps its own letterboxed presentation. Both are the same player.
  const [watchingPersonalVideo, setWatchingPersonalVideo] = useState(false);
  const [televisionVideos, setTelevisionVideos] = useState([]);
  // The account's own saved montages, offered beside the published videos. Only this account's
  // are ever listed, and the file itself stays private to it.
  const [personalVideos, setPersonalVideos] = useState([]);
  const [personalCursor, setPersonalCursor] = useState(null);
  const [personalHasMore, setPersonalHasMore] = useState(false);
  const [loadingMorePersonal, setLoadingMorePersonal] = useState(false);

  // The videos actually published to Digi TV, so a room can watch one of those instead of a
  // pasted link. They play their own uploaded file, and what the characters know of one is
  // what has actually played so far — never the whole video in advance.
  useEffect(() => {
    let alive = true;
    base44.entities.TelevisionVideo.filter({ is_published: true }, "-published_at", 40)
      .then((list) => { if (alive) setTelevisionVideos(list || []); })
      .catch(() => {});
    listPersonalVideosPage({ limit: 20 })
      .then((page) => {
        if (!alive) return;
        setPersonalVideos(page.items);
        setPersonalCursor(page.nextCursor);
        setPersonalHasMore(page.hasMore);
      })
      .catch(() => {});
    return () => { alive = false; };
  }, []);

  const loadMorePersonal = async () => {
    if (!personalHasMore || loadingMorePersonal) return;
    setLoadingMorePersonal(true);
    try {
      const page = await listPersonalVideosPage({ limit: 20, cursor: personalCursor });
      setPersonalVideos((current) => {
        const seen = new Set(current.map((video) => video.id));
        return [...current, ...page.items.filter((video) => !seen.has(video.id))];
      });
      setPersonalCursor(page.nextCursor);
      setPersonalHasMore(page.hasMore);
    } catch (_) {
      // A failed page is simply not added; the videos already listed stay usable.
    } finally {
      setLoadingMorePersonal(false);
    }
  };

  const startTelevisionVideo = (video, { personal = false } = {}) => {
    setWatchingPersonalVideo(personal);
    setTelevisionVideo(video);
    onStarted?.({ provider: "digitv", title: video.title, televisionVideo: video });
    onAnalysisComplete?.({
      linkAnalysisContext: buildVideoAwarenessContext(video, 0),
      linkData: { title: video.title },
      title: video.title,
    });
  };

  const handleLoad = async () => {
    const result = sanitizeVideoInput(rawInput);
    if (!result.valid) {
      setError(result.error);
      setSanitized(null);
      return;
    }
    setError(null);
    setSanitized(result);

    // Immediately notify Scene so the video starts playing and the watch party begins.
    if (onStarted) {
      onStarted({
        provider: result.provider,
        title: title.trim() || null,
        videoType: videoType.trim() || null,
        linkAnalysisContext: null, // updated when analysis completes
      });
    }

    // Route through the EXISTING Chat/Text shared-link analysis pipeline.
    // This is the same analyzeSharedLinkForCharacter() used by Chat/Text —
    // not a Scene-specific duplicate. Characters receive the same structured
    // understanding (title, transcript, captions, metadata) they would in Chat.
    setIsAnalyzing(true);
    try {
      const { linkAnalysisContext, linkData } = await analyzeSharedLinkForCharacter({
        url: result.originalUrl,
      });
      if (onAnalysisComplete) {
        onAnalysisComplete({
          linkAnalysisContext,
          linkData,
          title: linkData?.title || title.trim() || null,
        });
      }
    } catch (err) {
      console.warn("[WatchVideoPanel] Link analysis failed:", err?.message);
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleClose = () => {
    setSanitized(null);
    setTelevisionVideo(null);
    setWatchingPersonalVideo(false);
    setRawInput("");
    setTitle("");
    setVideoType("");
    setError(null);
    if (onStopped) onStopped();
    onClose();
  };

  return (
    <div className="w-full h-full bg-black flex flex-col">
      {/* Top bar */}
      <div className="flex items-center justify-between px-3 py-2 bg-black/90 border-b border-zinc-800 flex-shrink-0">
        <div className="flex items-center gap-2 text-white">
          <Tv className="w-4 h-4 text-primary" />
          <span className="text-xs font-medium">Watch Party</span>
        </div>
        <button
          onClick={handleClose}
          className="p-1.5 rounded-lg text-white/70 hover:text-white hover:bg-white/10 transition-colors"
          title="Close Watch Video"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Input form — shown until a valid video is loaded */}
      {!sanitized && !televisionVideo && (
        <div className="flex-1 overflow-y-auto px-4 py-4 space-y-3">
          <div className="text-center space-y-1">
            <p className="text-sm text-white/90 font-medium">Watch something together</p>
            <p className="text-[11px] text-white/50">
               Paste any publicly accessible video link — YouTube, Vimeo, news articles with embedded video, business or personal websites with HTML5 video, HLS/DASH streams, or direct MP4/WebM links. Any public HTTPS URL is accepted; the link is not saved permanently.
            </p>
          </div>

          <input
            type="url"
            value={rawInput}
            onChange={(e) => setRawInput(e.target.value)}
            placeholder="Paste any public video link…"
            className="w-full px-3 py-2.5 rounded-xl bg-zinc-900 border border-zinc-700 text-white text-sm placeholder:text-zinc-500 focus:outline-none focus:border-primary"
          />

          <div className="grid grid-cols-2 gap-2">
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Title / label (optional)"
              className="px-3 py-2 rounded-xl bg-zinc-900 border border-zinc-700 text-white text-xs placeholder:text-zinc-500 focus:outline-none focus:border-primary"
            />
            <input
              type="text"
              value={videoType}
              onChange={(e) => setVideoType(e.target.value)}
              placeholder="Type: movie, game, tutorial…"
              className="px-3 py-2 rounded-xl bg-zinc-900 border border-zinc-700 text-white text-xs placeholder:text-zinc-500 focus:outline-none focus:border-primary"
            />
          </div>

          {error && (
            <div className="flex items-start gap-2 px-3 py-2 rounded-lg bg-red-500/10 border border-red-500/30">
              <AlertTriangle className="w-4 h-4 text-red-400 flex-shrink-0 mt-0.5" />
              <p className="text-xs text-red-300">{error}</p>
            </div>
          )}

          <Button
            onClick={handleLoad}
            disabled={!rawInput.trim()}
            className="w-full rounded-xl"
            size="sm"
          >
            <Play className="w-4 h-4 mr-1.5" />
            Start Watching
          </Button>

          <p className="text-[10px] text-white/40 text-center leading-relaxed">
            Characters will understand the video through the same link analysis
            used in Chat — they can discuss what they genuinely learn from it.
          </p>

          {personalVideos.length > 0 && (
            <div className="pt-3 border-t border-zinc-800 space-y-2">
              <div className="flex items-center gap-1.5">
                <Film className="w-3.5 h-3.5 text-primary" />
                <p className="text-xs font-medium text-white/90">Your Personal Videos</p>
              </div>
              <p className="text-[11px] text-white/45">
                Memory Montages you have saved. Only you can play these; everyone watching sees
                what has actually played so far.
              </p>
              <div className="space-y-1.5">
                {personalVideos.map((video) => (
                  <button
                    key={video.id}
                    onClick={() => startTelevisionVideo(video, { personal: true })}
                    className="w-full flex items-center gap-2 p-1.5 rounded-lg bg-zinc-900 border border-zinc-800 hover:border-primary/50 text-left"
                  >
                    <span className="w-12 h-8 rounded bg-black overflow-hidden flex-shrink-0">
                      {video.thumbnail_url
                        ? <img src={video.thumbnail_url} alt="" className="w-full h-full object-cover" />
                        : <span className="w-full h-full flex items-center justify-center"><Film className="w-3 h-3 text-white/30" /></span>}
                    </span>
                    <span className="flex-1 min-w-0">
                      <span className="block text-xs text-white truncate">{video.title}</span>
                      <span className="block text-[10px] text-white/45 truncate">{video.source_month_label || "Personal video"}</span>
                    </span>
                    <Play className="w-3.5 h-3.5 text-primary flex-shrink-0" />
                  </button>
                ))}
              </div>
              {personalHasMore && (
                <button
                  onClick={loadMorePersonal}
                  disabled={loadingMorePersonal}
                  className="w-full min-h-11 rounded-lg border border-zinc-800 text-[11px] text-white/60 hover:text-white/90 disabled:opacity-50"
                >
                  {loadingMorePersonal ? "Loading…" : "Load more videos"}
                </button>
              )}
            </div>
          )}

          {televisionVideos.length > 0 && (
            <div className="pt-3 border-t border-zinc-800 space-y-2">
              <div className="flex items-center gap-1.5">
                <Film className="w-3.5 h-3.5 text-primary" />
                <p className="text-xs font-medium text-white/90">Or watch something from Digi TV</p>
              </div>
              <p className="text-[11px] text-white/45">
                Uploaded videos play here for everyone. Characters only know what has actually
                played, so nothing later in the video is spoiled.
              </p>
              <div className="space-y-1.5">
                {televisionVideos.map((video) => (
                  <button
                    key={video.id}
                    onClick={() => startTelevisionVideo(video)}
                    className="w-full flex items-center gap-2 p-1.5 rounded-lg bg-zinc-900 border border-zinc-800 hover:border-primary/50 text-left"
                  >
                    <span className="w-12 h-8 rounded bg-black overflow-hidden flex-shrink-0">
                      {video.thumbnail_url
                        ? <img src={video.thumbnail_url} alt="" className="w-full h-full object-cover" />
                        : <span className="w-full h-full flex items-center justify-center"><Film className="w-3 h-3 text-white/30" /></span>}
                    </span>
                    <span className="flex-1 min-w-0">
                      <span className="block text-xs text-white truncate">{video.title}</span>
                      <span className="block text-[10px] text-white/45 truncate">{video.performing_artist || "Digi TV"}</span>
                    </span>
                    <Play className="w-3.5 h-3.5 text-primary flex-shrink-0" />
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Analyzing indicator */}
      {isAnalyzing && sanitized && (
        <div className="px-3 py-1.5 bg-primary/10 border-b border-primary/20 flex items-center gap-2 flex-shrink-0">
          <Loader2 className="w-3 h-3 text-primary animate-spin" />
          <span className="text-[11px] text-primary/80">Analyzing video so characters can discuss it…</span>
        </div>
      )}

      {/* A Digi TV video plays its own uploaded file, and reports how far it has got so what
          the characters know stays level with what has actually played. */}
      {televisionVideo && (
        // The video is held inside the scene's own media area, whichever video it is: a Memory
        // Montage is a tall vertical file, so it is letterboxed in this frame rather than being
        // allowed to take its own height and push the conversation off the screen.
        <div className="flex-1 relative min-h-0">
          <div className="absolute inset-0">
            <TelevisionVideoPlayer
              video={televisionVideo}
              fit={watchingPersonalVideo ? "cover" : "contain"}
              onPositionChange={(position) => onWatchPosition?.(position)}
            />
          </div>
        </div>
      )}

      {/* Video player — iframe for providers, video tag for direct media */}
      {sanitized && !televisionVideo && (
        <div className="flex-1 relative min-h-0">
          <div className="absolute inset-0">
          {sanitized.type === "iframe" ? (
            <iframe
              src={sanitized.embedUrl}
              className="w-full h-full"
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen"
              allowFullScreen
              title="Watch party video"
              referrerPolicy="strict-origin-when-cross-origin"
            />
          ) : (
            <video
              src={sanitized.embedUrl}
              className="w-full h-full"
              controls
              playsInline
            />
          )}
          </div>
        </div>
      )}
    </div>
  );
}