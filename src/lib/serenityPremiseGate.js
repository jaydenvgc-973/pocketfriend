import { base44 } from '@/api/base44Client';

/**
 * serenityPremiseGate.js
 *
 * Pre-commit check for Insert Serenity.
 *
 * Insert Serenity's failure mode is repetition in the other direction: pleasant moments
 * come back wearing new surface details — a different stranger, a different amount, a
 * different flavor of the same kindness. Wording-level rules inside the prompt catch most
 * of that, not all of it, so the finished moment is judged against the beats already
 * present in this conversation before it is saved.
 *
 * The judgement separates three questions so that a legitimate next step of an open
 * thread is not mistaken for recycling:
 *   same moment?      — the same kind of pleasant thing happening again
 *   same area of life? — money, kindness from a stranger, old friend returning, and so on
 *   a genuine next step? — new information or a real continuation, not a repeat
 *
 * It creates no records, stores nothing, and affects no other Action.
 */
export async function isRepeatedSerenity({ candidatePremise, candidateArea, priorBeats }) {
  if (!candidatePremise || !priorBeats) return false;

  try {
    const res = await base44.integrations.Core.InvokeLLM({
      prompt: `Judge whether a new positive development is THE SAME DEVELOPMENT as one that already happened in this conversation.

POSITIVE DEVELOPMENTS ALREADY USED IN THIS CONVERSATION:
${priorBeats.substring(0, 2400)}

NEW DEVELOPMENT UNDER REVIEW:
premise: ${candidatePremise}
area of life: ${candidateArea || '(unspecified)'}

Answer two questions.

1. same_development — could this development and one above be described as the same situation with substitutions? A different person, amount, place, flavour, or wording is NOT a difference. "A stranger buys her coffee" and "a stranger buys her lunch" are one development. "An old friend calls" and "a former classmate texts out of nowhere" are one development.

2. genuine_next_step — does it actually move an already-open thread forward (the invitation arrives, the new hobby is tried for the first time, the friend follows through, the good news turns out even better), rather than restating the same pleasant thing?

DO NOT treat any of the following as duplication. They are explicitly allowed:
• The same or comparable EMOTIONAL INTENSITY as an earlier development. Two different developments may both be overwhelming.
• The same AREA OF LIFE or broad category as an earlier development, when the development itself is different. Two unrelated pieces of good news are two developments.
• Escalation of an open thread, or the next step of an earlier good thing.

A duplicate is ONLY: same_development is true AND genuine_next_step is false.

Return JSON only.`,
      model: 'gemini_3_flash',
      response_json_schema: {
        type: 'object',
        properties: {
          same_development: { type: 'boolean' },
          genuine_next_step: { type: 'boolean' },
          reason: { type: 'string' },
        },
        required: ['same_development', 'genuine_next_step'],
      },
    });

    if (!res) return false;
    return res.same_development === true && res.genuine_next_step !== true;
  } catch (err) {
    // The check never blocks generation — it only skips the extra attempt.
    console.warn('[serenityPremiseGate] Check skipped:', err.message);
    return false;
  }
}