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
export const resolveCommandWorkplace = (person, locationMap) => {
  const jobs = resolveEmployment(person, Object.values(locationMap || {})).jobs.filter((job) => job.location_id);
  const job = jobs[0] || null;
  return job ? { id: job.location_id, name: job.location_name || "work" } : null;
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
  const people = useMemo(
    () => (candidates || []).filter((p) => p?.id && !p.isUser && p.id !== currentUser?.id),
    [candidates.map((p) => p.id).join(","), currentUser?.id]
  );

  // The authoritative records for the people being asked about. A scene entry may carry
  // only identity; employment, presence and the workplace link live on the full record.
  const idsKey = people.map((p) => p.id).join(",");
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
    () => people.map((p) => fullRecords?.get(p.id) || p),
    [people, fullRecords]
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
      // Already working — their workday was started by the employment system or by Start.
      if (presence === "at_work") {
        status[person.id] = { label: "Working", tone: "green" };
        continue;
      }
      // Physically at one of their workplaces without having begun the workday.
      const atJob = jobs.find((job) => job.location_id === here);
      if (atJob) {
        status[person.id] = { label: "At work — not started", tone: "amber" };
        actions[person.id] = { label: "Start", onClick: () => startShift(person, atJob) };
      }
    }
    return { status, actions };
  }, [command, fullRecords, records, locations]);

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
  }, [command, people, records, fullRecords]);

  const run = async (chosen) => {
    const type = command;
    onClose?.();
    const picked = (chosen || []).filter((p) => p?.id);
    if (!type || picked.length === 0) return;
    const lines = [];

    for (const person of picked) {
      try {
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
        } else if (type === "work") {
          const workplace = resolveCommandWorkplace(person, locationMap);
          if (!workplace) { lines.push(`${person.name} has no assigned employment.`); continue; }
          // Already on shift — nothing is restarted and they are not sent anywhere again.
          if (person.resolved_presence_status === "at_work") { lines.push(`${person.name} is already working.`); continue; }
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
            ? `${person.name} heads to work.`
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
      status={workState.status}
      rowActions={workState.actions}
      confirmLabel={config.confirmLabel}
      onConfirm={run}
      onClose={() => onClose?.()}
    />
  );
}