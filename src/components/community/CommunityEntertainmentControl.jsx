import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { base44 } from "@/api/base44Client";
import { Loader2, Sparkles, Tv, Play } from "lucide-react";

/**
 * CommunityEntertainmentControl — the stage, on the event itself.
 *
 * An entertainment event is not only announced: it can actually happen. Running it uses the
 * people who are really at that location, records their participation and what they
 * remember, stores the evening's result on the event, and puts it on television.
 *
 * Once the show has happened its broadcast is what the card offers. Watching it opens that
 * specific program on DiGi TV — it never stages the evening again, so no second simulation,
 * outcome, participation record, memory or movement is ever produced by watching.
 */
const ENTERTAINMENT_FORMATS = ["talent_show", "concert", "comedy_night", "competition", "showcase", "open_mic"];

export default function CommunityEntertainmentControl({ event }) {
  const navigate = useNavigate();
  const [running, setRunning] = useState(false);
  const [outcome, setOutcome] = useState(event?.outcome || null);
  const [programId, setProgramId] = useState(null);
  const [message, setMessage] = useState(null);

  const isEntertainment = !!event
    && (ENTERTAINMENT_FORMATS.includes(event.entertainment_format) || event.event_type === "entertainment");

  // An activity the app itself provides (PulseFest, AmpFest, Open Mic Night, …) is shown from
  // its own card, and that card's id IS the activity's identity (def_pulsefest) rather than a
  // stored record's id. It is still the same activity the card shows, so it runs from the card
  // itself: the evening resolves to the one record that represents this activity.
  const isProvidedActivity = !!event?.id && (event._isDefault === true || /^def_/.test(String(event.id)));
  const isStoredEvent = !!event?.id && !isProvidedActivity && !String(event.id).startsWith("default");

  // The card may be showing an event whose evening already happened — on this account or on
  // another. Its broadcast is found by the event it came from, so the same completed event
  // offers Watch the Show however the page was reached and whoever is looking at it.
  useEffect(() => {
    setOutcome(event?.outcome || null);
    setProgramId(null);
    if (!event?.id || isProvidedActivity || !event?.outcome?.ran_at) return;
    let cancelled = false;
    base44.entities.TelevisionProgram
      .filter({ source_event_id: event.id }, "-created_date", 1)
      .then((list) => { if (!cancelled) setProgramId(list?.[0]?.id || null); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [event?.id, event?.outcome?.ran_at, isProvidedActivity]);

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
        // The show's own broadcast, so the completion message can open it straight away. When
        // the run does not hand its id back, it is found by the event it was made from.
        let showId = response.data.program_id || null;
        if (!showId) {
          const found = await base44.entities.TelevisionProgram
            .filter({ kind: "community", title: event.name }, "-created_date", 1)
            .catch(() => []);
          showId = found?.[0]?.id || null;
        }
        setProgramId(showId);
      } else {
        setMessage(response.data?.message || response.data?.error || "The evening could not be staged.");
      }
    } catch (err) {
      setMessage(err?.response?.data?.error || "The evening could not be staged.");
    }
    setRunning(false);
  };

  const watch = () => {
    if (!programId) return;
    navigate(`/television?program=${programId}`);
  };

  if (outcome) {
    // Only a competition or a talent show has a result to announce. A festival, a concert or
    // any other show is reported as an evening that happened, with no winner implied.
    const resultLine = outcome.winner_character_name
      ? `${outcome.winner_character_name} took first place`
      : `${event.name} — the show is on DiGi TV`;

    return (
      <div className="mt-2 rounded-lg border border-primary/25 bg-primary/5 px-2 py-1.5 space-y-1">
        <div className="flex items-center gap-1">
          <Tv className="w-3 h-3 text-primary flex-shrink-0" />
          <p className="text-[10px] font-semibold text-foreground line-clamp-2">{resultLine}</p>
        </div>
        <p className="text-[10px] text-muted-foreground line-clamp-2">{outcome.summary}</p>
        <p className="text-[9px] text-muted-foreground/70">
          {outcome.attendance_count} there · available now on DiGi TV
        </p>
        {programId ? (
          <button
            onClick={watch}
            className="w-full flex items-center justify-center gap-1 px-2 py-1.5 rounded-lg bg-primary text-primary-foreground text-[10px] font-semibold hover:bg-primary/90 transition-colors"
          >
            <Play className="w-3 h-3" /> Watch the Show
          </button>
        ) : (
          <p className="text-[9px] text-muted-foreground/70">Its broadcast is not available yet.</p>
        )}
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