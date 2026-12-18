import { useEffect, useState } from "react";
import { subscribeAvatars } from "@/lib/avatarRegistry";

/**
 * AvatarHydrationProvider
 *
 * Re-renders the app once when a list's missing avatars arrive, so a row that first
 * painted as an initial immediately shows the person's real avatar. Display only.
 */
export default function AvatarHydrationProvider({ children }) {
  const [, bump] = useState(0);

  useEffect(() => subscribeAvatars(() => bump((n) => n + 1)), []);

  return children;
}