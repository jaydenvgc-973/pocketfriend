import { useEffect, useMemo, useState } from "react";
import { base44 } from "@/api/base44Client";
import SceneTargetPicker from "@/components/scene/SceneTargetPicker";
import { isCharacterAsleep } from "@/lib/sleepUtils";
import { resolveEmployment } from "@/lib/employmentResolver";

/**
 * A character who is asleep is present but not conversational. This is the app's one
 * existing sleep state — the same `isCharacterAsleep` the scene's Who's Here row, Home,
 * Chat and Travel already read — so whoever the app shows as asleep is exactly who the
 * Wake Up action offers, and nobody shown as awake is offered it.
 */
export const isSleepingCharacter = (c) => isCharacterAsleep(c);

/**
 * The workplace a person already has. Their own established employment decides it — a
 * scene never picks an employer for them. Employment is read through the shared resolver,
 * which covers the character record AND the location's own worker list, so someone whose
 * job exists only on the location is still recognised. Multiple jobs keep the order the
 * character record already holds.
 */
export const resolveCommandWorkplace = (person, locationMap, now = easternNow()) => {
  const jobs = resolveEmployment(person, Object.values(locationMap || {})).jobs.filter((job) => job.location_id);
  if (jobs.length === 0) return null;
  // The assignment that decides is the one whose OWN shift is running now — a secondary
  // job is never ignored in favour of the primary one, and an inactive shift at one
  // employer never invalidates an active shift at another.
  const active = jobs.find((job) => isAssignmentActiveNow(job, now)) || null;
  const job = active || jobs[0];
  return {
    id: job.location_id,
    name: job.location_name || "work",
    job_title: job.job_title,
    scheduled_now: !!active,
  };
};

// Eastern Time is authoritative for every schedule decision.
const easternNow = () => {
  const et = new Date(new Date().toLocaleString("en-US", { timeZone: "America/New_York" }));
  return { day: et.getDay(), minutes: et.getHours() * 60 + et.getMinutes() };
};

/**
 * Is this assignment running right now? Its own times and its own day list decide. A shift
 * that records no working day records no day restriction, so it applies every day — the
 * same rule the employment resolver, the schedule authority and the presence authority
 * use. An overnight shift belongs to the day it starts.
 */
export const isAssignmentActiveNow = (job, now = easternNow()) => {
  if (!job?.start_time || !job?.end_time) return false;
  const days = Array.isArray(job.schedule_days) ? job.schedule_days : [];
  // NULL MEANS NO WORK. A shift that records no working day is not a schedule, so no
  // assignment is ever treated as running now because its days are missing.
  if (days.length === 0) return false;
  const dayMatches = (d) => days.includes(d);
  const toMin = (t) => { const [h, m] = String(t).split(":").map(Number); return h * 60 + (m || 0); };
  const start = toMin(job.start_time);
  const end = toMin(job.end_time);
  if (end < start) {
    if (now.minutes >= start && dayMatches(now.day)) return true;
    if (now.minutes < end && dayMatches((now.day + 6) % 7)) return true;
    return false;
  }
  return dayMatches(now.day) && now.minutes >= start && now.minutes < end;
};

const ACCEPTED = ["accepted", "no_change"];
const line = (text) => ({ id: `cmd_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`, sender: "narrative", content: text, timestamp: new Date().toISOString() });

/**
 * SceneCharacterCommands — Go to Sleep, Wake Up, Go Home, Go to Work.
 *
 * Each command asks WHO through the same selector every activity in the strip uses, then
 * runs the existing authoritative functionality for exactly the people chosen: the
 * established user-directed sleep/wake path, the sole canonical presence writer, and the
 * workplace that person already has. Nobody is moved by being listed, nobody who was not
 * chosen is affected, and a refused request is reported plainly rather than shown as a
 * success. The scene re-reads who is actually here through its existing participant
 * synchronization once the request has been answered.
 *
 * EMPLOYMENT vs PRESENCE — Go to Work reads the full character record and the location's
 * own worker list, never a lightweight scene entry. Being physically at a workplace is
 * not the same as having started work: someone already on shift is shown as Working with
 * no Start button, someone standing at their workplace who has not begun is offered
 * Start, and only someone with no employment at all is reported as unassigned.
 */
