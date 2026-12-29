import { Footprints } from "lucide-react";
import { isCharacterAsleep } from "@/lib/sleepUtils";
import { resolveAvatar } from "@/lib/avatarRegistry";

/**
 * SceneNpcRow — one row in the Who's Here dropdown.
 *
 * Display only: whether this character is selected and what tapping the row does are
 * decided by Scenes and passed in. The row never changes presence itself.
 *
 * A DISABLED row is a residential placeholder: somewhere this person LIVES, while they are
 * actually elsewhere. Their avatar and name are greyed out, the row cannot be tapped, and
 * tapping it can never put them in the scene.
 */
export default function SceneNpcRow({ npc, isSelected, onToggle, status = null, disabled = false, followable = false, isFollowing = false, onToggleFollow = null }) {
  // Someone who is asleep is still here — they are simply asleep. The row says so with
  // the existing sleep state, so the room reads correctly without hiding anyone.
  const asleep = isCharacterAsleep(npc) || ['sleeping', 'napping', 'passed_out'].includes(npc?.resolved_presence_status);
  // WHERE THEY LIVE AND WHERE THEY ARE are two different facts. The dwelling heading
  // above the row already says where they live; this line says what they are doing and
  // where they actually are right now.
  const statusText = status?.label || npc.unit_name || npc.mood || null;
  const statusDetail = status?.detail || (status ? null : (npc.mood ? npc.unit_name : null));
  return (
    <div
      onClick={disabled ? undefined : onToggle}
      role="button"
      aria-disabled={disabled || undefined}
      tabIndex={disabled ? -1 : 0}
      onKeyDown={(e) => { if (disabled) return; if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onToggle?.(); } }}
      className={`w-full flex items-center gap-2 px-3 py-2 text-left transition-colors ${disabled ? "opacity-40 cursor-not-allowed select-none" : "hover:bg-secondary cursor-pointer"}`}
    >
      <div className="w-6 h-6 rounded-full bg-secondary border border-border flex items-center justify-center flex-shrink-0 overflow-hidden">
        {resolveAvatar(npc)
          ? <img src={resolveAvatar(npc)} alt={npc.name} className={`w-full h-full object-cover ${disabled ? "grayscale" : ""}`} />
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
      </div>
      {/* FOLLOW — a choice of its own, made on this person's row. It never selects or
          deselects anyone, and tapping it never closes the list. */}
      {followable && !disabled && (
        <button
          type="button"
          onClick={(e) => { e.stopPropagation(); onToggleFollow?.(npc.id); }}
          onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") e.stopPropagation(); }}
          aria-pressed={isFollowing}
          aria-label={isFollowing ? `Stop following ${npc.name}` : `Follow ${npc.name}`}
          title={isFollowing ? `${npc.name} comes with you — tap to stop` : `Follow ${npc.name} as you move`}
          className={`flex items-center gap-1 px-2 py-1 rounded-full border text-[10px] font-medium flex-shrink-0 transition-colors ${isFollowing ? "bg-primary/15 border-primary/50 text-primary" : "bg-secondary border-border text-muted-foreground hover:text-foreground"}`}
        >
          <Footprints className="w-3 h-3" />
          {isFollowing ? "Following" : "Follow"}
        </button>
      )}
      {isSelected && <div className="w-1.5 h-1.5 rounded-full bg-primary flex-shrink-0" />}
    </div>
  );
}