import { base44 } from '@/api/base44Client';

/**
 * dramaPremiseGate.js
 *
 * Pre-commit check for Insert Drama.
 *
 * Insert Drama's failure mode is repetition: a new name, object, room or
 * stranger wrapped around a development that already happened. Wording-level
 * instructions inside the generation prompt catch most of that, not all of it,
 * so the finished development is judged against the beats already present in
 * this conversation before it is saved.
 *
 * The judgement separates three questions so that a legitimate continuation of
 * an open thread is not mistaken for recycling:
 *   same situation?        — the same kind of thing happening again
 *   same concern family?   — money trouble, medical trouble, theft, and so on
 *   advances an open thread? — genuinely new information or a next step
 *
 * It creates no records, stores nothing, and affects no other Action.
 */
export async function isDuplicateDevelopment({ candidatePremise, candidateArea, priorBeats }) {
  if (!candidatePremise || !priorBeats) return false;

  try {
    const res = await base44.integrations.Core.InvokeLLM({
      prompt: `Judge whether a new story development is THE SAME DEVELOPMENT as one that already happened in this conversation.

DEVELOPMENTS ALREADY USED IN THIS CONVERSATION:
${priorBeats.substring(0, 2400)}

NEW DEVELOPMENT UNDER REVIEW:
premise: ${candidatePremise}
area of life: ${candidateArea || '(unspecified)'}

Answer two questions.

1. same_development — could this development and one above be described as the same situation with substitutions? A different name, relative, object, appliance, room, street, phone number, amount, or wording is NOT a difference. "A stranger accuses her of theft" and "another stranger accuses her of theft" are the same development. "A billing notice for a procedure she never had" and "a consent form for a surgery she already had" are the same development.

2. advances_open_thread — does it genuinely move an already-open thread forward with new information, the next step, a consequence that had not happened yet, or the same thread getting worse? A retelling of the same problem is not advancing.

DO NOT treat any of the following as duplication. They are explicitly allowed:
• The same or comparable SEVERITY as an earlier development. Two different developments may both be devastating.
• The same AREA OF LIFE, concern family, or broad category as an earlier development, when the development itself is different. Two unrelated medical events are two developments.
• Escalation of an open thread, or the next consequence of an earlier event.

A duplicate is ONLY: same_development is true AND advances_open_thread is false.

Return JSON only.`,
      model: 'gemini_3_flash',
      response_json_schema: {
        type: 'object',
        properties: {
          same_development: { type: 'boolean' },
          advances_open_thread: { type: 'boolean' },
          reason: { type: 'string' },
        },
        required: ['same_development', 'advances_open_thread'],
      },
    });

    if (!res) return false;
    return res.same_development === true && res.advances_open_thread !== true;
  } catch (err) {
    // The check never blocks generation — it only skips the extra attempt.
    console.warn('[dramaPremiseGate] Check skipped:', err.message);
    return false;
  }
}