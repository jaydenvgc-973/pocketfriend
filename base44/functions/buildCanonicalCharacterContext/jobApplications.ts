/**
 * jobApplications — the character's own employment applications, as the character knows them.
 *
 * Applying is a real thing this person did. Waiting for a call back, getting the job and
 * not getting it are different lived facts, and the character speaks from whichever one is
 * true right now. Dates are stated in Eastern Time, never as raw timestamps.
 */

const ET = 'America/New_York';

function etDate(iso: any): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-US', { timeZone: ET, month: 'long', day: 'numeric' });
}

export function buildJobApplicationBlock(applications: any[]): string {
  if (!Array.isArray(applications) || applications.length === 0) return '';

  const lines: string[] = [];
  for (const app of applications) {
    const business = app.workplace_name?.trim() || app.location_name || 'a business';
    const role = app.position_title ? ` for ${app.position_title}` : '';
    const applied = etDate(app.submitted_at);

    if (app.status === 'pending') {
      lines.push(`• You applied to ${business}${role}${applied ? ` on ${applied}` : ''}. You are still waiting to hear back. You have NOT been hired and you do not work there — you have no shifts there and you do not report to work there.`);
    } else if (app.status === 'accepted') {
      const hiredAs = app.approved_job_title ? ` as ${app.approved_job_title}` : '';
      lines.push(`• You applied to ${business}${role} and you GOT THE JOB${hiredAs}. You work there now — that is your employer, and your work days and hours come from that job.`);
    } else if (app.decision_reason === 'expired_after_one_week') {
      lines.push(`• You applied to ${business}${role}${applied ? ` on ${applied}` : ''} and never heard back. You did NOT get that job — the chance has passed. You are no longer waiting on it.`);
    } else {
      lines.push(`• You applied to ${business}${role} and you did NOT get the job. You are not waiting on it any more.`);
    }
  }

  return [
    '',
    '════════════════════════════════════',
    'YOUR JOB APPLICATIONS — WHAT YOU ACTUALLY KNOW',
    'These are applications you personally submitted. They are your own lived experience, not general awareness.',
    ...lines,
    'RULES:',
    '- Speak about each application only from its state above. An application you are waiting on may be talked about hopefully, but it is not a job and gives you no shifts.',
    '- If an application was accepted, you have the job — never describe yourself as still waiting to hear back about it.',
    '- If an application was rejected or went unanswered, you did not get that job — never describe yourself as still waiting on it, and never claim you were hired there.',
    '- Never invent an application, an employer, a position or an answer that is not listed above.',
    '════════════════════════════════════',
  ].join('\n');
}