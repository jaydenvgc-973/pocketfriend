/**
 * THE ACCOUNT HOLDER AS A PARENT
 *
 * The user is a person in this world, not a Character record. Where a parent is needed
 * (the pregnancy record, the family lists), they are represented by their own profile:
 * their established World Name, their profile image, and their actual User id.
 *
 * Eligibility is read from the profile itself — the account holder must be established as
 * an adult male. An unset gender or an unrecorded birthday is not proof of either, so it
 * never makes the user selectable as a father.
 */

/**
 * The account holder as the world already knows them: their established World Name and
 * their profile image, identified by their actual User id.
 */
export function userWorldIdentity(user, settings) {
  if (!user?.id) return null;
  const name = (settings?.fictional_world_name || user?.full_name || '').trim() || 'You';
  const avatarUrl = user?.generated_avatar_urls?.[0] || user?.avatar_url || null;
  return { id: user.id, name, avatar_url: avatarUrl, isUser: true };
}

export function userPregnancyParent(user, settings) {
  if (!user?.id) return null;

  const gender = settings?.user_gender || user?.gender || null;
  if (gender !== 'male') return null;

  const birthday = settings?.user_birthday || null;
  if (!birthday) return null;
  const born = new Date(birthday);
  if (isNaN(born.getTime())) return null;

  const today = new Date();
  let age = today.getFullYear() - born.getFullYear();
  const monthDiff = today.getMonth() - born.getMonth();
  if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < born.getDate())) age--;
  if (age < 18) return null;

  return {
    ...userWorldIdentity(user, settings),
    gender: 'male',
    age,
  };
}