import { createPortal } from "react-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { base44 } from "@/api/base44Client";
import StoryEventCreator from "@/components/moments/StoryEventCreator";
import { useToast } from "@/components/ui/use-toast";
import { resolveAdminCrossAccountStoryCharacters } from "@/lib/adminCrossAccountStoryCharacters";
import { resolveInterviewParticipantIds } from "@/lib/interviewStoryEvent";

/**
 * SceneInterviewStoryEvent
 *
 * Participate in Interview, opened from the Scenes activity strip. It shows the app's own
 * StoryEventCreator over the current scene — the same interface Moments uses, calling the
 * same createStoryEvent function, so generation, avatars and reference images, narrative
 * distribution, memories, emotional outcomes and relationship changes are unchanged.
 *
 * The scene is never left: this is an overlay on the Scenes page.
 * The people active in the scene are preselected: an administrator account may take part
 * with characters of either designated administrator account, a regular account with its own
 * characters only. Nobody's ownership is touched.
 */
export default function SceneInterviewStoryEvent({ open, onClose, people = [], location = null }) {
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const { data: currentUser = null } = useQuery({
    queryKey: ["user"],
    queryFn: () => base44.auth.me().catch(() => null),
    enabled: open,
    staleTime: 5 * 60 * 1000,
    refetchOnMount: false,
  });

  const { data: userSettings = null } = useQuery({
    queryKey: ["userSettings", currentUser?.email],
    queryFn: () => currentUser?.email
      ? base44.entities.UserSettings.filter({ owner_email: currentUser.email }, null, 1).then((r) => r[0] || null)
      : null,
    enabled: open && !!currentUser?.email,
    staleTime: 5 * 60 * 1000,
    refetchOnMount: false,
  });

  const { data: characters = [], isSuccess: charactersReady } = useQuery({
    queryKey: ["characters", currentUser?.email],
    queryFn: () => currentUser?.email
      ? base44.entities.Character.filter({ status: "active", owner_email: currentUser.email })
      : [],
    enabled: open && !!currentUser?.email,
    staleTime: 5 * 60 * 1000,
    refetchOnMount: false,
  });

  const { data: crossAccountCharacters = [] } = useQuery({
    queryKey: ["storyEventCrossAccountCharacters", currentUser?.email],
    queryFn: () => resolveAdminCrossAccountStoryCharacters(currentUser),
    enabled: open && !!currentUser?.email,
    staleTime: 5 * 60 * 1000,
    refetchOnMount: false,
  });

  const { data: appLocations = [], isSuccess: locationsReady } = useQuery({
    queryKey: ["appLocations", currentUser?.email],
    queryFn: async () => {
      const res = await base44.functions.invoke("fetchAllLocationsForUser", {});
      return res?.data?.locations || [];
    },
    enabled: open && !!currentUser?.email,
    staleTime: 10 * 60 * 1000,
    refetchOnMount: false,
  });

  if (!open) return null;

  const ownCharacters = Array.isArray(characters) ? characters : (characters?.items || []);
  const crossCharacters = Array.isArray(crossAccountCharacters) ? crossAccountCharacters : [];

  // Read once, when the selector first mounts: everyone in this scene the selector can offer.
  const initialParticipantIds = resolveInterviewParticipantIds({
    people,
    characters: ownCharacters,
    crossAccountCharacters: crossCharacters,
    currentUser,
  });

  return createPortal(
    <div
      className="fixed inset-0 z-[65] bg-black/70 backdrop-blur-sm flex items-end sm:items-center justify-center p-4"
      onClick={(e) => { if (e.target === e.currentTarget) onClose?.(); }}
    >
      <div className="bg-card border border-border rounded-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto p-5">
        {charactersReady && locationsReady ? (
          <StoryEventCreator
            date={new Date()}
            characters={ownCharacters}
            crossAccountCharacters={crossCharacters}
            currentUser={currentUser}
            userSettings={userSettings}
            appLocations={appLocations}
            initialVenueId={appLocations.some((l) => l?.id === location?.id) ? location.id : ""}
            initialParticipantIds={initialParticipantIds}
            onCreated={() => {
              queryClient.invalidateQueries({ queryKey: ["storyEvents"] });
              toast({
                title: "Interview story event created",
                description: "It is generating — follow it in Moments.",
              });
              onClose?.();
            }}
            onCancel={() => onClose?.()}
          />
        ) : (
          <div className="flex items-center justify-center py-10">
            <Loader2 className="w-5 h-5 animate-spin text-primary" />
          </div>
        )}
      </div>
    </div>,
    document.body
  );
}