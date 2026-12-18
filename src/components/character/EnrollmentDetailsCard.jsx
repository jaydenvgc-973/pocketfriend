import React from 'react';
import { format } from 'date-fns';
import { GraduationCap, Home, CalendarDays, Wallet, Clock } from 'lucide-react';

/**
 * EnrollmentDetailsCard
 *
 * The SAME authoritative enrollment information the institution's Students section and the
 * enrollment editor read — shown on the Character Profile. The institution's roster row is
 * the shared record; the character's own enrollment record supplies what only they carry.
 * Only information that actually exists is shown: nothing is inferred and nothing is filled
 * in to make the two sides appear consistent.
 *
 * Enrollment date, academic start date and graduation date are three distinct facts and are
 * never substituted for one another.
 */

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const safeDate = (value) => {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
};

const fmt = (value, pattern = 'MMM d, yyyy') => {
  const date = safeDate(value);
  return date ? format(date, pattern) : null;
};

const timeLabel = (value) => {
  if (!value) return null;
  const [h, m] = String(value).split(':').map(Number);
  if (!Number.isFinite(h)) return null;
  const suffix = h >= 12 ? 'PM' : 'AM';
  const hour = h % 12 === 0 ? 12 : h % 12;
  return `${hour}${Number.isFinite(m) && m ? `:${String(m).padStart(2, '0')}` : ''} ${suffix}`;
};

const ATTENDANCE = {
  in_person: 'In person',
  remote_scheduled: 'Remote, scheduled',
  on_demand: 'On demand',
  full_school: 'Full school enrollment',
  course: 'Course',
  certification: 'Certification',
};

const Row = ({ icon: Icon, label, value }) => {
  if (!value) return null;
  return (
    <div className="flex items-start gap-2">
      <Icon className="w-3 h-3 text-muted-foreground mt-0.5 flex-shrink-0" />
      <div className="min-w-0">
        <p className="text-[10px] text-muted-foreground uppercase tracking-wider leading-tight">{label}</p>
        <p className="text-xs text-foreground leading-tight">{value}</p>
      </div>
    </div>
  );
};

export default function EnrollmentDetailsCard({ school, rosterRow, enrollment }) {
  const row = rosterRow || {};
  const own = enrollment || {};

  const institution = row.location_name || own.location_name || own.institution || school?.name || null;
  const program = row.course_name || own.course_name || own.program_name || null;

  // Three distinct dates, never one standing in for another.
  const enrolledOn = fmt(row.enroll_date || own.enroll_date);
  const startsOn = fmt(row.start_date || own.start_date);
  const expectedGraduation = fmt(row.end_date || own.end_date || own.expected_completion_date || own.completion_date);
  const graduatedOn = ['graduated', 'completed'].includes(String(row.status || own.status || '').toLowerCase())
    ? fmt(own.completion_date || row.end_date)
    : null;

  const attendance = ATTENDANCE[own.mode] || ATTENDANCE[row.enrollment_type] || ATTENDANCE[own.enrollment_type] || null;

  const schedule = Array.isArray(row.academic_schedule) && row.academic_schedule.length
    ? row.academic_schedule
    : (Array.isArray(own.academic_schedule) ? own.academic_schedule : []);
  const scheduleText = schedule.length
    ? schedule
      .slice()
      .sort((a, b) => (a.day_of_week ?? 0) - (b.day_of_week ?? 0))
      .map((slot) => {
        const day = DAY_NAMES[slot.day_of_week] || null;
        if (!day) return null;
        const start = timeLabel(slot.start_time);
        const end = timeLabel(slot.end_time);
        return start && end ? `${day} ${start}–${end}` : day;
      })
      .filter(Boolean)
      .join(', ')
    : null;

  const livesOnCampus = row.lives_on_campus ?? own.lives_on_campus;
  const unitId = row.residential_unit_id || own.residential_unit_id || null;
  const unit = unitId && Array.isArray(school?.residential_units)
    ? school.residential_units.find((u) => u.unit_id === unitId) || null
    : null;
  const residenceText = livesOnCampus === true
    ? [unit?.residence_type || 'On-campus residence', unit?.unit_name || (unitId ? unitId : null)]
      .filter(Boolean)
      .join(' · ')
    : livesOnCampus === false ? 'Non-residential' : null;

  const tuition = row.tuition_amount ?? own.tuition_amount ?? own.cost ?? null;
  const scholarship = row.scholarship_enabled ?? own.scholarship_enabled;
  const tuitionText = tuition == null
    ? null
    : scholarship === true
      ? `$${tuition} · Scholarship`
      : `$${tuition}`;

  const status = row.status || own.status || null;

  const hasAnything = institution || program || enrolledOn || startsOn || expectedGraduation
    || graduatedOn || attendance || scheduleText || residenceText || tuitionText || status;
  if (!hasAnything) return null;

  return (
    <div className="rounded-lg border border-border bg-card/60 p-2.5 space-y-1.5">
      <div className="flex items-center gap-1.5">
        <GraduationCap className="w-3.5 h-3.5 text-primary" />
        <p className="text-[10px] font-semibold text-foreground uppercase tracking-wider">Enrollment</p>
        {status && (
          <span className="text-[9px] px-1.5 py-0.5 rounded-full bg-secondary text-muted-foreground border border-border capitalize">
            {String(status).replace(/_/g, ' ')}
          </span>
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
        <Row icon={GraduationCap} label="Institution" value={institution} />
        <Row icon={GraduationCap} label="Program" value={program} />
        <Row icon={CalendarDays} label="Enrolled" value={enrolledOn} />
        <Row icon={CalendarDays} label="Academic start" value={startsOn} />
        <Row icon={CalendarDays} label="Expected graduation" value={expectedGraduation} />
        <Row icon={CalendarDays} label="Graduated" value={graduatedOn} />
        <Row icon={Clock} label="Attendance" value={attendance} />
        <Row icon={Clock} label="Class days" value={scheduleText} />
        <Row icon={Home} label="Residency" value={residenceText} />
        <Row icon={Wallet} label="Tuition" value={tuitionText} />
      </div>
    </div>
  );
}