import React, { useState } from "react";
import { base44 } from "@/api/base44Client";
import { Loader2, Sparkles, Trophy } from "lucide-react";

/**
 * CommunityEntertainmentControl — the stage, on the event itself.
 *
 * An entertainment event is not only announced: it can actually happen. Running it uses the
 * people who are really at that location, records their participation and what they
 * remember, stores the evening's result on the event, and puts it on television. Attendance
 * alone creates no recognition, no achievement and no news coverage.
 */
const ENTERTAINMENT_FORMATS = ["talent_show", "concert", "comedy_night", "competition", "showcase", "open_mic"];

export default function CommunityEntertainmentControl({ event }) {
  const [running, setRunning] = useState(false);
  const [outcome, setOutcome] = useState(event?.outcome || null);
  const [message, setMessage] = useState(null);

  const isEntertainment = !!event
    && (ENTERTAINMENT_FORMATS.includes(event.entertainment_format) || event.event_type === "entertainment");

  // An activity the app itself provides (PulseFest, AmpFest, Open Mic Night, …) is shown from
  // its own card, and that card's id IS the activity's identity (def_pulsefest) rather than a
  // stored record's id. It is still the same activity the card shows, so it runs from the card
  // itself: the evening resolves to the one record that represents this activity.
  const isProvidedActivity = !!event?.id && (event._isDefault === true || /^def_/.test(String(event.id)));
  const isStoredEvent = !!event?.id && !isProvidedActivity && !String(event.id).startsWith("default");

  if (!isEntertainment || (!isProvidedActivity && !isStoredEvent)) return null;

  const run = async () => {
    setRunning(true);
    setMessage(null);
    try {
      const response = await base44.functions.invoke("runCommunityEntertainment", isProvidedActivity
        ? {
            event_id: event.id,
            default_event: {
              template_id: event.id,
              name: event.name,
              event_type: event.event_type,
              entertainment_format: event.entertainment_format,
              location_id: event.location_id,
              location_name: event.location_name,
              start_date: event.start_date,
              vibe: event.vibe,
              description: event.description,
            },
          }
        : { event_id: event.id });
      if (response.data?.outcome) {
        setOutcome(response.data.outcome);
      } else {
        setMessage(response.data?.message || response.data?.error || "The evening could not be staged.");
      }
    } catch (err) {
      setMessage(err?.response?.data?.error || "The evening could not be staged.");
    }
    setRunning(false);
  };

  if (outcome) {
    return (
      <div className="mt-2 rounded-lg border border-primary/25 bg-primary/5 px-2 py-1.5">
        <div className="flex items-center gap-1 mb-0.5">
          <Trophy className="w-3 h-3 text-primary" />
          <p className="text-[10px] font-semibold text-foreground">
            {outcome.winner_character_name ? `${outcome.winner_character_name} took first place` : "The evening happened"}
          </p>
        </div>
        <p className="text-[10px] text-muted-foreground line-clamp-2">{outcome.summary}</p>
        <p className="text-[9px] text-muted-foreground/70 mt-0.5">{outcome.attendance_count} there · on DiGi Community</p>
      </div>
    );
  }

  return (
    <div className="mt-2">
      <button
        onClick={run}
        disabled={running}
        className="w-full flex items-center justify-center gap-1 px-2 py-1.5 rounded-lg border border-primary/40 text-[10px] font-medium text-primary hover:bg-primary/10 transition-colors disabled:opacity-60"
      >
        {running ? <Loader2 className="w-3 h-3 animate-spin" /> : <Sparkles className="w-3 h-3" />}
        {running ? "Staging the evening…" : "Run the show"}
      </button>
      {message && <p className="text-[9px] text-muted-foreground mt-1">{message}</p>}
    </div>
  );
}