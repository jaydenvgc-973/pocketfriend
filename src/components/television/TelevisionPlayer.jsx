import React, { useEffect, useRef, useState } from "react";
import { Play, Pause, SkipBack, SkipForward, Volume2, VolumeX, X, Tv } from "lucide-react";

/**
 * TelevisionPlayer — the television set.
 *
 * A program is presented as coordinated picture, caption and voice: each segment holds a
 * frame (a publication photograph, a location image, or a branded title card), a lower-third
 * caption and spoken narration. The voice is the browser's own speech synthesis, so nothing
 * is rendered, generated or paid for at playback time, and a muted set still plays through
 * its segments on their own timing.
 *
 * It never fetches a program, never changes one, and never writes anything.
 */
export default function TelevisionPlayer({ program, onClose, compact = false }) {
  const segments = program?.segments || [];
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [muted, setMuted] = useState(false);
  const [progress, setProgress] = useState(0);
  const spokenRef = useRef(null);

  const segment = segments[index] || null;
  const atEnd = index >= segments.length - 1;

  // A different program starts from the beginning.
  useEffect(() => {
    setIndex(0);
    setProgress(0);
    setPlaying(true);
  }, [program?.id]);

  // The voice is never left running behind a closed set.
  useEffect(() => {
    return () => {
      if (typeof window !== "undefined" && window.speechSynthesis) window.speechSynthesis.cancel();
    };
  }, []);

  // ── Playing one segment: its voice, its timing, its progress ──
  useEffect(() => {
    if (!segment || !playing) return;
    if (typeof window !== "undefined" && window.speechSynthesis) window.speechSynthesis.cancel();
    setProgress(0);

    const ms = Math.max(4000, (segment.duration_seconds || 10) * 1000);
    let finished = false;

    const finish = () => {
      if (finished) return;
      finished = true;
      if (index < segments.length - 1) {
        setIndex((current) => current + 1);
      } else {
        setPlaying(false);
        setProgress(1);
      }
    };

    // The timer is the fallback: a muted set, or a device with no voice, still plays through.
    const timer = setTimeout(finish, ms + 2500);
    const tick = setInterval(() => {
      setProgress((value) => Math.min(1, value + 250 / ms));
    }, 250);

    if (!muted && typeof window !== "undefined" && window.speechSynthesis) {
      const text = segment.narration || segment.heading || "";
      if (text) {
        const utterance = new SpeechSynthesisUtterance(text);
        utterance.rate = 1;
        utterance.pitch = 1;
        utterance.onend = finish;
        utterance.onerror = () => {};
        spokenRef.current = utterance;
        window.speechSynthesis.speak(utterance);
      }
    }

    return () => {
      clearTimeout(timer);
      clearInterval(tick);
      if (typeof window !== "undefined" && window.speechSynthesis) window.speechSynthesis.cancel();
    };
  }, [index, playing, muted, segment, segments.length]);

  if (!program || segments.length === 0) {
    return (
      <div className="relative w-full h-full bg-black flex items-center justify-center">
        <p className="text-sm text-white/60">This program has nothing to show.</p>
      </div>
    );
  }

  const jump = (next) => {
    if (next < 0 || next >= segments.length) return;
    setIndex(next);
    setPlaying(true);
  };

  return (
    <div className="relative w-full h-full bg-black overflow-hidden">
      {/* ── THE PICTURE ── */}
      <div key={index} className="absolute inset-0 animate-in fade-in duration-700">
        {segment.image_url ? (
          <img src={segment.image_url} alt={segment.caption || segment.heading || ""} className="w-full h-full object-cover" />
        ) : (
          <div className="w-full h-full bg-gradient-to-br from-[#2b1b4d] via-[#12101a] to-black flex flex-col items-center justify-center px-6 text-center">
            <div className="flex items-end gap-1 mb-4">
              {[10, 20, 14, 26, 16, 22, 12].map((height, barIndex) => (
                <span
                  key={barIndex}
                  className="w-1.5 rounded-full bg-primary/70 animate-pulse"
                  style={{ height: `${playing ? height : 6}px`, animationDelay: `${barIndex * 120}ms` }}
                />
              ))}
            </div>
            <p className="text-[10px] tracking-[0.3em] text-white/40 uppercase mb-2">{program.channel || "DiGi"}</p>
            <h3 className="text-lg sm:text-2xl font-semibold text-white leading-tight line-clamp-3">
              {segment.heading || program.title}
            </h3>
          </div>
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-black via-black/25 to-black/40" />
      </div>

      {/* ── CHANNEL BUG ── */}
      <div className="absolute top-2 left-2 flex items-center gap-1.5 px-2 py-1 rounded bg-black/55 backdrop-blur-sm">
        <Tv className="w-3 h-3 text-primary" />
        <span className="text-[9px] font-semibold tracking-widest text-white/85 uppercase">{program.channel || "DiGi"}</span>
        <span className="w-1 h-1 rounded-full bg-red-500 animate-pulse" />
      </div>

      {onClose && (
        <button
          onClick={onClose}
          title="Turn off"
          className="absolute top-2 right-2 p-1.5 rounded-lg bg-black/55 text-white/75 hover:text-white hover:bg-black/75 transition-colors"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      )}

      {/* ── CONTROLS + LOWER THIRD ──────────────────────────────────────────────
          One stacked block anchored to the bottom of the picture. The controls sit in their
          own row above the captions, so a longer performance description can never grow up
          underneath them and cover them — the two always keep their own space on a phone. */}
      <div className="absolute left-0 right-0 bottom-0 bg-gradient-to-t from-black via-black/70 to-transparent pt-6">
        <div className="flex items-center justify-end gap-1 px-2 pb-1">
          <button onClick={() => jump(index - 1)} title="Previous" className="p-1.5 rounded-lg bg-black/55 text-white/75 hover:text-white">
            <SkipBack className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => {
              if (atEnd && !playing) jump(0);
              else setPlaying((value) => !value);
            }}
            title={playing ? "Pause" : "Play"}
            className="p-2 rounded-full bg-primary text-primary-foreground hover:bg-primary/90"
          >
            {playing ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
          </button>
          <button onClick={() => jump(index + 1)} title="Next" className="p-1.5 rounded-lg bg-black/55 text-white/75 hover:text-white">
            <SkipForward className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => setMuted((value) => !value)}
            title={muted ? "Sound on" : "Mute"}
            className="p-1.5 rounded-lg bg-black/55 text-white/75 hover:text-white"
          >
            {muted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
          </button>
        </div>

        <div className="px-3 pb-2">
          {segment.heading && (
            <div className="inline-block max-w-full">
              <p className="text-[9px] tracking-widest text-primary uppercase mb-0.5">{segment.speaker || program.title}</p>
              <h4 className="text-xs sm:text-sm font-semibold text-white leading-snug line-clamp-1">{segment.heading}</h4>
              {segment.on_screen_text && (
                <p className="text-[10px] text-white/60 line-clamp-1">{segment.on_screen_text}</p>
              )}
            </div>
          )}
          <p className={`mt-1 text-xs text-white/85 leading-relaxed ${compact ? "line-clamp-2" : "line-clamp-3"}`}>
            {segment.narration}
          </p>

          {/* Progress through the program */}
          <div className="mt-1.5 flex items-center gap-1">
            {segments.map((s, i) => (
              <button
                key={i}
                onClick={() => jump(i)}
                title={s.heading || `Segment ${i + 1}`}
                className="flex-1 h-0.5 rounded-full bg-white/25 overflow-hidden"
              >
                <span
                  className="block h-full bg-primary"
                  style={{ width: i < index ? "100%" : i === index ? `${Math.round(progress * 100)}%` : "0%" }}
                />
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}