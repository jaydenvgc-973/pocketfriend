/**
 * sceneSelfie.js — the description a Take a Selfie moment starts with.
 *
 * It states only what the scene already establishes: who is taking the photo, where they
 * are, and the space they are in. The user can edit it in the Scene Photo modal before
 * generating, and nothing is generated here.
 */
export function buildSelfieDescription(people = [], location = null, zoneName = null) {
  const names = (people || []).map((p) => p?.name).filter(Boolean);
  const who = names.length === 0
    ? "A selfie"
    : names.length === 1
      ? `${names[0]} taking a selfie`
      : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]} taking a selfie together`;
  const where = location?.name ? ` at ${location.name}` : "";
  const space = zoneName ? `, in ${zoneName}` : "";
  return `${who}${where}${space}, phone held up at arm's length, natural expressions, the moment as it is happening now.`;
}