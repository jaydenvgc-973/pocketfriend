import { createPortal } from "react-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { base44 } from "@/api/base44Client";
import StoryEventCreator from "@/components/moments/StoryEventCreator";
import { useToast } from "@/components/ui/use-toast";
import { resolveAdminCrossAccountStoryCharacters } from "@/lib/adminCrossAccountStoryCharacters";
import {
  isInterviewAdmin,
  resolveAdditionalSceneCharacterIds,
  resolveInterviewParticipantIds,
} from "@/lib/interviewStoryEvent";

/**
 * SceneInterviewStoryEvent
 *
 * Participate in Interview, opened from the Scenes activity strip. It shows the app's own
 * StoryEventCreator over the current scene — the same interface Moments uses, calling the
 * same createStoryEvent function, so generation, avatars and reference images, narrative
 * distribution, memories, emotional outcomes and relationship changes are unchanged.
 *
 * The scene is never left: this is an overlay on the Scenes page.
 * The people active in the scene are preselected. The two designated administrator accounts
 * take part with every character actually in the scene, whichever account owns them: their
 * normal selection list is kept in full, and any other account's character who is here is
 * added to it and preselected. A regular account still takes part with its own characters
 * only. Nobody's ownership is touched.
 */
export default function SceneInterviewStoryEvent({ open, onClose, people = [], location = null, activityId = null }) {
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

  const { data: crossAccountCharacters = [], isSuccess: crossReady, isError: crossFailed } = useQuery({
    queryKey: ["storyEventCrossAccountCharacters", currentUser?.email],
    queryFn: () => resolveAdminCrossAccountStoryCharacters(currentUser),
    enabled: open && !!currentUser?.email,
    staleTime: 5 * 60 * 1000,
    refetchOnMount: false,
  });

  // An administrator takes part with EVERY character actually in this scene, whichever
  // account owns them. Only the people missing from the account's own selection list are
  // read here, each by their own character ID — an owner's other characters are never
  // retrieved. It waits for both lists so nobody is missed by loading order, and the
  // creator is not opened until this has been read, so nobody is omitted from preselection.
  const isAdmin = isInterviewAdmin(currentUser);
  const scenePeopleKey = (people || []).map((p) => p?.id || "").filter(Boolean).join(",");

  const { data: sceneCharacters = [], isFetched: sceneCharactersFetched, isError: sceneCharactersFailed } = useQuery({
    queryKey: ["interviewSceneCharacters", currentUser?.email, scenePeopleKey],
    queryFn: async () => {
      const ids = resolveAdditionalSceneCharacterIds({
        people,
        characters: Array.isArray(characters) ? characters : (characters?.items || []),
        crossAccountCharacters: Array.isArray(crossAccountCharacters) ? crossAccountCharacters : [],
        currentUser,
      });
      if (ids.length === 0) return [];
      const res = await base44.entities.Character.filter({ id: { $in: ids } });
      const items = Array.isArray(res) ? res : (res?.items || []);
      return items
        .filter((c) => c?.id && !["deleted", "soft_deleted", "merged"].includes(c.status))
        .map((c) => ({ ...c, is_scene_participant: true }));
    },
    enabled: open && !!currentUser?.email && isAdmin && charactersReady && (crossReady || crossFailed),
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
  const sceneParticipantCharacters = isAdmin && Array.isArray(sceneCharacters) ? sceneCharacters : [];

  // Read once, when the selector first mounts: everyone in this scene who takes part.
  const initialParticipantIds = resolveInterviewParticipantIds({
    people,
    characters: ownCharacters,
    crossAccountCharacters: crossCharacters,
    sceneCharacters: sceneParticipantCharacters,
    currentUser,
  });

  return createPortal(
    <div
      className="fixed inset-0 z-[65] bg-black/70 backdrop-blur-sm flex items-end sm:items-center justify-center p-4"
      onClick={(e) => { if (e.target === e.currentTarget) onClose?.(); }}
    >
      <div className="bg-card border border-border rounded-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto p-5">
        {charactersReady && locationsReady && (!isAdmin || sceneCharactersFetched || sceneCharactersFailed) ? (
          <StoryEventCreator
            date={new Date()}
            characters={ownCharacters}
            crossAccountCharacters={crossCharacters}
            sceneCharacters={sceneParticipantCharacters}
            currentUser={currentUser}
            userSettings={userSettings}
            appLocations={appLocations}
            initialVenueId={appLocations.some((l) => l?.id === location?.id) ? location.id : ""}
            initialParticipantIds={initialParticipantIds}
            sourceActivity={activityId}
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