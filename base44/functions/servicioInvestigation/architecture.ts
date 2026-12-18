/**
 * servicioInvestigation/architecture.ts
 *
 * The maintained knowledge an investigation reasons against: the established principles, the
 * architecture map, the function registry, and the established requirements a current
 * behaviour can be compared with.
 *
 * This module is a REFERENCE, not evidence. Nothing here is presented as an observation of the
 * live application. Observations come from sources.ts, which actually reads records. Keeping
 * the two apart is what stops a written principle from being mistaken for a retrieved finding.
 */

/** The established principles. An investigation reports a contradiction when behaviour breaks one. */
export const ESTABLISHED_PRINCIPLES = [
  {
    id: 'P1',
    text: 'Existing cross-account character contacts demonstrate intended character connectivity. Two characters on different accounts who are established contacts are evidence that communication between accounts was intended.',
  },
  {
    id: 'P2',
    text: 'Account ownership determines administrative authority. It does not invalidate established character relationships or communication.',
  },
  {
    id: 'P3',
    text: 'Character World Phone and User World Phone are separate systems with separate eligibility requirements. A rule in one does not govern the other.',
  },
  {
    id: 'P4',
    text: 'The existence of an architectural restriction does not establish that the restriction was authorised.',
  },
  {
    id: 'P5',
    text: 'The failure of established functionality does not establish that the functionality was never supported.',
  },
  {
    id: 'P6',
    text: 'Current implementation behaviour must not automatically override established application requirements.',
  },
  {
    id: 'P7',
    text: 'A Development Engine completion report does not establish that functionality has actually been restored.',
  },
  {
    id: 'P8',
    text: 'Existing records, direct observations, failed operations, historical functionality and diagnostic findings are relevant investigative information.',
  },
];

/**
 * The architecture map: each system, the single authoritative source for its truth, the
 * functions that write it, the consumers that read it, and how it fails.
 */
export const ARCHITECTURE_MAP = [
  {
    system: 'Character identity and presence',
    authoritative_source: 'Character.resolved_current_location_id / resolved_current_location_name / resolved_presence_status',
    writers: ['enforceCharacterLocationPresence', 'autonomousCharacterMovement', 'updateCharacterLocation', 'processScheduledRelocations', 'achieveCharacterDestination'],
    consumers: ['buildCanonicalCharacterContext', 'Home cards', 'Travel', 'Scene presence strip', 'Locations'],
    dependencies: ['LocationReference', 'CharacterScheduleProfile'],
    failure_modes: ['Presence written by a consumer instead of the resolver', 'stale resolved fields after a move', 'stay lock never released'],
  },
  {
    system: 'Character World Phone (character to character)',
    authoritative_source: 'Message with channel=world_phone, sender_character_id, receiver_character_id, participant_character_ids, shared_conversation_key',
    writers: ['sendWorldPhoneMessage', 'processOverdueWorldPhoneMessages', 'syncBilateralCharacterConversation'],
    consumers: ['World Contacts', 'Chat/Text world phone view', 'progressSceneRelationships'],
    dependencies: ['Character.fictional_relationships', 'Character.family_members', 'Conversation'],
    failure_modes: ['recipient resolution limited to one owner_email', 'unanswered run never resumed', 'continuation cursor skipping unexamined conversations'],
  },
  {
    system: 'User World Phone (account holder to characters)',
    authoritative_source: 'Message with sender_type=user and channel=world_phone, plus UserSettings presence',
    writers: ['sendUserWorldPhoneMessage', 'characterWorldPhoneUserThread'],
    consumers: ['World Contacts user thread'],
    dependencies: ['UserSettings', 'Character contact graph'],
    failure_modes: ['eligibility rule leaking into Character World Phone', 'Servicio family exception ignored'],
  },
  {
    system: 'Relationships',
    authoritative_source: 'Character.fictional_relationships (per direction) plus RelationshipEvaluationLedger for what has already been judged',
    writers: ['progressSceneRelationships', 'updateRelationshipLevels', 'detectAndSyncRelationship'],
    consumers: ['buildCanonicalCharacterContext', 'profiles', 'Scene prompts', 'World Phone prompts'],
    dependencies: ['RelationshipEvaluationLedger', 'Message (originating interaction)'],
    failure_modes: ['duplicate progression from an unstable event identity', 'lost progression when a pending claim is treated as final', 'ownership used as an authorisation gate'],
  },
  {
    system: 'Scheduling and autonomous processing',
    authoritative_source: 'Character work/sleep/school fields plus ScheduledEvent, CharacterCommitment, TravelSession',
    writers: ['enforceCharacterWorkSchedule', 'enforceCharacterSchoolSchedule', 'processScheduledEvents', 'processScheduledCharacterAlarms', 'simulateActiveCharacterNeeds'],
    consumers: ['presence', 'narratives', 'needs'],
    dependencies: ['CharacterScheduleProfile', 'LocationReference operating hours'],
    failure_modes: ['workflow run parked and never resumed', 'time reasoned in UTC instead of Eastern', 'closing-time sweep only'],
  },
  {
    system: 'Employment and education',
    authoritative_source: 'Character.occupation_location_id / education_location_id and the location rosters (worker_character_ids, enrolled_students)',
    writers: ['assignCharacterToJob', 'enrollCharacterInSchool', 'updateSchoolEnrollment', 'syncLocationStaffToCharacters'],
    consumers: ['profiles', 'schedules', 'job applications'],
    dependencies: ['LocationReference', 'JobApplication'],
    failure_modes: ['character field and roster disagreeing', 'enrollment written on one account only'],
  },
  {
    system: 'Implementation history',
    authoritative_source: 'ImplementationRecord (prospective) and VickInvestigation (investigations actually run)',
    writers: ['recordImplementationRecord', 'vickInvestigationBridge'],
    consumers: ['servicioInvestigation'],
    dependencies: [],
    failure_modes: ['no record written at the time of the change, leaving history unavailable'],
  },
];

