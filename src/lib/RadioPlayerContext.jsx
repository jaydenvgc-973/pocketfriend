import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { base44 } from "@/api/base44Client";
import RadioPlayer from "@/components/music/RadioPlayer";
import RadioMiniPlayer from "@/components/music/RadioMiniPlayer";
import { recordMomentActivity } from "@/lib/momentActivity";
import ProtectedAudio from "@/components/music/ProtectedAudio";

/**
 * RadioPlayerProvider — one radio, playing above every page.
 *
 * The radio lives here rather than inside a page, so leaving the Music page, minimizing it
 * or opening Scenes never unmounts the thing that is playing. The same player, the same
 * catalog and the same current position carry across pages; minimizing only changes how it
 * is drawn.
 *
 * WHERE IT IS DRAWN. A page may reserve its own place for it (Scenes does, directly above
 * the communication controls) by registering a slot; the player is then drawn inside that
 * place and takes real layout space, so it can never cover the message field. Every other
 * page keeps the fixed dock. Either way it is the same player — the same element, the same
 * song, the same position.
 */
const RadioContext = createContext(null);

export const useRadioPlayer = () => useContext(RadioContext);

export function RadioPlayerProvider({ children }) {
  const [tracks, setTracks] = useState([]);
  const [index, setIndex] = useState(0);
  const [active, setActive] = useState(false);
  const [minimized, setMinimized] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [src, setSrc] = useState(null);
  const [slotEl, setSlotEl] = useState(null);
  const audioRef = useRef(null);
  const positionRef = useRef(0);
  const mountedAtRef = useRef(0);

  const current = tracks[index] || null;
  const isUpload = !!current?.audio_file_uri;

  // An uploaded song is stored privately, so a signed link is minted for playback.
  useEffect(() => {
    if (!active || !isUpload) { setSrc(null); return; }
    let cancelled = false;
    setSrc(null);
    base44.integrations.Core.CreateFileSignedUrl({ file_uri: current.audio_file_uri, expires_in: 3600 })
      .then((res) => { if (!cancelled) setSrc(res?.signed_url || null); })
      .catch(() => { if (!cancelled) setSrc(null); });
    return () => { cancelled = true; };
  }, [active, isUpload, current?.id]);

  // The element follows the radio's state — including while it is minimized.
  useEffect(() => {
    const el = audioRef.current;
    if (!el || !src) return;
    if (playing) el.play().catch(() => setPlaying(false));
    else el.pause();
  }, [playing, src, current?.id]);

  // The player is only re-created when it moves between the fixed dock and a page's own
  // reserved area, so the position it had already reached is put back before it plays.
  const attachAudio = useCallback((el) => {
    audioRef.current = el;
    if (!el) return;
    mountedAtRef.current = Date.now();
    if (positionRef.current > 0) {
      try { el.currentTime = positionRef.current; } catch (_) { /* not seekable yet */ }
    }
  }, []);

  const openRadio = useCallback(async (list) => {
    // Already listening: opening the radio again only brings it back into view. The song,
    // its position and its playback are untouched.
    if (active) { setMinimized(false); return; }
    const entries = Array.isArray(list) && list.length
      ? list
      : await base44.entities.MusicCatalogEntry.filter({ is_official: true }, "-created_date", 100).catch(() => []);
    setTracks(entries || []);
    setIndex(0); positionRef.current = 0;
    setActive(true);
    setMinimized(false);
    setPlaying((entries || []).length > 0);
  }, [active]);

  const closeRadio = useCallback(() => {
    setActive(false);
    setPlaying(false);
    setMinimized(false);
    positionRef.current = 0;
  }, []);

  const next = useCallback(() => {
    setIndex((currentIndex) => (tracks.length ? (currentIndex + 1) % tracks.length : 0));
    setPlaying(true); positionRef.current = 0;
  }, [tracks.length]);

  const prev = useCallback(() => {
    setIndex((currentIndex) => (tracks.length ? (currentIndex - 1 + tracks.length) % tracks.length : 0));
    setPlaying(true); positionRef.current = 0;
  }, [tracks.length]);

  const value = {
    tracks,
    current,
    index,
    playing,
    active,
    minimized,
    openRadio,
    closeRadio,
    minimize: () => setMinimized(true),
    expand: () => setMinimized(false),
    togglePlay: () => setPlaying((p) => !p),
    next,
    prev,
    // A page reserves its own place for the player and hands it over here.
    registerSlot: setSlotEl,
  };

  // The same player in both places. Nothing about it changes with the place it is drawn in.
  // Nothing is built while the radio is closed: there is no song to draw.
  const playerBody = (!active || !current) ? null : (
    <>
      {minimized ? (
        <RadioMiniPlayer
          current={current}
          playing={playing}
          onTogglePlay={value.togglePlay}
          onNext={next}
          onExpand={value.expand}
          onClose={closeRadio}
        />
      ) : (
        <RadioPlayer
          current={current}
          playing={playing}
          position={index + 1}
          total={tracks.length}
          onTogglePlay={value.togglePlay}
          onNext={next}
          onPrev={prev}
          onMinimize={value.minimize}
          onClose={closeRadio}
          // Nothing about the song restarts when it is drawn small: the media surface
          // below stays mounted in both states.
          mediaHidden={false}
        />
      )}

      <div className={minimized ? "h-0 overflow-hidden opacity-0" : "mt-1"}>
        {isUpload ? (
          // The radio's own listening surface: play, pause and seeking, and no route to a
          // copy of the recording. It stays mounted while minimized, so nothing restarts.
          <ProtectedAudio
            audioRef={attachAudio}
            src={src}
            onEnded={() => {
              // The song played to its end — a full listen, which is what the objective asks.
              recordMomentActivity("radio_song_completed", {
                subjectId: current?.id,
                dedupKey: `radio_song_completed::${current?.id}::${Date.now()}`,
              });
              next();
            }}
            onPlay={() => setPlaying(true)}
            // A pause that belongs to the player moving between its two homes is not the
            // user stopping the music.
            onPause={() => { if (Date.now() - mountedAtRef.current > 500) setPlaying(false); }}
            onTimeUpdate={(time) => { positionRef.current = time; }}
          />
        ) : current.embed_url ? (
          <div className="bg-black rounded-xl overflow-hidden">
            {current.provider === "spotify" ? (
              <iframe
                src={current.embed_url}
                title={current.title}
                className="w-full"
                style={{ height: 152, border: 0 }}
                allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"
              />
            ) : (
              <div className="aspect-video">
                <iframe
                  src={current.embed_url}
                  title={current.title}
                  className="w-full h-full"
                  allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
                  allowFullScreen
                />
              </div>
            )}
          </div>
        ) : null}
      </div>
    </>
  );

  return (
    <RadioContext.Provider value={value}>
      {children}
      {active && current && (slotEl
        ? createPortal(<div className="w-full">{playerBody}</div>, slotEl)
        : (
          <div className="fixed inset-x-0 bottom-16 z-[65] pointer-events-none">
            <div className="mx-auto w-full max-w-2xl px-2 pointer-events-auto">{playerBody}</div>
          </div>
        ))}
    </RadioContext.Provider>
  );
}