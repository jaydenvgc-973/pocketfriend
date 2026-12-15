import React from "react";
import JobApplicationModal from "@/components/scene/JobApplicationModal";
import JobApplicationsReviewModal from "@/components/scene/JobApplicationsReviewModal";
import SchoolEnrollmentModal from "@/components/scene/SchoolEnrollmentModal";

/**
 * SceneEmploymentModals — the Scenes side of the employment and education pipelines.
 *
 * Applying hands the character, business, position and requested schedule to the existing
 * employment pathway as a PENDING application. The owner's review pop-up reads the same
 * records the Location page reads. Enrollment runs through the established education
 * pathway, which assigns student housing for a residential student and leaves a
 * non-residential student's home untouched.
 *
 * This file only renders the pop-ups; Scene owns the state and the transcript.
 */
export default function SceneEmploymentModals({ v }) {
  const {
    employmentTarget, schoolTarget,
    showJobApplication, setShowJobApplication,
    showJobApplications, setShowJobApplications,
    showEnrollment, setShowEnrollment,
    applicantCharacters, applicantDefaultId, setMessages, queryClient,
  } = v;

  const narrate = (id, content) => setMessages((prev) => [...prev, {
    id: `${id}_${Date.now()}`,
    sender: "narrative",
    content,
    timestamp: new Date().toISOString(),
  }]);

  return (
    <>
      {showJobApplication && employmentTarget && (
        <JobApplicationModal
          open
          target={employmentTarget}
          candidates={applicantCharacters}
          defaultCharacterId={applicantDefaultId}
          onClose={() => setShowJobApplication(false)}
          onSubmitted={(data) => {
            const who = data?.application?.applicant_name || "They";
            narrate("job_application", data?.duplicate
              ? `${who} already have an application waiting at ${employmentTarget.businessName}.`
              : `${who} applied to work at ${employmentTarget.businessName}. Waiting for a call back.`);
          }}
        />
      )}
      {showJobApplications && employmentTarget && (
        <JobApplicationsReviewModal
          open
          locationId={employmentTarget.locationId}
          workplaceId={employmentTarget.workplaceId || undefined}
          businessName={employmentTarget.businessName}
          onClose={() => setShowJobApplications(false)}
          onChanged={(data) => {
            if (!data?.message) return;
            narrate("job_decision", data.message);
            queryClient.invalidateQueries({ queryKey: ["characters"] });
          }}
        />
      )}
      {showEnrollment && schoolTarget && (
        <SchoolEnrollmentModal
          open
          target={schoolTarget}
          candidates={applicantCharacters}
          defaultCharacterId={applicantDefaultId}
          onClose={() => setShowEnrollment(false)}
          onEnrolled={(data) => {
            narrate("enrollment", data?.message || `Enrolled at ${schoolTarget.name}.`);
            queryClient.invalidateQueries({ queryKey: ["characters"] });
          }}
        />
      )}
    </>
  );
}