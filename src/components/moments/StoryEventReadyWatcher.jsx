import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { base44 } from "@/api/base44Client";
import { Button } from "@/components/ui/button";
import { X, Star } from "lucide-react";
import StoryEventViewer from "./StoryEventViewer";
import { recordMomentActivity } from "@/lib/momentActivity";

/**
 * StoryEventReadyWatcher — "Your Story Event Is Ready!"
 *
 * A Story Event generates on its own, and this notices when the whole thing is finished,
 * on whatever page the account happens to be on. It shows the completion notice once per
 * event, with both ways of reading it: in place over the current page, or later from the
 * calendar on Moments.
 *
 * It also watches for an event that has genuinely stopped making progress and hands it back
 * to the existing generation pipeline — the same idempotent re-entry the Retry control uses,
 * which only continues what is missing. It never notifies for an event that is not complete.
 */

const NOTIFIED_KEY = "story_event_ready_notified_v1";
const RESUME_KEY = "story_event_resume_attempts_v1";
const POLL_MS = 20000;
// An event this recently finished is worth announcing even if it finished while the app was
// closed. Anything older is already in the calendar and is not announced on arrival.
const ANNOUNCE_WINDOW_MS = 30 * 60 * 1000;
// A generating event that has not moved for this long is handed back to generation.
const STALL_MS = 4 * 60 * 1000;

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
  const resumeAttempts = useRef(readMap(RESUME_KEY));
  const baselined = useRef(false);

  useEffect(() => {
    base44.auth.me()
      .then((me) => setUserEmail(me?.email || null))
      .catch(() => setUserEmail(null));
  }, []);

  const check = useCallback(async () => {
    if (!userEmail) return;
    const events = await base44.entities.StoryEvent
      .filter({ owner_email: userEmail }, "-updated_date", 20)
      .catch(() => []);

    const now = Date.now();
    let completedCandidate = null;

    (events || []).forEach((event) => {
      if (!event?.id) return;

      if (event.status === "complete") {
        if (notified.current[event.id]) return;
        const finishedAt = new Date(event.updated_date || event.created_date || 0).getTime();
        const recent = Number.isFinite(finishedAt) && now - finishedAt < ANNOUNCE_WINDOW_MS;
        // The first look at an account does not announce everything that ever finished —
        // only what has just finished. Everything older is already waiting in the calendar.
        const announce = baselined.current ? true : recent;
        notified.current[event.id] = now;
        if (!announce) return;
        if (!completedCandidate) completedCandidate = event;
        // The completion itself is the activity Moments recognizes.
        recordMomentActivity("story_event_completed", {
          subjectId: event.id,
          dedupKey: `story_event_completed::${event.id}`,
          meta: { title: event.title || null },
        });
        return;
      }

      // Still generating: if it has stopped moving, hand it back to generation — once, and
      // not again for a while, so a genuinely long event is never restarted.
      if (event.status === "generating") {
        const touched = new Date(event.updated_date || event.created_date || 0).getTime();
        const lastTry = resumeAttempts.current[event.id] || 0;
        if (Number.isFinite(touched) && now - touched > STALL_MS && now - lastTry > 10 * 60 * 1000) {
          resumeAttempts.current[event.id] = now;
          base44.functions.invoke("generateStoryEvent", { event_id: event.id }).catch(() => {});
        }
      }
    });

    writeMap(NOTIFIED_KEY, notified.current);
    writeMap(RESUME_KEY, resumeAttempts.current);
    baselined.current = true;
    if (completedCandidate) setReadyEvent((current) => current || completedCandidate);
  }, [userEmail]);

  useEffect(() => {
    if (!userEmail) return;
    check();
    const timer = setInterval(() => {
      if (document.visibilityState === "hidden") return;
      check();
    }, POLL_MS);
    const onVisible = () => { if (document.visibilityState === "visible") check(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [userEmail, check]);

  const dismiss = () => {
    setViewing(false);
    setReadyEvent(null);
  };

  if (!readyEvent) return null;

  return createPortal(
    <div className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
      <div className="w-full max-w-sm bg-card border border-primary/30 rounded-3xl overflow-hidden shadow-2xl">
        <div className="relative px-5 pt-6 pb-4 text-center bg-gradient-to-b from-primary/15 to-transparent">
          <button
            onClick={dismiss}
            aria-label="Close"
            className="absolute top-3 right-3 p-2 rounded-lg text-muted-foreground hover:text-foreground hover:bg-secondary"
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

      {viewing && (
        <div className="fixed inset-0 z-[121] bg-background flex flex-col">
          <div className="flex items-center justify-between px-4 py-3 border-b border-border flex-shrink-0">
            <span className="text-sm font-semibold text-foreground truncate">{readyEvent.title}</span>
            <button
              onClick={dismiss}
              aria-label="Close story event"
              className="p-2 rounded-lg text-muted-foreground hover:text-foreground hover:bg-secondary"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="flex-1 overflow-y-auto overscroll-contain px-4 py-4">
            <StoryEventViewer eventId={readyEvent.id} />
          </div>
        </div>
      )}
    </div>,
    document.body,
  );
}