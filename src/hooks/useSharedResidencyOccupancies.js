import { useQuery } from "@tanstack/react-query";
import { base44 } from "@/api/base44Client";
import { isSharedResidencyLocation } from "@/lib/sharedResidency";

/**
 * Occupancy for every designated shared residence this account can see, keyed by the
 * property's own record id. Each card reads only its own property's residents — a
 * designated shared residence is never shown with another property's occupants.
 *
 * Resolved on the server because Character reads are owner-scoped and would otherwise
 * drop residents who belong to other accounts.
 */
export default function useSharedResidencyOccupancies(locations = []) {
  const ids = (locations || []).filter(isSharedResidencyLocation).map((l) => l.id).sort();

  const { data = {} } = useQuery({
    queryKey: ["sharedResidencyOccupancies", ids.join(",")],
    queryFn: async () => {
      const res = await base44.functions.invoke("fetchSharedResidencyOccupancy", { location_ids: ids });
      return res?.data?.residencies || {};
    },
    enabled: ids.length > 0,
  });

  return data;
}