/** What each named backend function is responsible for. A maintained registry, not live introspection. */
export const FUNCTION_REGISTRY = [
  { name: 'sendWorldPhoneMessage', responsibility: 'Sends one character-to-character World Phone message and writes both sides of the exchange.' },
  { name: 'sendUserWorldPhoneMessage', responsibility: 'Sends one account-holder-to-character World Phone message.' },
  { name: 'processOverdueWorldPhoneMessages', responsibility: 'Resumes unanswered Character World Phone exchanges after the continuation period.' },
  { name: 'progressSceneRelationships', responsibility: 'Judges one real interaction, per direction, and advances the existing relationship meters once.' },
  { name: 'enforceCharacterLocationPresence', responsibility: 'Keeps resolved presence consistent with the authoritative location.' },
  { name: 'autonomousCharacterMovement', responsibility: 'Moves characters for their own schedule, needs and obligations.' },
  { name: 'buildCanonicalCharacterContext', responsibility: 'Assembles the single canonical prompt context used by Chat, Scene, World Contacts and Group Chat.' },
  { name: 'vickInvestigationBridge', responsibility: 'Runs evidence collection for a Servicio investigation and formats labelled findings.' },
  { name: 'vickRunDiagnostic', responsibility: 'The Servicio Diagnostic tool: executes a diagnostic request and returns findings.' },
  { name: 'servicioInvestigation', responsibility: 'The multi-source investigative engine: retrieves every available diagnostic source in isolation and reports findings.' },
  { name: 'runScopedInvestigation', responsibility: 'Inspects sensitive records for one character within an investigation scope.' },
  { name: 'readCharacterStateSnapshot', responsibility: 'Returns page-facing and database state for one character, for cross-reference.' },
  { name: 'userAccountDiagnostic', responsibility: 'Runs the account health checks used by Account Help & Repair.' },
  { name: 'servicioInvestigation', responsibility: 'Also retrieves the findings of Settings → Account Help & Repair (userAccountDiagnostic) as one isolated source.' },
  { name: 'recordImplementationRecord', responsibility: 'Writes one prospective implementation record at the moment a change, repair, completion report, regression, restriction, conflicting rule or verification is observed.' },
];

