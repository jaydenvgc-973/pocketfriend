import React, { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ChevronDown, Heart, Pencil } from "lucide-react";
import { base44 } from "@/api/base44Client";
import { relationshipStatusLabel, resolveRelationshipStatus } from "@/lib/relationshipStatus";
import { characterAvatarUrl } from "@/lib/linkedCharacterRecords";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import RelationshipStatusEditor from "@/components/character/RelationshipStatusEditor";

/**
 * RelationshipStatusRow — the character's overall romantic standing, inside Main Identity.
 *
 * The status is read from the character's own existing records (People in Their World and the
 * Family Member list) plus the status that was deliberately established. It never replaces the
 * individual relationships: those stay where they already are.
 *
 * Every associated person is shown with their own existing avatar and name. One person shows
 * directly; several are listed in an expandable list, so no interest is picked and the rest
 * dropped. Opening one that belongs to this account goes to that character's profile; one that
 * belongs to another account says so instead, because ownership is never bypassed. The
 * relationship itself stays visible either way.
 */

function PersonRow({ name, avatarUrl, onClick, ended, size = "sm" }) {
  const box = size === "md" ? "w-7 h-7" : "w-5 h-5";
  const text = size === "md" ? "text-[11px]" : "text-[10px]";
  return (
    <button
      type="button"
      onClick={onClick}
      className={size === "md"
        ? "w-full flex items-center gap-2 rounded-xl bg-secondary/60 px-2 py-1.5 hover:bg-secondary transition-colors text-left"
        : "flex items-center gap-1.5 rounded-full bg-secondary pl-0.5 pr-2.5 py-0.5 hover:bg-secondary/70 transition-colors max-w-full"}
    >
      {avatarUrl ? (
        <img src={avatarUrl} alt={name} className={`${box} rounded-full object-cover flex-shrink-0`} />
      ) : (
        <span className={`${box} rounded-full bg-primary/20 text-primary ${text} font-semibold flex items-center justify-center flex-shrink-0`}>
          {(name || "?").charAt(0).toUpperCase()}
        </span>
      )}
      <span className="text-foreground font-medium truncate">{name}</span>
      {ended && <span className="ml-auto text-[10px] text-muted-foreground uppercase tracking-wider flex-shrink-0">Ended</span>}
    </button>
  );
}

export default function RelationshipStatusRow({ character, currentUser, avatarLookupCharacters = [] }) {
  const navigate = useNavigate();
  const [expanded, setExpanded] = useState(false);
  const [blocked, setBlocked] = useState(null);
  const [editing, setEditing] = useState(false);

  const { data: statusRecord = null } = useQuery({
    queryKey: ["characterRelationshipStatus", character?.id],
    queryFn: async () => {
      const rows = await base44.entities.CharacterRelationshipStatus.filter({ character_id: character.id }, null, 1);
      return rows?.[0] || null;
    },
    enabled: !!character?.id,
    staleTime: 30000,
  });

  // A failed status read passes null, and the character's own records are read either way —
  // a missing read is never treated as evidence that this character has no relationships.
  const resolved = useMemo(() => resolveRelationshipStatus(character, statusRecord), [character, statusRecord]);
  const isOwner = !!currentUser?.email && character?.owner_email === currentUser.email;
  const associated = resolved.associated || [];

  const personFor = (tie) => {
    if (tie.isUser) {
      return {
        name: tie.name || currentUser?.full_name || "You",
        avatarUrl: currentUser?.generated_avatar_urls?.[0] || currentUser?.avatar_url || null,
        ownerEmail: currentUser?.email || null,
        characterId: null,
        ended: !!tie.ended,
      };
    }
    const linked = tie.characterId ? avatarLookupCharacters.find((c) => c.id === tie.characterId) : null;
    return {
      name: linked?.name || tie.name,
      avatarUrl: characterAvatarUrl(linked) || tie.avatarUrl || null,
      // Ownership comes from the character record itself — never from a name, a family tie or
      // a shared location.
      ownerEmail: linked?.owner_email || null,
      characterId: tie.characterId,
      ended: !!tie.ended,
    };
  };

  const open = (tie) => {
    const person = personFor(tie);
    if (tie.isUser) {
      navigate("/my-profile");
      return;
    }
    if (!person.characterId || person.ownerEmail !== currentUser?.email) {
      setBlocked(person);
      return;
    }
    navigate(`/profile/${person.characterId}`);
  };

  // The people this character already knows, by identity — the only candidates for a status
  // that is about someone. Nobody is invented and no duplicate is created.
  const candidates = useMemo(() => {
    const seen = new Set();
    const list = [];
    for (const entry of [...(character?.fictional_relationships || []), ...(character?.family_members || [])]) {
      const id = entry?.related_character_id || entry?._linked_character_id || entry?.character_id;
      if (!id || id === character?.id || seen.has(id)) continue;
      const linked = avatarLookupCharacters.find((c) => c.id === id);
      const name = linked?.name || entry?.person_name || entry?.name;
      if (!name) continue;
      seen.add(id);
      list.push({ id, name, avatarUrl: characterAvatarUrl(linked) || entry?.avatar_url || entry?.photo_url || null });
    }
    return list.sort((a, b) => a.name.localeCompare(b.name));
  }, [character?.id, character?.fictional_relationships, character?.family_members, avatarLookupCharacters]);

  return (
    <div>
      <div className="flex items-center justify-between gap-2 mb-1">
        <p className="text-muted-foreground uppercase tracking-wider">Relationship Status</p>
        {isOwner && (
          <button
            type="button"
            onClick={() => setEditing(true)}
            className="text-muted-foreground/60 hover:text-foreground transition-colors"
            title="Change relationship status"
          >
            <Pencil className="w-3 h-3" />
          </button>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <span className="text-foreground font-medium flex items-center gap-1.5">
          <Heart className="w-3 h-3 text-pink-400 flex-shrink-0" />
          {relationshipStatusLabel(resolved.status)}
        </span>

        {associated.length === 1 && (
          <PersonRow {...personFor(associated[0])} onClick={() => open(associated[0])} />
        )}

        {associated.length > 1 && (
          <button
            type="button"
            onClick={() => setExpanded((value) => !value)}
            className="flex items-center gap-1 text-muted-foreground hover:text-foreground transition-colors"
          >
            {associated.length} people
            <ChevronDown className={`w-3 h-3 transition-transform ${expanded ? "rotate-180" : ""}`} />
          </button>
        )}
      </div>

      {associated.length > 1 && expanded && (
        <div className="mt-2 space-y-1.5">
          {associated.map((tie) => {
            const person = personFor(tie);
            return (
              <PersonRow
                key={tie.characterId || `${tie.source}:${person.name}`}
                {...person}
                size="md"
                onClick={() => open(tie)}
              />
            );
          })}
        </div>
      )}

      <Dialog open={!!blocked} onOpenChange={(next) => { if (!next) setBlocked(null); }}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Character from a Different Account</DialogTitle>
            <DialogDescription>
              This character belongs to a different user account. Their Character Profile is not accessible from your account.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setBlocked(null)}>Dismiss</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {editing && (
        <RelationshipStatusEditor
          character={character}
          status={resolved.status}
          associated={associated}
          candidates={candidates}
          onClose={() => setEditing(false)}
        />
      )}
    </div>
  );
}