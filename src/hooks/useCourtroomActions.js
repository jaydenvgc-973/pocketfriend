import { activityBehaviorFor, activityFeedLine } from "@/lib/sceneActivityBehavior";
import { courtActors, courtSubjects, courtActionLine } from "@/lib/courtroomActions";

/**
 * useCourtroomActions — the courtroom's own runner on the Scenes page.
 *
 * The roles the setup assigned decide who may perform each courtroom activity, and each
 * activity runs through the established scene narrative as an attributed action line — an
 * established character and the court's own temporary person are equally eligible, because
 * authority comes from the role, never from having a permanent record.
 *
 * `courtContinue` lets the proceeding carry on by itself: the judge directs the next step and
 * the person addressed answers, through the same continuation pathway the scene already uses.
 * Nothing here narrates, rules or settles an outcome.
 */
export default function useCourtroomActions({
  courtCase,
  recordProceedingStep,
  observeMode,
  observeCast,
  runObserveBeat,
  setMessages,
  sendMessage,
  setCourtActorAction,
  setCourtSubjectAction,
}) {
  const runCourtAction = (action, actor, subject = null) => {
    if (!actor?.id) return;
    const subjects = courtSubjects(courtCase, action.id).filter((p) => p.id !== actor.id);
    if (!subject && subjects.length > 0) { setCourtSubjectAction({ action, actor }); return; }
    const line = courtActionLine(action, actor, subject);
    // What was actually performed becomes part of this proceeding's own record, so the strip
    // can show where the case has got to. It changes no rule and settles no outcome.
    recordProceedingStep?.(action.id);
    // The proceeding itself is unchanged; only its presentation is: a courtroom action
    // from the strip is a centered scene activity, never an outgoing message, and the
    // court's own wording still reaches the scene through `direction`.
    const courtActivity = {
      content: activityFeedLine({ actionId: action.id, label: action.label, participants: [actor.name] }),
      emoji: action.emoji,
      behavior: activityBehaviorFor(action),
      direction: line,
    };
    if (observeMode) {
      if (observeCast.length >= 2) runObserveBeat({ direction: line, actorName: actor.name, activity: courtActivity });
      else setMessages((prev) => [...prev, { id: `court_${Date.now()}`, sender: "activity", content: courtActivity.content, emoji: action.emoji, is_canon_event: courtActivity.behavior === "immediate", timestamp: new Date().toISOString() }]);
      return;
    }
    sendMessage(line, true, null, null, null, null, null, false, null, courtActivity);
  };

  // A single eligible actor acts directly; several open the existing target picker.
  const startCourtAction = (action) => {
    const actors = courtActors(courtCase, action.id);
    if (actors.length === 0) return;
    if (actors.length === 1) { runCourtAction(action, actors[0]); return; }
    setCourtActorAction(action);
  };

  // LET THE COURT CONTINUE — the judge directs the next step of this same proceeding, and
  // whoever is addressed answers. It is the existing continuation pathway, so what has
  // already happened in the room stays the foundation of what happens next.
  const courtContinue = () => {
    if (!courtCase) return;
    const judge = (courtCase.assignments || []).find((a) => a.roleKey === "judge");
    const line = `[⚖️ The court continues — ${judge ? `${judge.name} (${judge.roleLabel || "Judge"})` : "the court"} directs the next step of this proceeding]`;
    const courtActivity = { content: "Court continues", emoji: "⚖️", direction: line };
    if (observeMode) { runObserveBeat({ direction: line, activity: courtActivity }); return; }
    sendMessage(line, true, null, null, null, null, null, false, null, courtActivity);
  };

  return { runCourtAction, startCourtAction, courtContinue };
}