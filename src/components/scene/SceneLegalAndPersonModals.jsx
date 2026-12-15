import React from "react";
import MarriageConfirmationModal from "@/components/government/MarriageConfirmationModal";
import JudicialOutcomeModal from "@/components/government/JudicialOutcomeModal";
import SceneTransitionModals from "@/components/scene/SceneTransitionModals";
import PregnancyNotificationModal from "@/components/scene/PregnancyNotificationModal";
import RecordPregnancyModal from "@/components/scene/RecordPregnancyModal";
import InviteOutModal from "@/components/home/InviteOutModal";
import LifeNeedsPopover from "@/components/chat/LifeNeedsPopover";
import SportSpacePickerModal from "@/components/scene/SportSpacePickerModal";
import { base44 } from "@/api/base44Client";

/**
 * SceneLegalAndPersonModals — the scene's marriage, court, custody, pregnancy, invitation,
 * life-needs and sport-space modals, extracted from Scene unchanged.
 *
 * This file only renders them. Every decision still belongs to Scene: the props object
 * carries the same state and handlers Scene always passed them, one for one.
 */
export default function SceneLegalAndPersonModals({ v }) {
  const {
    marriageModal, setMarriageModal, characters, currentUser, location,
    addGovernmentNarrative, recordMarriageMemories, queryClient, releaseGovernmentAttendance,
    judicialModal, setJudicialModal, locationsData, handleJudicialResolved, handleJudicialNarrative, courtCase,
    arrestTransition, followArrest, watchCustody, setArrestTransition, arrestVisitors, setArrestVisitors,
    goToCustody, arrestPicker, arrestTargets, handleArrest, setArrestPicker,
    showNextScene, setShowNextScene, nextSceneParticipants, observeMode, handleNextSceneConfirm,
    pregnancyNotice, setPregnancyNotice, setRecordPregnancyFor, recordPregnancyFor,
    pendingInvitations, handleAcceptInvite, setPendingInvitations, settings,
    needsCharacter, closeCharacterNeeds, sportSpacePicker, setSportSpacePicker, handleAction,
    selectedPeopleHere, setActiveZone, handleUnitChange,
  } = v;

  return (
    <>
      <MarriageConfirmationModal
        open={!!marriageModal}
        characters={characters}
        currentUser={currentUser}
        initialSpouseIds={marriageModal?.spouseIds || []}
        initialWitnessIds={marriageModal?.witnessIds || []}
        locationName={marriageModal?.locationName || location?.name}
        ceremonyType="civil"
        onClose={() => setMarriageModal(null)}
        onConfirmed={(data) => {
          const names = (data?.spouses || []).map((s) => s.name).filter(Boolean);
          if (names.length === 2) {
            addGovernmentNarrative(`A marriage ceremony is held at ${location?.name}. ${names[0]} and ${names[1]} are married.`);
            addGovernmentNarrative(`${names[0]} and ${names[1]} are now married.`);
          }
          // The couple, their witnesses and everyone who attended keep their own memory
          // of the marriage that was just recorded.
          recordMarriageMemories?.(data).catch(() => {});
          queryClient.invalidateQueries({ queryKey: ["characters", currentUser?.email] });
          // The ceremony is over — the event attendance ends with it.
          releaseGovernmentAttendance?.();
          setMarriageModal(null);
        }}
      />
      <JudicialOutcomeModal
        open={!!judicialModal}
        mode={judicialModal?.mode || "sentencing"}
        characters={characters}
        facilities={(locationsData || []).filter((l) => l.category === "jail_prison" || l.is_confinement_facility === true)}
        ownerEmail={currentUser?.email}
        initialDefendantId={judicialModal?.defendantId || ""}
        initialOffense={judicialModal?.offense || ""}
        courtName={location?.name}
        caseType={courtCase?.case_type || "criminal"}
        onClose={() => setJudicialModal(null)}
        onResolved={handleJudicialResolved}
        onNarrativeOnly={handleJudicialNarrative}
      />
      <SceneTransitionModals
        arrestTransition={arrestTransition}
        onFollowArrest={followArrest}
        onWatchCustody={watchCustody}
        onStayArrest={() => { setArrestTransition(null); setArrestVisitors(null); }}
        arrestVisitors={arrestVisitors}
        onVisitorsConfirm={(people) => goToCustody((people || []).map((p) => p.id))}
        onVisitorsSelect={(person) => goToCustody([person.id])}
        onCloseVisitors={() => setArrestVisitors(null)}
        arrestPicker={arrestPicker}
        arrestTargets={arrestTargets}
        onArrestSelect={handleArrest}
        onCloseArrestPicker={() => setArrestPicker(null)}
        showNextScene={showNextScene}
        onCloseNextScene={() => setShowNextScene(false)}
        locationsData={locationsData}
        nextSceneParticipants={nextSceneParticipants}
        userPresent={!observeMode}
        onNextSceneConfirm={handleNextSceneConfirm}
      />
      <PregnancyNotificationModal open={!!pregnancyNotice} motherId={pregnancyNotice?.motherId} fatherId={pregnancyNotice?.fatherId} onConfirm={() => { setRecordPregnancyFor({ id: pregnancyNotice?.motherId }); setPregnancyNotice(null); }} onLater={() => setPregnancyNotice(null)} />
      <RecordPregnancyModal open={!!recordPregnancyFor} characterId={recordPregnancyFor?.id} onClose={() => setRecordPregnancyFor(null)} onSaved={() => queryClient.invalidateQueries({ queryKey: ["characters", currentUser?.email] })} />
      {pendingInvitations && <InviteOutModal invitations={pendingInvitations} onAccept={handleAcceptInvite} onDecline={(selectedInv) => { base44.functions.invoke('recordCharacterInviteDeclined', { characterId: selectedInv.characterId, locationId: selectedInv.locationId }).catch(() => {}); const remaining = pendingInvitations.filter((i) => i.characterId !== selectedInv.characterId); setPendingInvitations(remaining.length > 0 ? remaining : null); }} onClose={() => { if (settings.id) base44.entities.UserSettings.update(settings.id, { pending_character_invites: [] }).catch(() => {}); setPendingInvitations(null); }} />}
      <LifeNeedsPopover isOpen={!!needsCharacter} character={needsCharacter} onClose={closeCharacterNeeds} showAvatar vacationLocation={locationsData.find((l) => l.id === needsCharacter?.vacation_home_location_id) || null} />
      <SportSpacePickerModal open={!!sportSpacePicker} action={sportSpacePicker?.action} spaces={sportSpacePicker?.spaces || []} onClose={() => setSportSpacePicker(null)} onReady={(a) => { setSportSpacePicker(null); handleAction(a); }} base44={base44} location={location} participants={selectedPeopleHere} setActiveZone={setActiveZone} changeSpace={handleUnitChange} />
    </>
  );
}