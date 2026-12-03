import { useRef, useState } from "react";
import { Play, Square, Loader2 } from "lucide-react";
import { base44 } from "@/api/base44Client";
import { buildNovelSpeechSegments, NARRATION_VOICE } from "@/lib/novelSpeech";

/**
 * NovelReadAloud
 *
 * Reads the chapter on screen aloud with the app's existing text-to-speech pathway
 * (generateSpeech) and the characters' own configured voices. The written chapter is
 * never touched — this only reads the words that are already saved.
 *
 * Speech runs on the signed-in account's own key and usage: the key comes from that
 * account's settings and the minutes are added to that account's own record, so one
 * reader's listening is never charged to anyone else's allowance.
 */
export default function NovelReadAloud({ novel, chapter }) {
  const [status, setStatus] = useState('idle'); // idle | loading | playing
  const [error, setError] = useState(null);
  const stopRef = useRef(false);
  const audioRef = useRef(null);

  const stop = () => {
    stopRef.current = true;
    if (audioRef.current) {
      try { audioRef.current.pause(); } catch { /* already finished */ }
      audioRef.current = null;
    }
    setStatus('idle');
  };

  const readAloud = async () => {
    if (!chapter?.content) return;
    setError(null);
    setStatus('loading');
    stopRef.current = false;

    try {
      const me = await base44.auth.me();
      const settingsList = await base44.entities.UserSettings.filter({ owner_email: me.email }, null, 1);
      const settings = settingsList?.[0] || null;
      if (!settings?.openai_api_key) {
        throw new Error('Add your OpenAI API key in Settings to use Read Aloud.');
      }

      // ONE VOICE — the novel's own Character Profile reads the whole novel. The voice is
      // resolved from that character's record identity (its established character number),
      // never from a name written in the prose, so renaming the character changes nothing.
      const ownerChars = novel?.character_id
        ? await base44.entities.Character.filter({ id: novel.character_id }).catch(() => [])
        : [];
      const novelVoice = ownerChars?.[0]?.voice_name || NARRATION_VOICE;

      const segments = buildNovelSpeechSegments(chapter.content, novelVoice);
      if (!segments.length) throw new Error('There is nothing to read in this chapter yet.');

      let minutes = 0;
      setStatus('playing');

      for (const segment of segments) {
        if (stopRef.current) break;
        const res = await base44.functions.invoke('generateSpeech', {
          text: segment.text,
          voice: segment.voice,
          apiKey: settings.openai_api_key,
        });
        const url = res?.data?.audioUrl;
        if (!url) continue;
        minutes += res.data.estimatedMinutes || 0.1;

        await new Promise((resolve) => {
          const audio = new Audio(url);
          audioRef.current = audio;
          audio.onended = resolve;
          audio.onerror = resolve;
          audio.play().catch(resolve);
        });
        if (stopRef.current) break;
      }

      if (minutes > 0) {
        await base44.entities.UserSettings.update(settings.id, {
          voice_minutes_used: (settings.voice_minutes_used || 0) + minutes,
        }).catch(() => {});
      }
    } catch (err) {
      setError(err?.message || 'Read Aloud could not start.');
    } finally {
      audioRef.current = null;
      if (!stopRef.current) setStatus('idle');
    }
  };

  const busy = status === 'loading' || status === 'playing';

  return (
    <div className="space-y-1">
      <button
        onClick={busy ? stop : readAloud}
        disabled={!chapter?.content}
        className="flex items-center gap-1.5 text-xs font-medium text-primary disabled:text-muted-foreground/50 transition-colors"
      >
        {status === 'loading' && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
        {status === 'playing' && <Square className="w-3.5 h-3.5" />}
        {status === 'idle' && <Play className="w-3.5 h-3.5" />}
        {status === 'idle' ? 'Read Aloud' : 'Stop'}
      </button>
      {error && <p className="text-[10px] text-destructive leading-snug">{error}</p>}
    </div>
  );
}