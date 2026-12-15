/**
 * sceneEnrollment — what makes a place an educational institution the Scenes strip can
 * enroll a character at, and which student arrangements its own type allows.
 *
 * The rules mirror the established enrollment pathway (enrollCharacterInSchool):
 *   daycare / elementary / high school / private / language / music / online → non-residential only
 *   boarding school → always residential
 *   college / university / trade school / other → the user chooses
 */
import { getWorkplaceById } from '@/lib/locationWorkspaces';

export const NON_RESIDENTIAL_SCHOOL_TYPES = [
  'daycare_preschool', 'elementary_school', 'high_school', 'private_school',
  'language_school', 'music_school', 'online_school',
];

export const ALWAYS_RESIDENTIAL_SCHOOL_TYPES = ['boarding_school'];

const SCHOOL_CATEGORIES = new Set(['education', 'school']);

export function isEducationalPlace(location, spaceId = null) {
  if (!location) return false;
  if (location.is_confinement_facility) return false;
  const workplace = getWorkplaceById(location, spaceId);
  if (workplace) {
    const category = String(workplace.business_category || '').toLowerCase();
    if (SCHOOL_CATEGORIES.has(category)) return true;
  }
  if (SCHOOL_CATEGORIES.has(String(location.category || '').toLowerCase())) return true;
  return !!location.school_type;
}

/** The institution this visit is at, or null. */
export function resolveSchoolTarget(location, spaceId = null, user = null) {
  if (!isEducationalPlace(location, spaceId)) return null;
  const workplace = getWorkplaceById(location, spaceId);
  const isOwner = !!user?.email && (location.owner_email === user.email || location.created_by === user.email);
  const schoolType = String(location.school_type || '');
  const nonResidentialOnly = NON_RESIDENTIAL_SCHOOL_TYPES.includes(schoolType);
  const forcedResidential = ALWAYS_RESIDENTIAL_SCHOOL_TYPES.includes(schoolType);

  return {
    locationId: location.id,
    name: workplace?.name?.trim() || location.name,
    schoolType,
    ownerEmail: location.owner_email || location.created_by || '',
    tuitionCost: location.tuition_cost || 0,
    tuitionFrequency: location.tuition_frequency || 'annual',
    // Residential student status is offered only where the institution's own type allows it.
    offersResidential: !nonResidentialOnly,
    forcedResidential,
    isOwner,
    // A shared institution enrolls characters from any account; another account's private
    // institution is never one of this character's eligible schools.
    canEnroll: isOwner || location.scope === 'shared' || location.is_generic_shared === true,
    enrolledCharacterIds: (location.enrolled_students || [])
      .filter((s) => s?.status === 'active')
      .map((s) => s.character_id),
  };
}