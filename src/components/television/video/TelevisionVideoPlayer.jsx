import React, { useEffect, useRef, useState } from "react";
import { Loader2, X, AlertTriangle } from "lucide-react";
import { mintVideoPlaybackUrl } from "@/lib/televisionVideoAwareness";
import { recordMomentActivity } from "@/lib/momentActivity";

/**
 * TelevisionVideoPlayer — an uploaded video, actually playing.
 *
 * It plays the real uploaded file: the same picture and the same sound the administrator
 * uploaded, with the browser's own play, pause, seeking, volume and fullscreen controls. No
 * still, thumbnail, description or simulated playback stands in for it.
 *
 * While it plays it reports how far it has got, so what a character knows is what has actually
 * played and not what is still to come.
 */
export default function TelevisionVideoPlayer({ video, onClose, onPositionChange, autoPlay = true }) {
  const elementRef = useRef(null);
  // How far it has got is reported once per whole second, not on every frame the browser
  // hands over, so nothing downstream is asked to rebuild itself several times a second.
  const lastReportedSecond = useRef(-1);
  const [url, setUrl] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    setUrl(null);
    setError(null);
    setLoading(true);
    if (!video?.video_file_uri) {
      setError("This video has no uploaded file.");
      setLoading(false);
      return () => { alive = false; };
    }
    mintVideoPlaybackUrl(video.video_file_uri)
      .then((signed) => {
        if (!alive) return;
        if (!signed) setError("The video could not be opened.");
        setUrl(signed);
      })
      .catch(() => { if (alive) setError("The video could not be opened."); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [video?.id, video?.video_file_uri]);

  // A closed set never keeps playing.
  useEffect(() => () => {
    const element = elementRef.current;
    if (element) element.pause();
  }, []);

  return (
    <div className="relative w-full h-full bg-black">
      {loading && (
        <div className="absolute inset-0 flex items-center justify-center">
          <Loader2 className="w-5 h-5 animate-spin text-white/60" />
        </div>
      )}

      {error && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 px-6 text-center">
          <AlertTriangle className="w-5 h-5 text-destructive" />
          <p className="text-xs text-white/70">{error}</p>
        </div>
      )}

      {url && (
        <video
          ref={elementRef}
          src={url}
          poster={video?.thumbnail_url || undefined}
          controls
          autoPlay={autoPlay}
          playsInline
          preload="metadata"
          onLoadedMetadata={(event) => {
            lastReportedSecond.current = 0;
            onPositionChange?.(event.currentTarget.currentTime || 0);
          }}
          onTimeUpdate={(event) => {
            const second = Math.floor(event.currentTarget.currentTime || 0);
            if (second === lastReportedSecond.current) return;
            lastReportedSecond.current = second;
            onPositionChange?.(event.currentTarget.currentTime || 0);
          }}
          onEnded={(event) => {
            lastReportedSecond.current = -1;
            onPositionChange?.(event.currentTarget.duration || 0);
            // The video played to its end — a complete watch.
            recordMomentActivity("tv_video_completed", {
              subjectId: video?.id,
              dedupKey: `tv_video_completed::${video?.id}`,
            });
          }}
          onError={() => setError("This video could not be played.")}
          className="w-full h-full bg-black"
        />
      )}

      {onClose && (
        <button
          onClick={onClose}
          title="Turn off"
          aria-label="Turn off"
          className="absolute top-2 right-2 p-2 min-h-11 min-w-11 rounded-lg bg-black/55 text-white/75 hover:text-white hover:bg-black/75 transition-colors"
        >
          <X className="w-4 h-4" />
        </button>
      )}
    </div>
  );
}