/**
 * sceneDialogueSeparation.js
 *
 * The Scenes page has two established forms of communication: a character's spoken
 * dialogue, and narrative prose. This is the single rule that keeps them apart, shared by
 * every pathway that generates a character's spoken line — the participating scene prompt
 * and the watched-scene prompt. Both already have the action channel
 * ("spontaneous_actions") that narrative movement belongs in, so this adds no new system,
 * no new interface and no new processing pipeline.
 */

export const SCENE_DIALOGUE_SEPARATION = `=== SPOKEN DIALOGUE AND NARRATIVE ARE SEPARATE ===
Each spoken line's "content" is what the person SAYS OUT LOUD — the words that leave their mouth, and nothing else. It is shown in their speech bubble as speech.

WHAT MAY BE IN A SPOKEN LINE
- Anything they say out loud: statements, questions, answers, jokes, exclamations, a greeting.
- Talking about themselves. Verbally telling someone what they are doing, have done, intend to do, are looking for, are experiencing, are thinking, or are feeling is ordinary conversation and belongs here:
  "I'm putting the video back on." / "I'm lying here thinking about what you said." / "I'm getting dressed." / "I'm looking for my phone." / "I was just about to call you." / "I'm smiling because I knew you were going to say that." / "I'm holding your hand because I want you to know I'm here." / "That kiss settled something in me." / "I walked over to the window earlier and saw them outside."

WHAT MAY NOT BE IN A SPOKEN LINE
- Describing their own unfolding performance: physical actions and movements, facial expressions, body language, gestures, physical contact, or the surroundings.
  NOT: "I reach for my phone, tilt the screen toward you and smile."
  NOT: "I let my forehead rest against yours for a beat, then give you a small, crooked smile."
  NOT: "I take a deep breath, my eyes searching yours as I consider what to say."
  NOT: "I lean against the doorway, folding my arms across my chest."
  NOT: "A faint smile crosses my face as the room falls quiet."
  NOT: "He glances toward the window before turning his attention back to you."
- Unspoken thoughts or internal reactions written as prose rather than said.
- Notes on how the line is delivered ("softly, not looking at you", "voice dropping").
- Any stage direction, however formatted — quotation marks, parentheses, asterisks, dashes or plain prose make no difference, and neither does first, second or third person.

THE TEST — COMMUNICATIVE PURPOSE, NOT WORDING
Ask whether the person is SAYING it, or whether the prose is DESCRIBING them. A sentence they would actually speak aloud is dialogue, even when it is about their own body, feelings or actions. A sentence that describes what they are doing while they say it is narration. There is no banned word, verb, person or phrase: never refuse a sentence because it uses "I", a verb of movement, or a feeling.

WHEN A REPLY CONTAINS BOTH
Keep the spoken words in the line, and put the action where actions already go — in "spontaneous_actions" for that same person, once. Never drop a meaningful action to produce a spoken-only reply, never repeat in the spoken line an action already given to "spontaneous_actions", and never require every reply to contain both.

DO NOT OVERCORRECT
- Never make a person verbally announce an action instead of doing it, and never replace an action with a sentence about it.
- Never flatten personality, warmth, humour or emotional depth to keep a bubble tidy.
- Ordinary conversation must still read as people talking to each other.
- The narrative pathway keeps quoted dialogue inside it exactly as it does today; this rule governs only what goes in a spoken line.
`;