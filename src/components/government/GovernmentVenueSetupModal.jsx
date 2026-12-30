import { useEffect, useMemo, useRef, useState } from "react";
import { base44 } from "@/api/base44Client";
import { Button } from "@/components/ui/button";
import GovernmentModalShell from "./GovernmentModalShell";
import GovernmentCharacterPicker from "./GovernmentCharacterPicker";
import { CITY_HALL_PURPOSES, COURT_CASE_TYPES, getCourtRolesForCaseType } from "@/lib/governmentVenues";
import { roleAcceptsCharacter } from "@/lib/courtParticipation";
import {
  resolveGovernmentCrossAccountCharacters,
  isOwnAccountCharacter,
} from "@/lib/governmentCrossAccountCharacters";
import useLocationPeopleIdentities from "@/hooks/useLocationPeopleIdentities";
import { assignedJudge, isCharacterRecordId, judges } from "@/lib/courtStaffSelection";
import uniqueById from "@/lib/uniqueById";

// Character types that are real records and may take a courtroom role. npc_regular is
// the world's regular NPCs; the others are the account's own NPC records.
const NPC_COURT_TYPES = ["npc_regular", "npc_fictitious", "npc_family_member", "npc_world_service"];

/**
 * THE SAME PERSON APPEARS ONCE IN A ROLE LIST.
 *
 * The modal is fed by several established sources, and one character can legitimately be
 * returned by more than one of them: the Scenes roster already carries the regular NPCs that
 * the courthouse roster appends again, and a courthouse employee also resolves through the
 * place's own assignments. Every list is therefore assembled by the character's own id
 * (uniqueById) — the first resolved record is kept and each later reference to that same id is
 * dropped, so the resolved identity, photograph, ownership and professional assignment survive
 * untouched. The name is never the key: two different people may share one.
 */

/**
 * GovernmentVenueSetupModal — establishes what a City Hall or Courthouse visit is
 * before the scene begins. It is a setup, not a decision: nothing official happens
 * here, and cancelling leaves every record untouched.
 *
 * Every participant field uses GovernmentCharacterPicker, which follows Pocketfriend's
 * established selection organization: the account's own characters first (alphabetical),
 * then the cross-account characters the user already knows (alphabetical, clearly
 * marked). Defendant and Plaintiff are the exception — only characters this account owns
 * may hold a role that carries legal consequences. Jurors exclude anyone currently in
 * custody; witnesses may include them, because a witness can testify remotely.
 *
 * City Hall: why the characters are there, and — for a civil marriage — the two people
 * getting married plus optional witnesses. The ceremony itself still has to take place.
 * Courthouse: the case type, what the case is about, and who holds each role. Roles the
 * user leaves unassigned are filled by the court's own temporary people; witnesses and
 * jurors stay optional.
 */