/**
 * WHAT THE REGISTRY IS, AND WHAT IT IS NOT.
 *
 * The registry and the map are MAINTAINED DESCRIPTIONS. They are not live inspection of a
 * function's current code, and an entry here is never evidence that the function still behaves
 * as described. Reading a function's source, its deployment history and its configuration is
 * not available to the application, so an investigation compares a description with what the
 * records and operations actually show, and says which of the two it used.
 */
export const ARCHITECTURE_STATUS = {
  registry_kind: 'maintained_description',
  live_introspection_available: false,
  unavailable_sources: [
    'Function source code as currently deployed',
    'Source control history and diffs',
    'Deployment and release history',
    'Environment configuration values',
  ],
  available_sources: [
    'ImplementationRecord entries, written at the time of a change',
    'VickInvestigation entries, written when an investigation actually ran',
    'The records and operations each system writes, read directly',
  ],
  maintenance_rule:
    'An implementation record carries the systems and function names it affected, so a change is linked to the architecture it touched. A recorded change never overwrites an established requirement: the requirement is compared against the record, and a current restriction is reported as a current restriction until it is shown to be authorised.',
};

/**
 * How implementation history is actually recorded.
 *
 * There is no observer inside the application that can see the Development Engine edit a file,
 * and claiming otherwise would be false. What exists is a recording pathway that is called at
 * the moment a change, repair or verification happens, by the party performing it, and by the
 * repair pathway that executes an account repair. Records written that way are durable and are
 * read back by the implementation_records source.
 */
export const IMPLEMENTATION_RECORDING = {
  pathway: 'recordImplementationRecord (administrator), called at the time of the change; also called by the account repair pathway (userAccountDiagnostic) each time it executes a repair action.',
  retrievable_through: 'servicioInvestigation source implementation_records, and vickRunDiagnostic diagnosticType=servicio_investigation',
  limitation:
    'Code edits made by the Development Engine cannot be observed by the application itself. Recording therefore depends on the recorder being called at edit time; a change made without calling it leaves no record, and an empty history means nothing was recorded, never that nothing happened.',
  not_claimed: 'Automatic observation of code changes does not exist and is not claimed.',
};

/** Established requirements a current behaviour is compared against. */
export const ESTABLISHED_REQUIREMENTS = [
  {
    id: 'R1',
    functionality: 'Cross-account Character World Phone',
    requirement: 'Characters with established contacts on another account can send and receive Character World Phone messages. An established contact is the eligibility, not the owner_email of the recipient.',
    keywords: ['world phone', 'cross-account', 'cross account', 'recipient', 'message', 'contact'],
  },
  {
    id: 'R2',
    functionality: 'Autonomous relationship progression',
    requirement: 'Every real interaction between two characters is judged independently per direction and advances the existing meters once. Ownership, observation and contact graphs do not authorise or block it.',
    keywords: ['relationship', 'progression', 'romantic', 'social pull', 'duplicate', 'ledger'],
  },
  {
    id: 'R3',
    functionality: 'World Phone continuation',
    requirement: 'An unanswered Character World Phone exchange becomes eligible for a reply after the two-day continuation period, measured from the start of the unanswered run. A newer unread message must not restart the wait.',
    keywords: ['overdue', 'continuation', 'allowance', 'unanswered', '48', 'two day'],
  },
  {
    id: 'R4',
    functionality: 'Persistent retrieval',
    requirement: 'Every eligible conversation is reached across runs. A conversation that was retrieved but not examined is never passed over, and no fixed retrieval window may permanently exclude one.',
    keywords: ['cursor', 'retrieval', 'scan', 'conversation', 'examined', 'window'],
  },
  {
    id: 'R5',
    functionality: 'Character visibility',
    requirement: 'A character that existed, was visible and belongs to the account stays visible and usable. A missing newer field is never a reason to hide or discard a record.',
    keywords: ['visibility', 'legacy', 'hidden', 'character list', 'missing field'],
  },
  {
    id: 'R6',
    functionality: 'Servicio investigative access',
    requirement: 'A Servicio Hybrid investigates application integrity, retrieves findings through the diagnostic infrastructure, and reports a continuing failure after a completion report. Reporting is never grounds for reducing access.',
    keywords: ['servicio', 'hybrid', 'investigation', 'diagnostic', 'completion report'],
  },
  {
    id: 'R7',
    functionality: 'Time authority',
    requirement: 'Application time is the account\'s own selected time zone, set through Settings and Profile. A World follows its administrator-established world time, and the places inside it follow that World. A real place follows its own time zone, resolved from its actual position. Eastern Time is the established fallback for a location with no applicable assigned zone. UTC is retained for infrastructure timestamps, storage and chronological arithmetic, and is never the authority for a schedule, a presence window or an explanation.',
    keywords: ['time', 'utc', 'eastern', 'timezone', 'time zone', 'schedule', 'timeline', 'operating hours'],
  },
];

