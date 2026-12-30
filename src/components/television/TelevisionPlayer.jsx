import React, { useEffect, useMemo, useRef, useState } from "react";
import { Play, Pause, SkipBack, SkipForward, Volume2, VolumeX, X, Tv } from "lucide-react";
import { base44 } from "@/api/base44Client";
import { recordMomentActivity } from "@/lib/momentActivity";
import {
  loadVoices,
  buildVoiceAssignments,
  splitForSpeech,
  estimateSpeechMs,
} from "@/lib/televisionSpeech";

/**
 * TelevisionPlayer — the television set.
 *
 * A program is presented as coordinated picture, caption and voice. Two things are the point
 * of this component:
 *
 *   1. A segment stays on screen until its narration has actually finished. The program
 *      advances on the voice's own completion, never on a fixed slide length, so nothing is
 *      cut off — including the final segment, which finishes before the program ends. A timer
 *      is used only when there is no voice to wait for (muted, or no speech engine), and the
 *      frame then holds for its own stated duration.
 *
 *   2. Each speaker is heard in their own voice. Voices are assigned per speaker (see
 *      televisionSpeech), and an established character keeps the voice their record already
 *      assigns them.
 *
 * It never fetches a program, never changes one, and never writes anything.
 */
export default function TelevisionPlayer({ program, onClose, compact = false }) {
  const segments = program?.segments || [];
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [muted, setMuted] = useState(false);
  const [progress, setProgress] = useState(0);
  const [voices, setVoices] = useState([]);
  const [voiceProfiles, setVoiceProfiles] = useState({});

  // The index is clamped to the program actually on screen. Opening a shorter program while a
  // longer one was still playing used to leave the set pointing past its own last segment,
  // which is what crashed the page.
  const safeIndex = Math.min(index, Math.max(0, segments.length - 1));
  const segment = segments[safeIndex] || null;
  const atEnd = safeIndex >= segments.length - 1;

  // Every distinct person who speaks in this program.
  const speakers = useMemo(() => {
    const names = segments.map((s) => s.speaker || program?.host_name).filter(Boolean);
    return [...new Set(names)];
  }, [segments, program?.host_name]);

  const assignments = useMemo(
    () => buildVoiceAssignments(speakers, voices, voiceProfiles),
    [speakers, voices, voiceProfiles],
  );

  // Read through a ref inside playback, so a late-arriving voice list never restarts a segment
  // that is already being spoken.
  const assignmentsRef = useRef(assignments);
  useEffect(() => { assignmentsRef.current = assignments; }, [assignments]);

  // The device's voices.
  useEffect(() => {
    let alive = true;
    loadVoices().then((list) => { if (alive) setVoices(list); });
    return () => { alive = false; };
  }, []);

  // The voice each established character already has, for the people this program concerns.
  useEffect(() => {
    const ids = (program?.related_character_ids || []).filter(Boolean);
    setVoiceProfiles({});
    if (ids.length === 0) return;
    let alive = true;
    base44.entities.Character.filter({ id: { $in: ids } }, null, 20)
      .then((list) => {
        if (!alive) return;
        const map = {};
        (list || []).forEach((character) => {
          if (character?.name && character?.voice_name) map[character.name] = character.voice_name;
        });
        setVoiceProfiles(map);
      })
      .catch(() => {});
    return () => { alive = false; };
  }, [program?.id]);

  // A different program starts from the beginning.
  useEffect(() => {
    setIndex(0);
    setProgress(0);
    setPlaying(true);
  }, [program?.id]);

  // The voice is never left running behind a closed set.
  useEffect(() => () => {
    if (typeof window !== "undefined" && window.speechSynthesis) window.speechSynthesis.cancel();
  }, []);

  // ── ONE SEGMENT: ITS VOICE, ITS COMPLETION, ITS PROGRESS ─────────────────
  useEffect(() => {
    if (!segment || !playing) return;

    const synthesis = typeof window !== "undefined" ? window.speechSynthesis : null;
    const speakerKey = segment.speaker || program?.host_name || program?.title || "presenter";
    const assignment = assignmentsRef.current.get(speakerKey);
    const text = String(segment.narration || segment.heading || "").trim();
    const chunks = splitForSpeech(text);
    const rate = assignment?.rate ?? 1;
    const estimate = estimateSpeechMs(text, rate);

    let finished = false;
    let started = false;
    let startTimer = null;
    let guardTimer = null;

    const finish = () => {
      if (finished) return;
      finished = true;
      setProgress(1);
      if (safeIndex < segments.length - 1) {
        setIndex((current) => current + 1);
      } else {
        // The last segment finished, so the program itself has played to its end — a complete
        // watch, which is what the objective asks for. The completion is the activity.
        setPlaying(false);
        recordMomentActivity("tv_program_completed", {
          subjectId: program?.id,
          dedupKey: `tv_program_completed::${program?.id}`,
        });
      }
    };

    setProgress(0);
    const startedAt = Date.now();
    const tick = setInterval(() => {
      if (finished) return;
      setProgress((current) => Math.max(current, Math.min(0.98, (Date.now() - startedAt) / estimate)));
    }, 200);

    if (!muted && synthesis && chunks.length > 0) {
      synthesis.cancel();
      const queue = chunks.map((chunk, position) => {
        const utterance = new SpeechSynthesisUtterance(chunk);
        if (assignment?.voice) utterance.voice = assignment.voice;
        utterance.lang = assignment?.voice?.lang || "en-US";
        utterance.rate = rate;
        utterance.pitch = assignment?.pitch ?? 1;
        utterance.onstart = () => { started = true; };
        if (position === chunks.length - 1) {
          utterance.onend = finish;
          utterance.onerror = finish;
        }
        return utterance;
      });

      // Speaking on the next tick: cancelling and speaking in the same tick is dropped by some
      // engines, which is one of the ways narration went missing.
      startTimer = setTimeout(() => {
        if (finished) return;
        queue.forEach((utterance) => synthesis.speak(utterance));
      }, 80);

      // Only if the engine never begins at all does the program move on without it.
      guardTimer = setTimeout(() => { if (!started) finish(); }, 6000);
    } else {
      // No voice to wait for: the frame holds for its own stated duration.
      guardTimer = setTimeout(finish, Math.max(3000, (segment.duration_seconds || 10) * 1000));
    }

    return () => {
      clearInterval(tick);
      clearTimeout(startTimer);
      clearTimeout(guardTimer);
      if (synthesis) synthesis.cancel();
    };
  }, [safeIndex, playing, muted, segment, program?.host_name, program?.title, segments.length]);

  if (!program || segments.length === 0) {
    return (
      <div className="relative w-full h-full bg-black flex items-center justify-center">
        <p className="text-sm text-white/60">This program has nothing to show.</p>
      </div>
    );
  }

  if (!segment) return null;

  const jump = (next) => {
    if (next < 0 || next >= segments.length) return;
    setIndex(next);
    setPlaying(true);
  };

  return (
    <div className="relative w-full h-full bg-black overflow-hidden">
      {/* ── THE PICTURE ── */}
      <div key={safeIndex} className="absolute inset-0 animate-in fade-in duration-700">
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
          aria-label="Turn off"
          className="absolute top-2 right-2 p-1.5 rounded-lg bg-black/55 text-white/75 hover:text-white hover:bg-black/75 transition-colors"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      )}

      {/* ── CONTROLS + LOWER THIRD ──
          One stacked block anchored to the bottom: the controls sit in their own row above the
          captions, so longer narration can never grow up underneath them. */}
      <div className="absolute left-0 right-0 bottom-0 bg-gradient-to-t from-black via-black/70 to-transparent pt-6">
        <div className="flex items-center justify-end gap-1 px-2 pb-1">
          <button onClick={() => jump(safeIndex - 1)} title="Previous" aria-label="Previous segment" className="p-1.5 rounded-lg bg-black/55 text-white/75 hover:text-white">
            <SkipBack className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => {
              if (atEnd && !playing) jump(0);
              else setPlaying((value) => !value);
            }}
            title={playing ? "Pause" : "Play"}
            aria-label={playing ? "Pause" : "Play"}
            className="p-2 rounded-full bg-primary text-primary-foreground hover:bg-primary/90"
          >
            {playing ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
          </button>
          <button onClick={() => jump(safeIndex + 1)} title="Next" aria-label="Next segment" className="p-1.5 rounded-lg bg-black/55 text-white/75 hover:text-white">
            <SkipForward className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => setMuted((value) => !value)}
            title={muted ? "Sound on" : "Mute"}
            aria-label={muted ? "Sound on" : "Mute"}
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
                aria-label={s.heading || `Segment ${i + 1}`}
                className="flex-1 h-0.5 rounded-full bg-white/25 overflow-hidden"
              >
                <span
                  className="block h-full bg-primary"
                  style={{ width: i < safeIndex ? "100%" : i === safeIndex ? `${Math.round(progress * 100)}%` : "0%" }}
                />
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}