export default function GovernmentVenueSetupModal({
  open,
  venueType,
  location,
  characters = [],
  currentUser = null,
  // A case already under way. Opening the setup on it shows its own information and role
  // assignments so they can be filled or changed — it never begins a second case.
  activeCase = null,
  onClose,
  onBegin,
}) {
  const isCourthouse = venueType === "courthouse";
  const myEmail = currentUser?.email || null;

  const [purpose, setPurpose] = useState("general_visit");
  const [spouseA, setSpouseA] = useState("");
  const [spouseB, setSpouseB] = useState("");
  const [witnessIds, setWitnessIds] = useState([]);

  const [caseType, setCaseType] = useState("criminal");
  const [description, setDescription] = useState("");
  const [roles, setRoles] = useState({});

  const [crossAccount, setCrossAccount] = useState([]);

  // Cases this court has saved for continuation, and the one being continued. The public
  // option is off unless the user turns it on.
  const [pausedCases, setPausedCases] = useState([]);
  const [resumed, setResumed] = useState(null);
  const [publicCase, setPublicCase] = useState(false);

  // Roles this user chose themselves. An automatic selection never replaces one of these.
  const manualRolesRef = useRef(new Set());

  useEffect(() => {
    if (!open) return;
    manualRolesRef.current = new Set();
    setPurpose("general_visit");
    setSpouseA("");
    setSpouseB("");
    setWitnessIds([]);
    setResumed(null);
    setPublicCase(false);
    // A case already under way opens with its own information and role assignments.
    if (venueType === "courthouse" && activeCase) {
      setCaseType(activeCase.case_type || "criminal");
      setDescription(activeCase.description || "");
      setRoles(activeCase.roles || {});
      setPublicCase(activeCase.public_case === true);
      return;
    }
    setCaseType("criminal");
    setDescription("");
    setRoles({});
  }, [open, venueType, activeCase?.case_id]);

  // A regular NPC is a real character record with a real presence — living somewhere,
  // holding a job, physically in places. Its NPC type is never a reason to be missing
  // from a court proceeding, so the NPC character types are accepted here exactly like
  // an active character. Only the synthetic stand-ins (npc_-prefixed ids with no record)
  // stay out, because they cannot hold a role or testify.
  const eligible = useMemo(
    () => uniqueById((characters || []).filter((c) =>
      c?.id && !String(c.id).startsWith("npc_")
      && (c.isNpc !== true || NPC_COURT_TYPES.includes(c.character_type))
      && !["deleted", "soft_deleted", "merged", "deceased"].includes(c.status)
      && c.life_status !== "deceased"
    )),
    [characters]
  );

  // Group 1 — the account's own characters. Legacy records without an owner_email that
  // are visible in this roster are the account's own; they are never hidden.
  const ownCharacters = useMemo(
    () => eligible.filter((c) => isOwnAccountCharacter(c, myEmail)),
    [eligible, myEmail]
  );

  // Already-visible characters owned by another account (e.g. staff of a shared location
  // that is in this roster) belong with the cross-account group, labelled by owner.
  const otherOwnedCharacters = useMemo(
    () => eligible.filter((c) => !isOwnAccountCharacter(c, myEmail)),
    [eligible, myEmail]
  );

  const eligibleKey = eligible.map((c) => c.id).sort().join(",");

  // The courthouse's own employees, resolved through the place's existing assignments, so
  // its Judge and officials are offered and displayed by their real identity even when
  // they belong to another account. Nothing is offered that the place does not employ.
  // Every employed person on the courthouse roster — on duty or not. An off-duty employee
  // remains identifiable; their working status is a separate question from who they are.
  const staffIds = useMemo(() => {
    if (!isCourthouse || !location?.id) return [];
    const ids = new Set();
    (location.worker_character_ids || []).forEach((id) => ids.add(id));
    (location.workplaces || []).forEach((w) => (w.worker_character_ids || []).forEach((id) => ids.add(id)));
    return [...ids].filter(isCharacterRecordId);
  }, [isCourthouse, location]);
  const staffPeople = useLocationPeopleIdentities({ locationId: location?.id, ids: staffIds });
  const staffPool = useMemo(
    () => staffIds
      .filter((id) => !eligible.some((c) => c.id === id))
      .map((id) => {
        const person = staffPeople[id];
        if (!person?.name) return null;
        return {
          id,
          name: person.name,
          avatar_url: person.avatar_url || null,
          owner_email: person.owner_email || null,
          account_email: person.owner_email || null,
          is_cross_account: true,
        };
      })
      .filter(Boolean),
    [staffIds, staffPeople, eligible]
  );

  // PROFESSIONAL QUALIFICATION. Only a person the courthouse itself has assigned as a Judge
  // may be offered or auto-selected as the Judge. Courthouse employment, presence, account
  // ownership or roster membership never qualifies anyone, so an Official is never treated
  // as interchangeable with a Judge. Availability is evaluated from the existing employment
  // and presence information supplied above, never from a missing field.
  const courtJudges = useMemo(
    () => (isCourthouse && location?.id ? judges(location, staffPeople) : []),
    [isCourthouse, location, staffPeople]
  );
  const judgeIds = useMemo(() => new Set(courtJudges.map((j) => j.id)), [courtJudges]);

  // Group 2 — cross-account characters this account already knows, resolved through the
  // existing contact graph. Nothing outside it is offered.
  useEffect(() => {
    if (!open || !myEmail) { setCrossAccount([]); return; }
    let cancelled = false;
    setCrossAccount([]);
    resolveGovernmentCrossAccountCharacters({ ownCharacters: eligible, userEmail: myEmail })
      .then((list) => { if (!cancelled) setCrossAccount(list); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [open, myEmail, eligibleKey]);

  // The cases this court has saved for continuation, offered so one can be selected and
  // continued. Nothing is saved automatically: a case appears here only because the user
  // paused it.
  useEffect(() => {
    if (!open || !isCourthouse || !location?.id || !myEmail) { setPausedCases([]); return; }
    let cancelled = false;
    setPausedCases([]);
    base44.entities.CourtCaseRecord.filter(
      { owner_email: myEmail, location_id: location.id, status: "paused" },
      "-paused_at", 20
    )
      .then((rows) => { if (!cancelled) setPausedCases(rows || []); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [open, isCourthouse, location?.id, myEmail]);

  const crossPool = useMemo(() => {
    const seen = new Set();
    const list = [];
    [...crossAccount, ...otherOwnedCharacters, ...staffPool].forEach((c) => {
      if (!c?.id || seen.has(c.id)) return;
      seen.add(c.id);
      list.push(c.is_cross_account ? c : { ...c, is_cross_account: true, account_email: c.owner_email });
    });
    return list.sort((a, b) =>
      (a.owner_email || "").localeCompare(b.owner_email || "") ||
      (a.name || "").localeCompare(b.name || "")
    );
  }, [crossAccount, otherOwnedCharacters, staffPool]);

  // The identity of everyone this setup offered, so a person the user assigned holds that role
  // even when they are not in the scene's own roster.
  const rolePeople = useMemo(() => {
    const people = {};
    [...ownCharacters, ...crossPool, ...staffPool].forEach((c) => {
      if (!c?.id) return;
      people[c.id] = {
        id: c.id,
        name: c.name,
        owner_email: c.owner_email || c.account_email || null,
        avatar_url: c.avatar_url || null,
      };
    });
    return people;
  }, [ownCharacters, crossPool, staffPool]);

  // A paused case carries its original description and a summary of what happened in the
  // earlier proceedings, so the case reads as one continuing matter. Who takes part is chosen
  // again with the same controls.
  const selectPausedCase = (file) => {
    manualRolesRef.current = new Set();
    setCaseType(file.case_type || "criminal");
    setDescription([
      file.description || "",
      file.summary ? `What happened in earlier proceedings: ${file.summary}` : "",
    ].filter(Boolean).join("\n\n"));
    setRoles({});
    setPublicCase(file.is_public === true);
    setResumed(file);
  };

  /** The two groups a role may draw from, after that role's own eligibility rules. */
  const poolFor = (role) => {
    const keep = (c) => roleAcceptsCharacter(role, c)
      // The Judge control offers the court's professionally designated Judges only.
      && (role?.key !== "judge" || judgeIds.has(c.id));
    // One row per person in THIS role's list. The account's own roster and the cross-account
    // pool are assembled together here, so a character returned by both is offered once, by
    // the record this account resolved first — never twice, and never merged with anyone else.
    const own = uniqueById(ownCharacters.filter(keep));
    const offered = new Set(own.map((c) => c.id));
    const cross = role?.ownAccountOnly
      ? []
      : uniqueById(crossPool.filter(keep)).filter((c) => !offered.has(c.id));
    // Someone who already holds this role in the case under way is shown as its holder, even
    // when the roster this setup was opened with no longer offers them.
    const held = (activeCase?.assignments || [])
      .filter((a) => a.roleKey === role.key && a.characterId && !a.remote)
      .filter((a) => !own.some((c) => c.id === a.characterId) && !cross.some((c) => c.id === a.characterId))
      .map((a) => {
        const known = rolePeople[a.characterId];
        const mine = !known?.owner_email || known.owner_email === myEmail;
        return {
          id: a.characterId,
          name: a.name,
          avatar_url: known?.avatar_url || null,
          owner_email: known?.owner_email || null,
          account_email: known?.owner_email || null,
          is_cross_account: !mine,
          _mine: mine,
        };
      });
    return {
      own: [...own, ...held.filter((h) => h._mine)],
      cross: [...cross, ...held.filter((h) => !h._mine)],
    };
  };

  const courtRoles = getCourtRolesForCaseType(caseType);

  // THE COURT'S OWN JUDGE HEARS ITS CASES.
  // The Judge this courthouse has assigned and who is available now fills the role as the
  // setup opens — the account the Judge belongs to is never a condition. A choice the user
  // made is never overwritten, and a Judge who is off duty leaves the role to the court's
  // existing temporary personnel.
  const judgeCandidate = useMemo(
    () => (isCourthouse && location?.id ? assignedJudge(location, staffPeople) : null),
    [isCourthouse, location, staffPeople]
  );

  useEffect(() => {
    if (!open || !isCourthouse) return;
    if (manualRolesRef.current.has("judge")) return;
    if (roles.judge) return;
    const id = judgeCandidate?.id;
    if (!id) return;
    // The Judge's identity must be known before they are shown as selected, so the role
    // never reads as filled by someone the control cannot name.
    const identityKnown = eligible.some((c) => c.id === id)
      || crossPool.some((c) => c.id === id)
      || !!staffPeople[id];
    if (!identityKnown) return;
    setRoles((prev) => (prev.judge ? prev : { ...prev, judge: id }));
  }, [open, isCourthouse, judgeCandidate, roles.judge, eligible, crossPool, staffPeople]);

  const setRole = (key, value) => {
    manualRolesRef.current.add(key);
    setRoles((prev) => ({ ...prev, [key]: value }));
  };
  const toggleMulti = (key, id) => {
    manualRolesRef.current.add(key);
    setRoles((prev) => {
      const current = Array.isArray(prev[key]) ? prev[key] : [];
      return { ...prev, [key]: current.includes(id) ? current.filter((x) => x !== id) : [...current, id] };
    });
  };

  // A person holds one role. Anyone already committed elsewhere is offered disabled
  // instead of being duplicated into a conflicting role.
  const conflictIds = (key) => {
    const ids = new Set();
    Object.entries(roles).forEach(([k, v]) => {
      if (k === key) return;
      (Array.isArray(v) ? v : [v]).filter(Boolean).forEach((id) => ids.add(id));
    });
    return [...ids];
  };

  const marriageReady = spouseA && spouseB && spouseA !== spouseB;
  const courtReady = description.trim().length >= 4;

  const begin = () => {
    if (isCourthouse) {
      if (!courtReady) return;
      onBegin?.({
        venue: "courthouse",
        case_type: caseType,
        description: description.trim(),
        roles,
        // Off unless the user turned it on: a case is never made public by default.
        public_case: publicCase === true,
        role_people: rolePeople,
        // The case already under way, so this saves its roles instead of starting another.
        court_case_id: activeCase?.case_id || null,
        // The paused case being continued, which is used up once the proceeding resumes. Its
        // narrative summary travels with it, so the continued case keeps the account of what
        // happened in its earlier sessions.
        resumed_case_id: resumed?.id || null,
        resumed_summary: resumed?.summary || '',
      });
      onClose?.();
      return;
    }
    if (purpose === "civil_marriage" && !marriageReady) return;
    onBegin?.({
      venue: "city_hall",
      purpose,
      marriage: purpose === "civil_marriage"
        ? { spouse_a_id: spouseA, spouse_b_id: spouseB, witness_ids: witnessIds }
        : null,
    });
    onClose?.();
  };

  const marriagePool = {
    own: ownCharacters,
    cross: crossPool,
  };
  const spouseOptions = (excludeId) => ({
    own: marriagePool.own.filter((c) => c.id !== excludeId),
    cross: marriagePool.cross.filter((c) => c.id !== excludeId),
  });

  const footer = (
    <Button onClick={begin} disabled={isCourthouse ? !courtReady : (purpose === "civil_marriage" && !marriageReady)} className="w-full rounded-xl">
      {isCourthouse ? (activeCase ? "Update Court Case" : "Begin Court Case") : "Begin City Hall Scene"}
    </Button>
  );

  return (
    <GovernmentModalShell
      open={open}
      onClose={onClose}
      wide
      title={isCourthouse ? "Set Up Your Court Case" : "Welcome to City Hall"}
      subtitle={isCourthouse
        ? "Decide what's being tried and who will participate. Roles you leave unassigned are filled by temporary people of the court."
        : "What brings you here today? Choose an activity and the characters involved, or continue with a general visit."}
      footer={footer}
    >
      {!isCourthouse && (
        <>
          <div className="space-y-1.5">
            {CITY_HALL_PURPOSES.map((p) => (
              <button
                key={p.id}
                onClick={() => setPurpose(p.id)}
                className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl border text-left transition-colors ${purpose === p.id ? "bg-primary/10 border-primary/50" : "bg-secondary border-border hover:border-primary/30"}`}
              >
                <span className="text-base leading-none">{p.emoji}</span>
                <span className="text-xs font-medium text-foreground">{p.label}</span>
              </button>
            ))}
          </div>

          {purpose === "civil_marriage" && (
            <div className="space-y-3 pt-1 border-t border-border">
              <p className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground pt-2">Characters getting married</p>

              <div className="space-y-1.5">
                <label className="text-[11px] text-foreground/80">Person 1</label>
                <GovernmentCharacterPicker
                  characters={spouseOptions(spouseB).own}
                  crossAccountCharacters={spouseOptions(spouseB).cross}
                  selectedIds={spouseA ? [spouseA] : []}
                  onToggle={(id) => setSpouseA(id)}
                  clearLabel="Choose who…"
                  onClear={() => setSpouseA("")}
                  maxHeightClass="max-h-40"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-[11px] text-foreground/80">Person 2</label>
                <GovernmentCharacterPicker
                  characters={spouseOptions(spouseA).own}
                  crossAccountCharacters={spouseOptions(spouseA).cross}
                  selectedIds={spouseB ? [spouseB] : []}
                  onToggle={(id) => setSpouseB(id)}
                  clearLabel="Choose who…"
                  onClear={() => setSpouseB("")}
                  maxHeightClass="max-h-40"
                />
              </div>

              {spouseA && spouseB && spouseA === spouseB && <p className="text-[11px] text-destructive">Choose two different people.</p>}

              <div className="space-y-1.5">
                <label className="text-[11px] text-foreground/80">Witnesses <span className="text-muted-foreground">— optional</span></label>
                <GovernmentCharacterPicker
                  characters={marriagePool.own.filter((c) => c.id !== spouseA && c.id !== spouseB)}
                  crossAccountCharacters={marriagePool.cross.filter((c) => c.id !== spouseA && c.id !== spouseB)}
                  selectedIds={witnessIds}
                  onToggle={(id) => setWitnessIds((prev) => prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id])}
                  multiple
                  maxHeightClass="max-h-40"
                />
              </div>

              <p className="text-[10px] text-muted-foreground leading-relaxed">
                The ceremony is played out in the scene. The marriage is recorded through the existing marriage system when the ceremony actually takes place, so no second confirmation appears afterwards.
              </p>
            </div>
          )}
        </>
      )}

      {isCourthouse && (
        <>
          {/* A case already under way: this same setup reopens it. */}
          {activeCase && (
            <p className="text-[10px] text-primary leading-relaxed">
              This case is already under way. What you set here changes its roles — the proceeding is not restarted.
            </p>
          )}

          {/* Cases this court has saved for continuation. */}
          {!activeCase && pausedCases.length > 0 && (
            <div className="space-y-1.5">
              <p className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">Paused cases at this court</p>
              {pausedCases.map((file) => (
                <button
                  key={file.id}
                  onClick={() => selectPausedCase(file)}
                  className={`w-full flex items-center gap-2 px-3 py-2 rounded-xl border text-left transition-colors ${resumed?.id === file.id ? "bg-primary/10 border-primary/50" : "bg-secondary border-border hover:border-primary/30"}`}
                >
                  <span className="text-base leading-none">⏸️</span>
                  <span className="flex-1 min-w-0 text-xs font-medium text-foreground truncate">{file.label}</span>
                  <span className="text-[10px] text-muted-foreground flex-shrink-0">
                    {file.paused_at ? new Date(file.paused_at).toLocaleDateString("en-US", { timeZone: "America/New_York" }) : ""}
                  </span>
                </button>
              ))}
              <p className="text-[10px] text-muted-foreground leading-relaxed">
                Selecting a paused case fills in its original description and what happened in the earlier proceedings. Choose who is taking part, then begin.
              </p>
            </div>
          )}

          <div className="space-y-2">
            <label className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">Case type</label>
            <select value={caseType} onChange={(e) => { setCaseType(e.target.value); setRoles({}); manualRolesRef.current = new Set(); }} className="w-full h-9 rounded-xl bg-secondary border border-border px-3 text-sm text-foreground">
              {COURT_CASE_TYPES.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
            </select>
          </div>

          <div className="space-y-2">
            <label className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">What is the case about?</label>
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={3}
              placeholder="e.g. A defendant is on trial for burglary. / Two neighbours are disputing property damage. / A character is appearing for sentencing following a conviction."
              className="w-full rounded-xl bg-secondary border border-border px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground resize-none"
            />
            <p className="text-[10px] text-muted-foreground">Your description guides the courtroom narrative. It is never replaced with an unrelated case.</p>
          </div>

          {/* Off by default: the case is only reported when the user makes it public. */}
          <button
            onClick={() => setPublicCase((v) => !v)}
            aria-pressed={publicCase}
            className={`w-full flex items-start gap-2.5 px-3 py-2 rounded-xl border text-left transition-colors ${publicCase ? "bg-primary/10 border-primary/50" : "bg-secondary border-border hover:border-primary/30"}`}
          >
            <span className={`mt-0.5 w-4 h-4 rounded border flex items-center justify-center flex-shrink-0 text-[10px] ${publicCase ? "bg-primary border-primary text-primary-foreground" : "border-border"}`}>
              {publicCase ? "✓" : ""}
            </span>
            <span className="min-w-0">
              <span className="block text-xs font-medium text-foreground">Make this case public for The Weekly</span>
              <span className="block text-[10px] text-muted-foreground">Off by default. When on, The Weekly may report this case while it is still under way.</span>
            </span>
          </button>

          <div className="space-y-3 pt-1 border-t border-border">
            <p className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground pt-2">Courtroom roles</p>
            {courtRoles.map((role) => {
              const { own, cross } = poolFor(role);
              const selected = role.multiple
                ? (Array.isArray(roles[role.key]) ? roles[role.key] : [])
                : (roles[role.key] ? [roles[role.key]] : []);
              return (
                <div key={role.key} className="space-y-1.5">
                  <label className="text-[11px] text-foreground/80">
                    {role.label}
                    {role.optional && <span className="text-muted-foreground"> — optional</span>}
                  </label>
                  <GovernmentCharacterPicker
                    characters={own}
                    crossAccountCharacters={cross}
                    selectedIds={selected}
                    onToggle={(id) => { if (role.multiple) toggleMulti(role.key, id); else setRole(role.key, id); }}
                    multiple={role.multiple}
                    disabledIds={conflictIds(role.key)}
                    clearLabel={role.multiple ? null : "Filled by a temporary court official"}
                    onClear={() => setRole(role.key, "")}
                    maxHeightClass={role.multiple ? "max-h-44" : "max-h-40"}
                  />
                  {role.ownAccountOnly && (
                    <p className="text-[10px] text-muted-foreground">Only characters on your own account can hold this role.</p>
                  )}
                  {role.excludeIncarcerated && (
                    <p className="text-[10px] text-muted-foreground">A character currently in custody cannot serve on a jury. A past record alone does not disqualify them.</p>
                  )}
                  {role.key === "witnesses" && (
                    <p className="text-[10px] text-muted-foreground">A witness who is in custody testifies remotely and is not released by testifying.</p>
                  )}
                </div>
              );
            })}
            <p className="text-[10px] text-muted-foreground leading-relaxed">
              Witnesses and jurors are never required. A case still proceeds without them, and no one is made a witness or juror just because they are in the building.
            </p>
            <p className="text-[10px] text-muted-foreground leading-relaxed">
              A character in custody may still be the defendant or a witness, and takes part remotely without their sentence or custody changing. A hospitalized character may still be the defendant and appears remotely; while hospitalized they cannot hold another courtroom role. A work shift or a class never excludes anyone — court takes precedence while the proceeding runs and their own schedule resumes afterwards.
            </p>
          </div>
        </>
      )}
    </GovernmentModalShell>
  );
}