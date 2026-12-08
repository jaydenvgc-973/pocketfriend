/**
 * THE ACCOUNT HOLDER AS A PARENT
 *
 * The user is a person in this world, not a Character record. Where a parent is needed
 * (the pregnancy record, the family lists), they are represented by their own profile:
 * their established World Name, their profile image, and their actual User id.
 *
 * The account holder is listed under their World Name. Only a profile that positively
 * says otherwise keeps them off the list: a recorded gender other than male, or a
 * recorded birthday that makes them underage. An unset field never hides them.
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

  // A profile that establishes a gender other than male is never offered as a father.
  const gender = settings?.user_gender || user?.gender || null;
  if (gender && gender !== 'male') return null;

  // A recorded birthday that makes the account holder underage excludes them.
  const birthday = settings?.user_birthday || null;
  let age = null;
  if (birthday) {
    const born = new Date(birthday);
    if (!isNaN(born.getTime())) {
      const today = new Date();
      age = today.getFullYear() - born.getFullYear();
      const monthDiff = today.getMonth() - born.getMonth();
      if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < born.getDate())) age--;
      if (age < 18) return null;
    }
  }

  return {
    ...userWorldIdentity(user, settings),
    gender: 'male',
    age,
  };
}