import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { base44 } from "@/api/base44Client";
import { Button } from "@/components/ui/button";
import { X, Star } from "lucide-react";
import StoryEventReadyModal from "./StoryEventReadyModal";
import { recordMomentActivity } from "@/lib/momentActivity";

/**
 * StoryEventReadyWatcher — "Your Story Event Is Ready!"
 *
 * A Story Event generates on its own. This notices the moment one finishes, on whatever page
 * the account happens to be on, and shows the completion notice once per event with both ways
 * of reading it: in place over the current page, or later from the calendar on Moments.
 *
 * It is driven by the Story Event's own change subscription — the same
 * base44.entities.StoryEvent.subscribe() the Story Event viewer uses. Nothing here runs on a
 * timer, and no records are re-read on a schedule: a notice appears because the event itself
 * changed to complete. One read on arrival catches an event that finished while the app was
 * closed; after that, every notice comes from a change.
 */

const NOTIFIED_KEY = "story_event_ready_notified_v1";
// An event this recently finished is worth announcing even if it finished while the app was
// closed. Anything older is already in the calendar and is not announced on arrival.
const ANNOUNCE_WINDOW_MS = 30 * 60 * 1000;

function readMap(key) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function writeMap(key, value) {
  try {
    const entries = Object.entries(value).sort((a, b) => b[1] - a[1]).slice(0, 100);
    localStorage.setItem(key, JSON.stringify(Object.fromEntries(entries)));
  } catch {
    /* storage unavailable — the notice simply shows again next time */
  }
}

export default function StoryEventReadyWatcher() {
  const [readyEvent, setReadyEvent] = useState(null);
  const [viewing, setViewing] = useState(false);
  const [userEmail, setUserEmail] = useState(null);
  const notified = useRef(readMap(NOTIFIED_KEY));

  useEffect(() => {
    base44.auth.me()
      .then((me) => setUserEmail(me?.email || null))
      .catch(() => setUserEmail(null));
  }, []);

  /** Announce one completed event, once. Its completion is the activity Moments recognizes. */
  const announce = useCallback((event) => {
    if (!event?.id || notified.current[event.id]) return;
    notified.current[event.id] = Date.now();
    writeMap(NOTIFIED_KEY, notified.current);
    recordMomentActivity("story_event_completed", {
      subjectId: event.id,
      dedupKey: `story_event_completed::${event.id}`,
      meta: { title: event.title || null },
    });
    setReadyEvent((current) => current || event);
  }, []);

  // The one read on arrival: an event that finished while the app was closed is still worth
  // announcing, but only if it finished just now. Everything older waits in the calendar.
  useEffect(() => {
    if (!userEmail) return;
    let cancelled = false;
    base44.entities.StoryEvent
      .filter({ owner_email: userEmail, status: "complete" }, "-updated_date", 10)
      .then((events) => {
        if (cancelled) return;
        const now = Date.now();
        (events || []).forEach((event) => {
          if (!event?.id) return;
          const finishedAt = new Date(event.updated_date || event.created_date || 0).getTime();
          if (!Number.isFinite(finishedAt) || now - finishedAt >= ANNOUNCE_WINDOW_MS) {
            // Seen, but not announced: it is already waiting in the calendar.
            if (!notified.current[event.id]) {
              notified.current[event.id] = now;
              writeMap(NOTIFIED_KEY, notified.current);
            }
            return;
          }
          announce(event);
        });
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [userEmail, announce]);

  // Every later notice comes from the event's own change subscription.
  useEffect(() => {
    if (!userEmail) return;
    const unsubscribe = base44.entities.StoryEvent.subscribe((change) => {
      const event = change?.data;
      if (!event?.id) return;
      if (event.owner_email && event.owner_email !== userEmail) return;
      if (event.status !== "complete") return;
      announce(event);
    });
    return unsubscribe;
  }, [userEmail, announce]);

  const dismiss = () => {
    setViewing(false);
    setReadyEvent(null);
  };

  if (!readyEvent) return null;

  if (viewing) {
    return (
      <StoryEventReadyModal
        eventId={readyEvent.id}
        title={readyEvent.title}
        onClose={dismiss}
      />
    );
  }

  return createPortal(
    <div className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-black/70">
      <div className="w-full max-w-sm bg-card border border-primary/30 rounded-3xl overflow-hidden shadow-2xl">
        <div className="relative px-5 pt-6 pb-4 text-center bg-gradient-to-b from-primary/15 to-transparent">
          <button
            onClick={dismiss}
            aria-label="Close"
            className="absolute top-3 right-3 p-2 min-h-11 min-w-11 rounded-lg text-muted-foreground hover:text-foreground hover:bg-secondary flex items-center justify-center"
          >
            <X className="w-4 h-4" />
          </button>
          <div className="w-12 h-12 mx-auto rounded-2xl bg-primary/20 flex items-center justify-center mb-3">
            <Star className="w-6 h-6 text-primary" />
          </div>
          <h2 className="text-base font-bold text-foreground">Your Story Event Is Ready!</h2>
          <p className="text-sm font-semibold text-primary mt-1 break-words">{readyEvent.title}</p>
        </div>

        <p className="px-5 pb-5 text-xs text-muted-foreground text-center leading-relaxed">
          Your Story Event is complete and available to read. You can also find it in the calendar on your Moments page.
        </p>

        <div className="px-5 pb-5 flex gap-2">
          <Button onClick={() => setViewing(true)} className="flex-1 rounded-xl">View Now</Button>
          <Button onClick={dismiss} variant="secondary" className="flex-1 rounded-xl">View Later</Button>
        </div>
      </div>
    </div>,
    document.body,
  );
}