export default function SceneCharacterCommands({ command, onClose, candidates = [], locationMap, currentUser, setMessages, queryClient }) {
  // The account holder is a person in this scene whenever they are present, so they are
  // offered here for their own sleep and wake. They have no character record: their sleep
  // is the scene's own state for them, held for as long as this scene is open, and it is
  // never written to a character.
  const [userAsleep, setUserAsleep] = useState(false);
  const people = useMemo(
    () => (candidates || []).filter((p) => p?.id).map((p) => (
      p.isUser ? { ...p, resolved_presence_status: userAsleep ? "sleeping" : "present" } : p
    )),
    [candidates.map((p) => p.id).join(","), userAsleep]
  );
  const characters = useMemo(
    () => people.filter((p) => !p.isUser && p.id !== currentUser?.id),
    [people, currentUser?.id]
  );

  // The account holder's own home assignment — the homes they hold a key to. A user has
  // home assignments like anyone else, so Go Home offers them beside the characters.
  const [userHome, setUserHome] = useState(undefined);
  useEffect(() => {
    if (command !== "home" || !currentUser?.email) { setUserHome(undefined); return; }
    let live = true;
    base44.entities.UserSettings.filter({ owner_email: currentUser.email })
      .then((rows) => {
        if (!live) return;
        const keys = rows?.[0]?.home_key_holders || [];
        setUserHome(keys.find((k) => k.location_id) || null);
      })
      .catch(() => { if (live) setUserHome(null); });
    return () => { live = false; };
  }, [command, currentUser?.email]);

  // The authoritative records for the people being asked about. A scene entry may carry
  // only identity; employment, presence and the workplace link live on the full record.
  const idsKey = characters.map((p) => p.id).join(",");
  const [fullRecords, setFullRecords] = useState(null);

  const loadRecords = () => {
    if (!idsKey) { setFullRecords(new Map()); return Promise.resolve(); }
    return base44.entities.Character.filter({ id: { $in: idsKey.split(",") } }, null, 100)
      .then((rows) => setFullRecords(new Map((rows || []).map((r) => [r.id, r]))))
      .catch(() => setFullRecords(new Map()));
  };

  useEffect(() => {
    if (command !== "work") { setFullRecords(null); return; }
    setFullRecords(null);
    loadRecords();
  }, [command, idsKey]);

  const locations = useMemo(() => Object.values(locationMap || {}), [locationMap]);
  const records = useMemo(
    () => characters.map((p) => fullRecords?.get(p.id) || p),
    [characters, fullRecords]
  );

  const refresh = () => {
    queryClient?.invalidateQueries({ queryKey: ["characters"] });
    queryClient?.invalidateQueries({ queryKey: ["characters", currentUser?.email] });
    queryClient?.invalidateQueries({ queryKey: ["activeCharacters"] });
  };

  // Start the character's own established employment through the sole canonical presence
  // writer — the same at_work transition the work-schedule enforcement uses. Their
  // presence becomes "working"; the label is never changed on its own.
  const startShift = async (person, job) => {
    try {
      const res = await base44.functions.invoke("enforceCharacterLocationPresence", {
        character_id: person.id,
        owner_email: currentUser?.email,
        requested_presence_status: "at_work",
        requested_location_id: job.location_id,
        requested_source_reason: "user_directed_go_to_work",
        requested_authority: "SceneActivity",
      });
      const data = res?.data || {};
      const ok = ACCEPTED.includes(data.disposition);
      setMessages?.((prev) => [...prev, line(ok
        ? `${person.name} starts work at ${job.location_name}${job.job_title ? ` as ${job.job_title}` : ""}.`
        : `${person.name} cannot start work right now${data.reason ? ` (${String(data.reason).replace(/_/g, " ")})` : ""}.`)]);
      loadRecords();
      refresh();
    } catch (err) {
      setMessages?.((prev) => [...prev, line(`${person.name} could not start work (${err?.message || "unknown error"}).`)]);
    }
  };

  // What each person's own record says right now, and the action their row offers.
  const workState = useMemo(() => {
    const status = {};
    const actions = {};
    if (command !== "work" || !fullRecords) return { status, actions };
    for (const person of records) {
      const jobs = resolveEmployment(person, locations).jobs.filter((job) => job.location_id);
      if (jobs.length === 0) {
        status[person.id] = { label: "No assigned employment", tone: "muted" };
        continue;
      }
      const presence = person.resolved_presence_status;
      const here = person.resolved_current_location_id;
      const now = easternNow();
      const atJob = jobs.find((job) => job.location_id === here) || null;
      // Genuinely working means BOTH things: the record says working AND the person is
      // physically at one of their own workplaces. A record that says at_work while they
      // are still at home is not attendance and is never shown as Working.
      if (presence === "at_work" && atJob) {
        status[person.id] = { label: "Working", tone: "green" };
        continue;
      }
      const activeJob = jobs.find((job) => isAssignmentActiveNow(job, now)) || null;
      // At a workplace whose own shift is running but not begun — they can start here,
      // without being sent away and made to travel back.
      if (atJob && isAssignmentActiveNow(atJob, now)) {
        status[person.id] = { label: "At work — not started", tone: "amber" };
        actions[person.id] = { label: "Start", onClick: () => startShift(person, atJob) };
        continue;
      }
      // Employed, but no assignment is running right now — the accurate schedule status,
      // never "no assigned employment", and no Start for a shift that is not scheduled.
      if (!activeJob) {
        const schedule = jobs.map((job) => job.schedule_label).filter(Boolean)[0] || null;
        status[person.id] = {
          label: schedule ? `Off shift — ${schedule}` : "Off shift",
          tone: "muted",
        };
      }
      // Scheduled and elsewhere: the existing Go to Work selection and travel apply.
    }
    return { status, actions };
  }, [command, fullRecords, records, locations]);

  // The user's own home assignment, shown on their row so they know where home is — or
  // that none is assigned, which is the one case where they cannot be sent home.
  const homeState = useMemo(() => {
    if (command !== "home" || !currentUser?.id || userHome === undefined) return {};
    const name = userHome ? (locationMap?.[userHome.location_id]?.name || userHome.location_name || "Home") : null;
    return {
      [currentUser.id]: userHome
        ? { label: `Home: ${name}` }
        : { label: "No home assigned", tone: "muted" },
    };
  }, [command, currentUser?.id, userHome, locationMap]);

  const config = useMemo(() => {
    if (!command) return null;
    if (command === "sleep") {
      // Someone already asleep is not offered again: their sleep is never restarted and
      // their recovery is never doubled by choosing the command a second time.
      return { label: "Go to Sleep", emoji: "😴", heading: "Go to Sleep — who?", hint: "Who is going to sleep now.", targets: people.filter((p) => !isSleepingCharacter(p)), unavailable: null, confirmLabel: "Go to Sleep" };
    }
    if (command === "wake") {
      return { label: "Wake Up", emoji: "☀️", heading: "Wake Up — who?", hint: "Who is waking up now.", targets: people.filter((p) => isSleepingCharacter(p)), unavailable: null, confirmLabel: "Wake Up" };
    }
    if (command === "home") {
      return { label: "Go Home", emoji: "🏠", heading: "Go Home — who?", hint: "Who is going home now.", targets: people, unavailable: null, confirmLabel: "Go Home" };
    }
    if (command === "endwork") {
      // Finishing a workday only takes someone off the clock. It never sends them home and
      // it never starts a shift, so the same selector asks who is done for the day.
      return { label: "End Workday", emoji: "🕔", heading: "End Workday — who?", hint: "Who is finishing their workday now. They stay where they are, off the clock.", targets: characters, unavailable: null, confirmLabel: "End Workday" };
    }
    // Go to Work — everyone stays listed. Someone with no employment says so; someone
    // already on shift is shown as Working; someone standing at their workplace can start.
    return {
      label: "Go to Work",
      emoji: "💼",
      heading: "Go to Work — who?",
      hint: fullRecords ? "Who is going to work now. Anyone already there can start their shift." : "Checking their employment…",
      targets: records,
      unavailable: null,
      confirmLabel: "Go to Work",
    };
  }, [command, people, characters, records, fullRecords]);

  const run = async (chosen) => {
    const type = command;
    onClose?.();
    const picked = (chosen || []).filter((p) => p?.id);
    if (!type || picked.length === 0) return;
    const lines = [];

    for (const person of picked) {
      try {
        // The account holder sleeps here as themselves. Their own sleep is the scene's
        // state for them — there is no character record to write, and nobody else's
        // state is touched.
        if (person.isUser || person.id === currentUser?.id) {
          if (type === "sleep") {
            if (userAsleep) { lines.push("You are already asleep."); continue; }
            setUserAsleep?.(true);
            lines.push("You lie down and fall asleep.");
          } else if (type === "wake") {
            if (!userAsleep) { lines.push("You are already awake."); continue; }
            setUserAsleep?.(false);
            lines.push("You wake up.");
          } else if (type === "home") {
            // The user goes to their own home assignment, written to their own presence
            // record — the same two fields every screen already reads.
            if (!userHome?.location_id) { lines.push("You don't have a home assigned."); continue; }
            const homeName = locationMap?.[userHome.location_id]?.name || userHome.location_name || "home";
            const rows = await base44.entities.UserSettings.filter({ owner_email: currentUser?.email });
            if (!rows?.[0]) { lines.push("Your home could not be reached right now."); continue; }
            await base44.entities.UserSettings.update(rows[0].id, {
              user_current_location_id: userHome.location_id,
              user_current_location_name: homeName,
              user_presence_status: "present",
              user_presence_updated_at: new Date().toISOString(),
            });
            queryClient?.invalidateQueries({ queryKey: ["userSettings", currentUser?.email] });
            lines.push(`You head home to ${homeName}.`);
          }
          continue;
        }
        if (type === "sleep" || type === "wake") {
          const asleep = isSleepingCharacter(person);
          if (type === "sleep" && asleep) { lines.push(`${person.name} is already asleep.`); continue; }
          if (type === "wake" && !asleep) { lines.push(`${person.name} is already awake.`); continue; }
          // The same user-directed sleep and nap the app already offers — six hours of
          // sleep, two hours of nap — committed by the same presence authority.
          const res = await base44.functions.invoke("scheduleNap", type === "sleep"
            ? { characterId: person.id, napStartTime: new Date().toISOString(), napDurationMinutes: 360, sleepMode: true }
            : { characterId: person.id, action: "wake", sleepMode: person.resolved_presence_status === "sleeping" });
          const data = res?.data || {};
          if (data.success === false) {
            lines.push(`${person.name} could not ${type === "sleep" ? "fall asleep" : "wake up"}${data.reason ? ` (${String(data.reason).replace(/_/g, " ")})` : ""}.`);
          } else {
            lines.push(type === "sleep" ? `${person.name} goes to sleep.` : `${person.name} wakes up.`);
          }
        } else if (type === "home") {
          const res = await base44.functions.invoke("enforceCharacterLocationPresence", {
            character_id: person.id,
            owner_email: currentUser?.email,
            requested_presence_status: "home",
            requested_source_reason: "user_directed_go_home",
            requested_authority: "SceneActivity",
          });
          const data = res?.data || {};
          lines.push(ACCEPTED.includes(data.disposition)
            ? `${person.name} heads home.`
            : `${person.name} cannot go home right now${data.reason ? ` (${String(data.reason).replace(/_/g, " ")})` : ""}.`);
        } else if (type === "endwork") {
          // Off the clock, still where they are — ended through the same canonical presence
          // writer. Nobody is sent home and no new shift is begun.
          const res = await base44.functions.invoke("enforceCharacterLocationPresence", {
            character_id: person.id,
            owner_email: currentUser?.email,
            requested_presence_status: "visiting",
            requested_location_id: person.resolved_current_location_id,
            requested_source_reason: "user_directed_end_workday",
            requested_authority: "SceneActivity",
          });
          const data = res?.data || {};
          lines.push(ACCEPTED.includes(data.disposition)
            ? `${person.name} finishes their workday.`
            : `${person.name} could not end their workday${data.reason ? ` (${String(data.reason).replace(/_/g, " ")})` : ""}.`);
        } else if (type === "work") {
          const workplace = resolveCommandWorkplace(person, locationMap);
          if (!workplace) { lines.push(`${person.name} has no assigned employment.`); continue; }
          // Already working AT that workplace — nothing is restarted and they are not sent
          // anywhere again. A record that says working while the person is physically
          // elsewhere is not attendance, so it never blocks this request.
          const alreadyThere = person.resolved_current_location_id === workplace.id;
          if (person.resolved_presence_status === "at_work" && alreadyThere) {
            lines.push(`${person.name} is already working at ${workplace.name}.`);
            continue;
          }
          const res = await base44.functions.invoke("enforceCharacterLocationPresence", {
            character_id: person.id,
            owner_email: currentUser?.email,
            requested_presence_status: "at_work",
            requested_location_id: workplace.id,
            requested_source_reason: "user_directed_go_to_work",
            requested_authority: "SceneActivity",
          });
          const data = res?.data || {};
          lines.push(ACCEPTED.includes(data.disposition)
            ? (alreadyThere
              ? `${person.name} starts work at ${workplace.name}${workplace.job_title ? ` as ${workplace.job_title}` : ""}.`
              : `${person.name} heads to work at ${workplace.name}.`)
            : `${person.name} cannot go to work right now${data.reason ? ` (${String(data.reason).replace(/_/g, " ")})` : ""}.`);
        }
      } catch (err) {
        lines.push(`${person.name} could not be moved (${err?.message || "unknown error"}).`);
      }
    }

    if (lines.length) setMessages?.((prev) => [...prev, line(lines.join(" "))]);
    // Existing participant synchronization re-reads who is actually here: whoever left is
    // no longer present.
    refresh();
  };

  if (!config) return null;

  return (
    <SceneTargetPicker
      action={{ label: config.label, emoji: config.emoji }}
      targets={config.targets}
      heading={config.heading}
      hint={config.hint}
      multiple
      unavailable={config.unavailable}
      status={{ ...workState.status, ...homeState }}
      rowActions={workState.actions}
      confirmLabel={config.confirmLabel}
      onConfirm={run}
      onClose={() => onClose?.()}
    />
  );
}