import React, { useCallback, useEffect, useRef, useState } from "react";
import { Play, Pause } from "lucide-react";

/**
 * ProtectedAudio — DiGiSideLife's own listening surface for a catalog recording.
 *
 * The recording is for LISTENING inside DiGiSideLife. A browser's own audio controls offer a
 * download from their overflow menu, so this element is never given them: playback is drawn
 * here, with play/pause, seeking and elapsed time, and nothing that produces a copy. The
 * element also refuses the browser's right-click menu, which is the other route to "Save
 * audio as", and asks for no download or picture-in-picture affordance.
 *
 * This is a listening interface, not a guarantee against a listener recording the sound from
 * their own device — nothing played through a speaker can be. What it removes is every
 * download the application itself could offer.
 */
export default function ProtectedAudio({
  src,
  autoPlay = false,
  onEnded,
  onPlay,
  onPause,
  onTimeUpdate,
  audioRef,
  className = "",
}) {
  const innerRef = useRef(null);
  const [playing, setPlaying] = useState(false);
  const [position, setPosition] = useState(0);
  const [duration, setDuration] = useState(0);

  const setRef = useCallback((el) => {
    innerRef.current = el;
    if (typeof audioRef === "function") audioRef(el);
    else if (audioRef) audioRef.current = el;
  }, [audioRef]);

  // A new recording starts its own position; the old one is not carried over.
  useEffect(() => {
    setPosition(0);
    setDuration(0);
  }, [src]);

  useEffect(() => {
    const el = innerRef.current;
    if (!el || !src || !autoPlay) return;
    el.play().catch(() => setPlaying(false));
  }, [src, autoPlay]);

  const toggle = () => {
    const el = innerRef.current;
    if (!el) return;
    if (el.paused) el.play().catch(() => setPlaying(false));
    else el.pause();
  };

  const seek = (event) => {
    const el = innerRef.current;
    const next = Number(event.target.value);
    if (!el || !Number.isFinite(next)) return;
    el.currentTime = next;
    setPosition(next);
  };

  const clock = (seconds) => {
    if (!Number.isFinite(seconds) || seconds <= 0) return "0:00";
    const whole = Math.floor(seconds);
    return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
  };

  return (
    <div
      className={`rounded-xl bg-secondary/60 border border-border px-2.5 py-2 select-none ${className}`}
      onContextMenu={(event) => event.preventDefault()}
    >
      <audio
        ref={setRef}
        src={src || undefined}
        preload="metadata"
        controlsList="nodownload noplaybackrate"
        disablePictureInPicture
        onPlay={() => { setPlaying(true); onPlay?.(); }}
        onPause={() => { setPlaying(false); onPause?.(); }}
        onEnded={() => { setPlaying(false); onEnded?.(); }}
        onLoadedMetadata={(event) => setDuration(event.currentTarget.duration || 0)}
        onDurationChange={(event) => setDuration(event.currentTarget.duration || 0)}
        onTimeUpdate={(event) => {
          const time = event.currentTarget.currentTime;
          setPosition(time);
          onTimeUpdate?.(time);
        }}
      />
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={toggle}
          aria-label={playing ? "Pause" : "Play"}
          className="p-1.5 rounded-full bg-primary text-primary-foreground hover:bg-primary/90 flex-shrink-0"
        >
          {playing
            ? <Pause className="w-3.5 h-3.5" fill="currentColor" />
            : <Play className="w-3.5 h-3.5" fill="currentColor" />}
        </button>
        <input
          type="range"
          min={0}
          max={Number.isFinite(duration) && duration > 0 ? duration : 0}
          step="0.5"
          value={Math.min(position, duration || 0)}
          onChange={seek}
          aria-label="Seek"
          className="flex-1 min-w-0 h-1 accent-primary cursor-pointer"
        />
        <span className="text-[10px] text-muted-foreground tabular-nums flex-shrink-0">
          {clock(position)} / {clock(duration)}
        </span>
      </div>
    </div>
  );
}