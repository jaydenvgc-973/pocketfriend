import React, { useState, useMemo } from "react";
import { AnimatePresence } from "framer-motion";
import MessageBubble from "@/components/chat/MessageBubble";
import TypingIndicator from "@/components/chat/TypingIndicator";
import ArchiveNotice from "@/components/chat/ArchiveNotice";
import MessageCountDisplay from "@/components/chat/MessageCountDisplay";
import DateSeparator from "@/components/chat/DateSeparator";
import { injectDateSeparators } from "@/lib/messageDateGrouping";
import { ChevronUp, Loader2 } from "lucide-react";
import MovementCommitmentPromptWithResolver from "@/components/chat/MovementCommitmentPromptWithResolver";
import useCharacterTimeZone from "@/hooks/useCharacterTimeZone";

/**
 * ChatMessageList
 *
 * Renders the scrollable message thread with daily date separators.
 * Day boundary: 12:00 AM local time (America/New_York).
 * Date format: "Monday, April 21, 2026"
 */
export default function ChatMessageList({
  messages,
  conversationId,
  characterId,
  character,
  userSettings,
  isTyping,
  sendError,
  playingAudioId,
  voiceErrors,
  bottomRef,
  onReact,
  onDelete,
  onDeleteImage,
  onPlayVoice,
  onForward,
  onImageLoaded,
  onDismissError,
  setSendError,
  onLocationSignal,
  onShowLocationShare,
  onShareNarrative,
  hasOlderMessages,
  onLoadOlderMessages,
}) {
  const [isLoadingOlder, setIsLoadingOlder] = useState(false);

  // The clock this character's own life is read by — never assumed to be Eastern Time when
  // they are living somewhere else.
  const timeZone = useCharacterTimeZone(character);

  // Persist dismissed commitment IDs in sessionStorage so they survive re-mounts
  const [dismissedCommitmentIds, setDismissedCommitmentIds] = useState(() => {
    try {
      const stored = sessionStorage.getItem('dismissed_commitment_ids');
      return stored ? new Set(JSON.parse(stored)) : new Set();
    } catch { return new Set(); }
  });

  // Override commitment: set when the user taps the pin on a specific older message
  // that contains movement intent (bypasses the auto-detected latestCharMsg restriction).
  const [pinTriggeredCommitment, setPinTriggeredCommitment] = useState(null);

  const dismissCommitment = (id) => {
    setDismissedCommitmentIds(prev => {
      const next = new Set([...prev, id]);
      try { sessionStorage.setItem('dismissed_commitment_ids', JSON.stringify([...next])); } catch {}
      return next;
    });
    setPinTriggeredCommitment(null);
  };

  const handleMovementCommitmentFromPin = (commitmentData) => {
    // User clicked pin on a movement-intent message — show card for that specific message
    setPinTriggeredCommitment(commitmentData);
  };

  // Detect movement commitment in latest character message
  // Only shows for messages sent within the last 30 minutes — prevents stale re-trigger on re-mount
  const detectedCommitment = useMemo(() => {
    const COMMITMENT_MAX_AGE_MS = 30 * 60 * 1000; // 30 minutes
    const now = Date.now();

    const latestCharMsg = [...messages]
      .reverse()
      .find(m => {
        if (m.sender_type !== 'character' || m.is_narrative) return false;
        if (dismissedCommitmentIds.has(m.id)) return false;
        // Reject messages older than 30 minutes — prevents stale cards on re-mount
        const msgTime = m.timestamp ? new Date(m.timestamp).getTime() : 0;
        if (msgTime && (now - msgTime) > COMMITMENT_MAX_AGE_MS) return false;
        return true;
      });
    
    if (!latestCharMsg?.content) return null;

    const content = latestCharMsg.content.toLowerCase();

    // Movement-intent phrase list
    const commitmentPhrases = [
      /\bi'?m\s+on\s+my\s+way\b/i,
      /\bi'?m\s+leaving\s+(now|right\s+now)?\b/i,
      /\bi'?m\s+(heading|coming|going)\s+(there|over|out|to\s+you)\b/i,
      /\bi'?m\s+about\s+to\s+(leave|head\s+out|go)\b/i,
      /\bi\s+need\s+to\s+(go|leave|head\s+out)\b/i,
      /\bi'?ll\s+meet\s+you\s+there\b/i,
      /\bi'?m\s+coming\b/i,
      /\bi'?ll\s+be\s+there\s+in\s+(\d+|a\s+few|one|two|three|four|five|six|seven|eight|nine|ten|fifteen|twenty|thirty)/i,
      /\bheading\s+out\s+now\b/i,
      /\bjust\s+left\b/i,
      /\bsee\s+you\s+(in\s+(\d+|a\s+few|five|ten|fifteen|twenty)|soon|there)\b/i,
      /\bi'?ll\s+(come|head|stop|swing|drop)\s+(over|by|there)\b/i,
      /\bi'?m\s+heading\s+to\b/i,
      /\bwalking\s+(toward|to)\b/i,
      /\bi'?ll\s+be\s+there\s+soon\b/i,
      /\bon\s+my\s+way\s+to\b/i,
      /\bheading\s+over\s+to\b/i,
      /\bjust\s+(walked\s+(in|through|over)|pulled\s+up|arrived|got\s+here|got\s+there|came\s+through)\b/i,
      /\bi'?m\s+(here|outside|downstairs|at\s+the\s+door|at\s+your\s+door)\b/i,
      /\bi\s+just\s+walk(ed)?\s+(through|in)\b/i,
      // An established clock time is a commitment. "I'll be at Rosa's at 6", "I leave at 2",
      // "rehearsing from 2 until 5" — the person has named the time themselves. A person is not
      // asked to repeat themselves because they spoke naturally without AM or PM: the hour is
      // read from the moment they are talking about.
      /\b(?:i'?ll\s+be|i\s+will\s+be|i'?ll\s+get|i'?ll\s+arrive)\b[^.!?]*\bat\s+\d{1,2}(?::\d{2})?\s*(?:a\.?m\.?|p\.?m\.?)?/i,
      /\b(?:i'?ll|i\s+will|i'?m\s+going\s+to)\s+(?:leave|head\s+out|set\s+off|be\s+leaving)\b[^.!?]*\bat\s+\d{1,2}(?::\d{2})?\s*(?:a\.?m\.?|p\.?m\.?)?/i,
      /\b(?:from|between)\s+\d{1,2}(?::\d{2})?\s*(?:a\.?m\.?|p\.?m\.?)?\s*(?:until|till|to|through|-)\s*\d{1,2}(?::\d{2})?\s*(?:a\.?m\.?|p\.?m\.?)?/i,
    ];

    const matched = commitmentPhrases.some(p => p.test(content));
    if (!matched) return null;

    // Extract destination — only from explicit directional prepositions, not bare "to"
    // Require capital-letter start to avoid matching verb phrases as locations
    const destMatch = latestCharMsg.content.match(/(?:heading\s+to|going\s+to|on\s+my\s+way\s+to|walking\s+to|heading\s+over\s+to|driving\s+to|meet\s+(?:you\s+)?at|i'?ll\s+be\s+at|i\s+will\s+be\s+at|be\s+at)\s+([A-Z][A-Za-z0-9\s']{2,35}?)(?:\s+in\s+\d|\s+at\s+\d|\s+from\s+\d|\s*[.!?,]|$)/);
    const DEST_BLOCKLIST = /^(the|a|an|it|that|this|you|me|us|him|her|them|there|here|now|up|down|out|in|over|by|away|back|around|through|inside|outside|home|work|school)\b/i;
    const rawDestText = destMatch?.[1]?.trim() || null;
    const rawDestination = (rawDestText && !DEST_BLOCKLIST.test(rawDestText)) ? rawDestText : null;

    const WORD_MINUTES = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, fifteen: 15, twenty: 20, thirty: 30 };
    const timeMatchNum = content.match(/in\s+(\d+)\s*(minutes?|mins?|hours?|hrs?)/i);
    const timeMatchWord = content.match(/in\s+(a\s+few|one|two|three|four|five|six|seven|eight|nine|ten|fifteen|twenty|thirty)\s+(minutes?|mins?|hours?|hrs?)/i);
    let minutes = 15;
    if (timeMatchNum) {
      const isHours = timeMatchNum[2].startsWith('h');
      minutes = isHours ? parseInt(timeMatchNum[1]) * 60 : parseInt(timeMatchNum[1]);
    } else if (timeMatchWord) {
      const word = timeMatchWord[1].replace('a few', 'three').trim();
      const isHours = timeMatchWord[2].startsWith('h');
      minutes = isHours ? (WORD_MINUTES[word] || 5) * 60 : (WORD_MINUTES[word] || 5);
    }
    // Anchor ETA to message send time, not current time — prevents ETA drift on re-mount
    const msgTime = latestCharMsg.timestamp ? new Date(latestCharMsg.timestamp).getTime() : now;

    // ── AN ESTABLISHED CLOCK TIME ────────────────────────────────────────────
    // A time the person states themselves is their own established time, read on the clock
    // that governs where they are — their World's time, or their place's Application Time,
    // with Eastern Time only as the fallback. A stated range — "rehearsing from 2 until 5" —
    // is ONE time block: the beginning is the arrival and the ending is how long they stay,
    // never two unrelated start events. Nothing is invented when no time was stated: the
    // existing ETA behaviour stands.
    const localWall = (ms) => {
      const parts = new Intl.DateTimeFormat('en-US', {
        timeZone: timeZone || 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
      }).formatToParts(new Date(ms));
      return Object.fromEntries(parts.map((p) => [p.type, p.value]));
    };
    const localInstant = (baseMs, hour, minute) => {
      const p = localWall(baseMs);
      const naive = Date.UTC(+p.year, +p.month - 1, +p.day, hour, minute, 0);
      const offset = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - baseMs;
      let target = naive - offset;
      if (target <= baseMs) target += 24 * 60 * 60 * 1000; // a time already past today is tomorrow
      return target;
    };
    const to24 = (h, mer) => {
      let hour = parseInt(h, 10);
      if (/p/i.test(mer || '') && hour < 12) hour += 12;
      if (/a/i.test(mer || '') && hour === 12) hour = 0;
      return hour;
    };
    // An hour written without AM or PM is read as the half of the day that fits the moment
    // being discussed — "rehearsing from 2 until 5" said in the afternoon means the afternoon.
    const inferHour = (rawHour) => {
      const h = parseInt(rawHour, 10) % 12;
      const candidates = [h, h + 12];
      let best = candidates[0];
      let bestGap = Infinity;
      for (const candidate of candidates) {
        const gap = Math.abs(localInstant(msgTime, candidate, 0) - msgTime);
        if (gap < bestGap) { bestGap = gap; best = candidate; }
      }
      return best;
    };

    const rangeMatch = content.match(
      /(?:from|between)\s+(\d{1,2})(?::(\d{2}))?\s*(a\.?m\.?|p\.?m\.?)?\s*(?:until|till|to|through|-)\s*(\d{1,2})(?::(\d{2}))?\s*(a\.?m\.?|p\.?m\.?)?/i,
    );
    const clockMatch = content.match(
      /(?:at|by|around|about)\s+(\d{1,2})(?::(\d{2}))?\s*(a\.?m\.?|p\.?m\.?)/i,
    );

    let scheduledArrivalTime = new Date(msgTime + minutes * 60000).toISOString();
    let activityEndTime = null;

    if (rangeMatch) {
      const [, h1, m1, mer1, h2, m2, mer2] = rangeMatch;
      // A range states one period: a single meridiem governs both ends.
      const startHour = (mer1 || mer2) ? to24(h1, mer1 || mer2) : inferHour(h1);
      let endHour;
      if (mer2) endHour = to24(h2, mer2);
      else if (mer1) endHour = to24(h2, mer1);
      else {
        const h2base = parseInt(h2, 10) % 12;
        endHour = h2base + (startHour >= 12 ? 12 : 0);
        if (endHour <= startHour) endHour = h2base + (startHour >= 12 ? 0 : 12);
      }
      const startMs = localInstant(msgTime, startHour, m1 ? parseInt(m1, 10) : 0);
      let endMs = localInstant(startMs, endHour, m2 ? parseInt(m2, 10) : 0);
      if (endMs <= startMs) endMs += 24 * 60 * 60 * 1000;
      scheduledArrivalTime = new Date(startMs).toISOString();
      activityEndTime = new Date(endMs).toISOString();
      minutes = Math.max(0, Math.round((startMs - msgTime) / 60000));
    } else if (clockMatch) {
      const [, h, m, mer] = clockMatch;
      const startMs = localInstant(msgTime, to24(h, mer), m ? parseInt(m, 10) : 0);
      scheduledArrivalTime = new Date(startMs).toISOString();
      minutes = Math.max(0, Math.round((startMs - msgTime) / 60000));
    }

    // ── WHAT THE STATED TIME ACTUALLY MEANS ─────────────────────────────────
    // "I am leaving at 2" is when they leave. "I will be there at 2" is when they are there.
    // "From 2 until 5" is one activity. The meaning is carried, never overwritten with the
    // default simply because the card has to submit something.
    const departurePhrase = /\b(?:leave|leaving|head(?:ing)?\s+out|set(?:ting)?\s+off|be\s+leaving)\b[^.!?]*\bat\s+\d{1,2}/.test(content);
    const commitmentTimeKind = rangeMatch ? 'block' : (departurePhrase ? 'departure' : 'arrival');

    return {
      messageId: latestCharMsg.id,
      rawDestination,
      etaMinutes: minutes,
      scheduledArrivalTime,
      activityEndTime,
      commitmentTimeKind,
      characterName: character?.name || latestCharMsg.character_name,
    };
  }, [messages, dismissedCommitmentIds, character, timeZone]);

  const handleLoadOlder = async () => {
    if (isLoadingOlder || !onLoadOlderMessages) return;
    setIsLoadingOlder(true);
    try {
      await onLoadOlderMessages();
    } finally {
      setIsLoadingOlder(false);
    }
  };
  const itemsWithSeparators = injectDateSeparators(messages);
  if (messages.length > 0) console.log(`[CHAT_TIMING] ChatMessageList_RENDER n=${messages.length} at=${Date.now()}`);

  return (
    <div className="flex-1 overflow-y-auto py-4 space-y-4 px-4" data-chat-container="true">
      {/* Load older messages button — only shown when more history exists */}
      {hasOlderMessages && onLoadOlderMessages && (
        <div className="flex justify-center pt-2 pb-1">
          <button
            onClick={handleLoadOlder}
            disabled={isLoadingOlder}
            className="flex items-center gap-1.5 px-4 py-2 rounded-full bg-secondary border border-border text-xs text-muted-foreground hover:text-foreground hover:border-primary/40 transition-colors disabled:opacity-50"
          >
            {isLoadingOlder
              ? <><Loader2 className="w-3.5 h-3.5 animate-spin" /> Loading older…</>
              : <><ChevronUp className="w-3.5 h-3.5" /> Load older messages</>
            }
          </button>
        </div>
      )}

      {/* ArchiveNotice — only shown when genuinely archived messages exist */}
      {conversationId && character && (
        <ArchiveNotice
          conversationId={conversationId}
          characterId={characterId}
          characterName={character?.name}
        />
      )}

      {/* MessageCountDisplay — shows active message count and limit info when approaching limit */}
      {conversationId && (
        <MessageCountDisplay conversationId={conversationId} />
      )}

      <AnimatePresence>
        {itemsWithSeparators.map((item) => {
          if (item._isDateSeparator) {
            return <DateSeparator key={item.id} label={item.label} />;
          }
          const msg = item;
          return (
            <MessageBubble
               key={msg.id}
               message={msg}
               character={character}
               onReact={onReact}
               onDelete={onDelete}
               onDeleteImage={onDeleteImage}
               onPlayVoice={
                 msg.sender_type !== "user" && !msg.is_narrative
                   ? () => onPlayVoice(msg.id, msg.content, character, userSettings, true)
                   : null
               }
               isPlayingVoice={playingAudioId === msg.id}
               voiceError={voiceErrors[msg.id]}
               onForward={!msg.is_narrative ? (m) => onForward(m) : null}
               onImageLoaded={onImageLoaded}
               onLocationSignal={msg.sender_type === "character" && !msg.is_narrative && onLocationSignal ? onLocationSignal : null}
               onShowLocationShare={msg.sender_type === "character" && !msg.is_narrative ? onShowLocationShare : null}
               onMovementCommitment={msg.sender_type === "character" && !msg.is_narrative ? handleMovementCommitmentFromPin : null}
               onShareNarrative={msg.is_narrative && onShareNarrative ? (m) => onShareNarrative(m) : null}
             />
          );
        })}
      </AnimatePresence>

      <AnimatePresence>
        {isTyping && character && (
          <TypingIndicator name={character.name} avatarUrl={character.avatar_url} />
        )}
      </AnimatePresence>

      {/* sendError intentionally removed from conversation stream — errors are handled
          via character fallback responses or silent retry. No system banners in chat. */}

      {/* Movement Commitment Prompt — with async destination resolution.
          Priority: pin-triggered (user clicked a specific message) > auto-detected (latest message). */}
      <AnimatePresence>
        {(pinTriggeredCommitment || detectedCommitment) && (() => {
          const c = pinTriggeredCommitment || detectedCommitment;
          return (
            <MovementCommitmentPromptWithResolver
              rawDestination={c.rawDestination}
              characterName={c.characterName || character?.name}
              characterId={characterId}
              currentCharacter={character}
              etaMinutes={c.etaMinutes}
              scheduledTime={c.scheduledArrivalTime}
              activityEndTime={c.activityEndTime || null}
              commitmentTimeKind={c.commitmentTimeKind || null}
              recentMessages={messages.slice(-15)}
              conversationId={conversationId}
              messageId={c.messageId}
              onConfirm={() => dismissCommitment(c.messageId)}
              onCancel={() => dismissCommitment(c.messageId)}
            />
          );
        })()}
      </AnimatePresence>

      {/* sendError intentionally removed from conversation stream — errors are handled
          via character fallback responses or silent retry. No system banners in chat. */}

      <div ref={bottomRef} />
    </div>
  );
}