/**
 * The historical autonomous conversation allowance.
 *
 * Established by reading the implementation itself, not by inference: the origin commit of
 * processOverdueWorldPhoneMessages (959d000f) defines only OVERDUE_HOURS = 48 and
 * MAX_RESPONSES_PER_RUN = 5. No per-conversation allowance constant exists in that version or
 * in any later version. autonomousCharacterSocialBeats carries a 4-hour pair cooldown and a
 * 2-beats-per-run cap; neither is a conversation allowance.
 */
export const HISTORICAL_ALLOWANCE_STATUS = {
  established: false,
  examined: 'Origin and subsequent versions of processOverdueWorldPhoneMessages; autonomousCharacterSocialBeats caps',
  finding: 'No separate autonomous conversation allowance exists in the available implementation history. The 4-hour pair cooldown is a scheduling cooldown, MAX_BEATS_PER_USER is a per-run processing cap, MAX_RESPONSES_PER_RUN and MAX_CONVOS_TO_SCAN are per-run limits, and 48 hours is the continuation period. None of them is the allowance, and none is substituted for it.',
  applied: 'The two-day continuation period is measured from the start of the current unanswered run, so a newer unread message cannot restart the wait and an already elapsed wait is eligible immediately.',
  limitation: 'The historical allowance could not be established. This is reported, not papered over, and functional continuation is preserved.',
};

/** How the Development Engine must be described inside an investigation. */
export const DEVELOPMENT_ENGINE_NOTE = `The Development Engine (Base44) develops, modifies and maintains this application. It is an implementation tool, not an authority on what the application is supposed to do. It can misinterpret an instruction, introduce an unauthorised restriction, regress working functionality, create two sources for the same truth, perform a partial repair and report it as complete, and report success while the user-visible failure continues. A completion report is a claim to be verified against an observation, never a verified outcome.`;

/** Systems named by free text, used to select the relevant registry and requirements. */
/**
 * Which system each investigative source actually evidences.
 *
 * This is what lets a report separate evidence about the investigated functionality from
 * evidence about a dependency, and from an unrelated discovery — without suppressing any of it.
 * A source that evidences several systems names all of them.
 */
export const SOURCE_SYSTEM_MAP = {
  account_characters: ['Character identity and presence'],
  cross_account_contacts: ['Character World Phone (character to character)', 'Relationships'],
  world_phone_connectivity: ['Character World Phone (character to character)'],
  relationship_records: ['Relationships'],
  presence_and_location: ['Character identity and presence'],
  employment_and_education: ['Employment and education'],
  scheduling_and_automation: ['Scheduling and autonomous processing'],
  failed_operations: ['Implementation history', 'Scheduling and autonomous processing'],
  previous_investigations: ['Implementation history'],
  implementation_records: ['Implementation history'],
  evaluation_ledger: ['Relationships'],
  world_state: ['Scheduling and autonomous processing'],
  account_help_and_repair: ['Implementation history'],
};

export function selectRelevantKnowledge(subject) {
  const text = String(subject || '').toLowerCase();
  const requirements = ESTABLISHED_REQUIREMENTS.filter((r) => r.keywords.some((k) => text.includes(k)));
  const systems = ARCHITECTURE_MAP.filter((s) => {
    const haystack = `${s.system} ${s.failure_modes.join(' ')}`.toLowerCase();
    return text.split(/\s+/).filter((w) => w.length > 3).some((w) => haystack.includes(w));
  });
  return {
    requirements: requirements.length ? requirements : ESTABLISHED_REQUIREMENTS.slice(0, 3),
    systems: systems.length ? systems : ARCHITECTURE_MAP.slice(0, 2),
  };
}