import { Footprints } from "lucide-react";
import { isCharacterAsleep } from "@/lib/sleepUtils";

/**
 * SceneNpcRow — one row in the Who's Here dropdown.
 *
 * Display only: whether this character is selected and what tapping the row does are
 * decided by Scenes and passed in. The row never changes presence itself.
 *
 * STAY WITH ME lives on this same entry, beside the character's name. It is the user's own
 * instruction that this person accompanies them the next time they change location through
 * the Scenes location dropdown. It is NOT "With Me": being here now says nothing about
 * coming along, and it is never switched on automatically.
 */
export default function SceneNpcRow({ npc, isSelected, onToggle, status = null, stayWithMe = false, onToggleStayWithMe = null }) {
  // Someone who is asleep is still here — they are simply asleep. The row says so with
  // the existing sleep state, so the room reads correctly without hiding anyone.
  const asleep = isCharacterAsleep(npc) || ['sleeping', 'napping', 'passed_out'].includes(npc?.resolved_presence_status);
  // WHERE THEY LIVE AND WHERE THEY ARE are two different facts. The dwelling heading
  // above the row already says where they live; this line says what they are doing and
  // where they actually are right now.
  const statusText = status?.label || npc.unit_name || npc.mood || null;
  const statusDetail = status?.detail || (status ? null : (npc.mood ? npc.unit_name : null));
  // Only a character selected for this scene can be asked to stay with the user, and only
  // where the user is actually present to change location.
  const canStayWithMe = isSelected && typeof onToggleStayWithMe === "function";
  return (
    <div
      onClick={onToggle}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onToggle?.(); } }}
      className="w-full flex items-center gap-2 px-3 py-2 text-left transition-colors hover:bg-secondary cursor-pointer"
    >
      <div className="w-6 h-6 rounded-full bg-secondary border border-border flex items-center justify-center flex-shrink-0 overflow-hidden">
        {npc.avatar_url
          ? <img src={npc.avatar_url} alt={npc.name} className="w-full h-full object-cover" />
          : <span className="text-[9px] font-bold text-foreground">{npc.name?.[0]}</span>}
      </div>
      <div className="flex-1 min-w-0">
        <p className={`text-xs font-medium truncate ${isSelected ? "text-primary" : "text-foreground"}`}>
          {npc.name}
          {asleep && <span className="ml-1 text-[9px] text-muted-foreground font-normal">Zzz</span>}
        </p>
        {statusText && (
          <p className="text-[10px] text-muted-foreground truncate">
            <span className={status?.state === 'here' ? "text-primary/80" : status?.state === 'out' ? "text-amber-400/80" : ""}>{statusText}</span>
            {statusDetail ? <span className="text-muted-foreground/70"> · {statusDetail}</span> : null}
          </p>
        )}
        {canStayWithMe && (
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); onToggleStayWithMe(); }}
            aria-pressed={stayWithMe}
            title={stayWithMe
              ? `${npc.name} comes with you when you change locations`
              : `Keep ${npc.name} with you when you change locations`}
            className={`mt-1 inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-[9px] font-medium transition-colors ${
              stayWithMe
                ? "bg-primary/15 border-primary/50 text-primary"
                : "bg-secondary border-border text-muted-foreground hover:text-foreground"
            }`}
          >
            <Footprints className="w-2.5 h-2.5" />
            Stay With Me
          </button>
        )}
      </div>
      {isSelected && <div className="w-1.5 h-1.5 rounded-full bg-primary flex-shrink-0" />}
    </div>
  );
}