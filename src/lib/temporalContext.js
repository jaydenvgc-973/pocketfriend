/**
 * temporalContext.js — what moment it is, in plain language, for the people in it.
 *
 * This is not a clock on screen. It is the circumstance a character is living in: night is
 * night, morning is morning. It is given to the generators that actually produce a
 * character's words and a scene's narration, so nobody greets someone at 9:30 PM as though
 * the day has just started.
 *
 * It never asks anyone to announce the time. Knowing the hour and talking about the hour
 * are different things, and only the first is wanted.
 */

import { formatClockTime, formatFullDate, localTimeOfDay, safeTimeZone } from "./timeZone";

const PERIOD_WORDING = {
  late_night: "late at night, deep in the small hours",
  early_morning: "early morning, the day only just beginning",
  morning: "morning",
  late_morning: "late morning",
  midday: "the middle of the day",
  afternoon: "afternoon",
  evening: "evening",
  night: "night",
};

/** A short circumstance line — "night, 9:30 PM" — for a heading. */
export function temporalSummary(nowIso, timeZone) {
  const period = localTimeOfDay(nowIso, timeZone);
  return `${PERIOD_WORDING[period] || period}, ${formatClockTime(nowIso, timeZone)}`;
}

/**
 * The block handed to a character generator. It states the moment and the one rule that
 * matters: live in it, do not narrate it.
 */
export function buildTemporalContext({ nowIso = new Date().toISOString(), timeZone, placeName = null } = {}) {
  const zone = safeTimeZone(timeZone);
  const period = localTimeOfDay(nowIso, zone);
  const clock = formatClockTime(nowIso, zone);
  const date = formatFullDate(nowIso, zone);
  return `=== THE MOMENT YOU ARE IN ===
It is ${PERIOD_WORDING[period] || period} on ${date}. The local time is ${clock}${placeName ? ` where you are, at ${placeName}` : ""}.
Live inside that: your energy, mood, plans, appetite, and how you talk all belong to this hour. Night is not morning. If it is late, the day is over; if it is early, it has just begun.
This is what you know, not something to recite. Nobody opens their mouth to state the time. You may say "good morning", "it's getting late", "it's almost midnight", "look, the sun is coming up", "I have to be at work by eight", or ask what time it is — ordinary people talk about the hour when it is worth talking about. There is no rule against mentioning it, and no requirement to.
You may talk about yesterday afternoon or tomorrow morning. Remembering another hour is not a mistake, and only this moment is "now".
=== END THE MOMENT ===`;
}