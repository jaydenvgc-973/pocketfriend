import { useState, useEffect } from "react";
import { base44 } from "@/api/base44Client";
import { motion } from "framer-motion";
import { X, Sparkles, Send, Check, Wand2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { buildPhotoGenerationPrompt, extractPhotoAvatarUrls, validatePhotoGenerationInput, logPhotoGenerationState } from "@/lib/scenePhotoIdentityLock";
import { resolveOrCreateConversation } from "@/lib/conversationResolver";
import ImageShareSelector from "@/components/sharing/ImageShareSelector";
import { buildOwnShareCharacters, loadCrossAccountContacts, alphabetizeByName } from "@/lib/imageShareCharacters";
import { isUserPresenceEntity } from "@/lib/sceneStripConfig";
import { buildPhotoMomentContext, PHOTO_CAPTION_RULES, violatesPhotoMoment } from "@/lib/scenePhotoCaptionContext";

export default function ScenePhotoModal({ location, characters, allPossibleNpcs, currentUser, displayName, onClose, allCharacters, onGenerateSceneImage, isGeneratingImage, excludeUser = false, activeZone = null, transcript = [], initialParticipantIds = null, initialPrompt = "" }) {
  // Build the full selectable participant list from the canonical scene list (same source as Who's here)
  const allSceneParticipants = (() => {
    const combined = [...(characters || [])];
    (allPossibleNpcs || []).forEach(n => {
      if (!combined.find(c => c.id === n.id)) combined.push(n);
    });
    // The account holder is not a scene character here: they have their own chip below, so
    // their presence entry in the cast is never listed a second time.
    return combined.filter((c) => !isUserPresenceEntity(c, currentUser?.id));
  })();

  // Take a Selfie opens this modal with its people already chosen — only people who are
  // actually in the scene can arrive preselected, and everyone else stays available.
  const [participants, setParticipants] = useState(() => {
    const seed = Array.isArray(initialParticipantIds) ? initialParticipantIds.filter(id => allSceneParticipants.some(c => c.id === id)) : [];
    return seed.length > 0 ? seed : allSceneParticipants.map(c => c.id);
  });
  // Being in the scene does not mean being in this photo — the user may want a photo of the
  // others, so their own chip is a real choice, on by default.
  const [includeUser, setIncludeUser] = useState(!excludeUser);
  const [recipients, setRecipients] = useState([]);
  // The selfie's own description arrives already written; the user can edit it, regenerate
  // it, or clear it before pressing Generate.
  const [prompt, setPrompt] = useState(initialPrompt || "");
  const [isGeneratingPrompt, setIsGeneratingPrompt] = useState(false);
  const [generatedImage, setGeneratedImage] = useState(null);
  const [isGenerating, setIsGenerating] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [sendError, setSendError] = useState(null);
  const [senderId, setSenderId] = useState("user");
  const [otherAccountCharacters, setOtherAccountCharacters] = useState([]);

  // Recipients use the same alphabetical order and account labels everywhere.
  const ownShareCharacters = buildOwnShareCharacters((allCharacters || []).filter(c => !c.isNpc), currentUser?.email);
  const senderOptions = [
    { id: "user", name: displayName, avatar_url: excludeUser ? null : (currentUser?.generated_avatar_urls?.[0] || currentUser?.avatar_url || null) },
    ...ownShareCharacters,
  ];

  const characterKey = (allCharacters || []).map(c => c.id).sort().join(",");
  useEffect(() => {
    if (!currentUser?.email) return;
    let cancelled = false;
    loadCrossAccountContacts({
      characterRecords: (allCharacters || []).filter(c => !c.isNpc),
      ownerEmail: currentUser.email,
      excludeIds: ownShareCharacters.map(c => c.id),
    })
      .then(list => { if (!cancelled) setOtherAccountCharacters(list); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [characterKey, currentUser?.email]);

  // The caption is written from the scene's own authorities — the resolved space, the
  // Eastern hour, and what the transcript actually establishes. Nothing is invented: a
  // residence with no lobby cannot produce a lobby, and midnight cannot become midday.
  const generatePrompt = async () => {
    setIsGeneratingPrompt(true);
    const selectedChars = allCharacters.filter(c => participants.includes(c.id));
    const allNames = [...(includeUser ? [displayName] : []), ...selectedChars.map(c => c.name)].join(", ");
    const moment = buildPhotoMomentContext({ location, activeZone, transcript, peopleNames: allNames });
    const groundedFallback = `A candid photo of ${allNames || "the scene"} at ${location.name}`;
    try {
      const result = await base44.integrations.Core.InvokeLLM({
        prompt: `You are writing the caption of a photo taken inside an established scene of a fictional world. Everything you need is below; you may not add to it.\n\n${moment}\n\n${PHOTO_CAPTION_RULES}`,
      });
      const text = (typeof result === "string" ? result : result?.text || "").trim().replace(/^["']|["']$/g, "");
      // A caption that names a room this venue does not have, or an hour it is not, is
      // discarded and asked once more — never shown as the moment.
      if (text && !violatesPhotoMoment(text, { location, activeZone })) {
        setPrompt(text);
      } else {
        const retry = await base44.integrations.Core.InvokeLLM({
          prompt: `The previous attempt contradicted the scene. ${moment}\n\n${PHOTO_CAPTION_RULES}\n\nWrite the sentence again. Use ONLY the venue and space named above and ONLY the hour named above.`,
        });
        const retryText = (typeof retry === "string" ? retry : retry?.text || "").trim().replace(/^["']|["']$/g, "");
        setPrompt(retryText && !violatesPhotoMoment(retryText, { location, activeZone }) ? retryText : groundedFallback);
      }
    } catch {
      // ignore
    } finally {
      setIsGeneratingPrompt(false);
    }
  };

  const toggleParticipant = (id) => setParticipants(p => p.includes(id) ? p.filter(x => x !== id) : [...p, id]);
  const toggleRecipient = (id) => setRecipients(p => p.includes(id) ? p.filter(x => x !== id) : [...p, id]);

  const generate = async () => {
    setIsGenerating(true);
    const selectedChars = allCharacters.filter(c => participants.includes(c.id));
    const autoPrompt = prompt.trim() || `Candid group photo at ${location.name}, natural lighting, realistic moment`;

    // STRICT IDENTITY LOCK: Extract user + character avatars as hard references
    // AVATAR AUTHORITY: only the current avatar anchors the user — never a reference photo.
    const userAvatar = includeUser ? (currentUser?.generated_avatar_urls?.[0] || currentUser?.avatar_url || null) : null;
    const avatarUrls = extractPhotoAvatarUrls(selectedChars, userAvatar);
    
    // Validate generation input
    logPhotoGenerationState(participants, selectedChars, userAvatar);
    
    // Location background (secondary reference only)
    const firstImage = location?.zones?.find(z => z.image_urls?.length > 0)?.image_urls?.[0] || null;
    const refImages = [...avatarUrls, ...(firstImage ? [firstImage] : [])].slice(0, 6);

    // ── OUTFIT AUTHORITY (same path as the Scene page top image) ─────────────
    // Resolve the user's outfit via resolveUserOutfitContext and each character's
    // outfit via resolveCharacterOutfitContext — the single backend authorities.
    // Null (empty closet / no selection) is a valid preference, not an error.
    const resolvedOutfitLines = [];
    const charOutfitResults = await Promise.all(
      selectedChars.map((c) =>
        base44.functions.invoke('resolveCharacterOutfitContext', {
          characterId: c.id,
          locationCategory: location?.category,
          locationId: location?.id,
          ownerEmail: currentUser?.email,
        })
          .then((res) => ({ name: c.name, text: res?.data?.text || res?.text || null }))
          .catch(() => ({ name: c.name, text: null }))
      )
    );
    charOutfitResults.forEach((r) => {
      if (r.text) resolvedOutfitLines.push(`${r.name}: ${r.text}`);
    });
    if (includeUser) {
      try {
        const userOutfitRes = await base44.functions.invoke('resolveUserOutfitContext', {
          ownerEmail: currentUser?.email,
          locationCategory: location?.category,
          locationId: location?.id,
        });
        const userOutfitText = userOutfitRes?.data?.text || userOutfitRes?.text || null;
        if (userOutfitText) {
          resolvedOutfitLines.push(`${displayName}: ${userOutfitText}`);
        }
      } catch (e) {
        // non-blocking — null user outfit is a valid preference
      }
    }

    try {
      // Build prompt with STRICT identity lock enforcement
      const finalPrompt = buildPhotoGenerationPrompt(autoPrompt, selectedChars, location, includeUser ? displayName : "", includeUser ? currentUser : null, {}, resolvedOutfitLines);
      
      console.log('[Photo] Generating with strict identity lock:', {
        avatarCount: avatarUrls.length,
        people: selectedChars.map(c => `${c.name}(age:${c.age || '?'})`).join(', '),
        totalRefs: refImages.length,
      });

      const result = await base44.integrations.Core.GenerateImage({
        prompt: finalPrompt,
        existing_image_urls: refImages.length > 0 ? refImages : undefined,
      });
      
      // Validate generation succeeded
      const validation = validatePhotoGenerationInput(selectedChars, result.url);
      if (!validation.valid) {
        console.error('[Photo] Validation failed:', validation.error);
        setGeneratedImage(null);
      } else {
        setGeneratedImage(result.url);
      }
    } catch (err) {
      console.error('[Photo] Generation failed:', err.message);
      setGeneratedImage(null);
    } finally {
      setIsGenerating(false);
    }
  };

  const allShareRecipients = [...ownShareCharacters, ...otherAccountCharacters];

  const sendToChats = async () => {
    if (!generatedImage || recipients.length === 0) return;
    setIsSending(true);
    setSendError(null);

    const senderIsUser = senderId === "user";
    const senderCharacter = ownShareCharacters.find(c => c.id === senderId) || null;
    const caption = prompt.trim() || `A photo from ${location.name}`;

    try {
      for (const personId of recipients) {
        const person = allShareRecipients.find(p => p.id === personId);
        if (!person || person.id === senderId) continue;

        if (senderIsUser) {
          // Sent as YOU to a character on another account — delivered through your
          // own World Phone under your World Name.
          if (person.is_other_account) {
            const upRes = await base44.functions.invoke("sendUserWorldPhoneMessage", {
              recipient_character_id: person.id,
              image_url: generatedImage,
              image_description: caption,
              message_type: "image",
              source: "scene_image_share_user",
            });
            if (!upRes?.data?.success) {
              throw new Error(upRes?.data?.error || `Could not send to ${person.name}`);
            }
            continue;
          }

          // User-sent image — unchanged existing chat delivery path.
          const convoId = await resolveOrCreateConversation({
            characterId: person.id,
            characterName: person.name,
            chatType: "direct",
            ownerEmail: currentUser.email,
          });

          await base44.entities.Message.create({
            conversation_id: convoId,
            sender_type: "user",
            content: `📸 from ${location.name}`,
            image_url: generatedImage,
            timestamp: new Date().toISOString(),
          });

          base44.entities.Conversation.update(convoId, {
            last_message_preview: `📸 Photo from ${location.name}`,
            last_message_date: new Date().toISOString(),
          }).catch(() => {});
        } else {
          // Character-sent image — the existing World Phone image pathway used by
          // the Media Gallery, which is also the cross-account character pathway.
          const res = await base44.functions.invoke("sendWorldPhoneMessage", {
            sender_character_id: senderCharacter.id,
            recipient_identifier: person.id,
            requested_message: "",
            image_url: generatedImage,
            image_description: caption,
            image_analysis_status: "complete",
            image_analysis_is_transport_metadata: false,
            message_type: "image",
            source: "scene_image_share",
            owner_email: currentUser?.email,
          });
          if (!res?.data?.success) {
            throw new Error(res?.data?.error || `Could not send to ${person.name}`);
          }
        }
      }

      setSent(true);
      setTimeout(onClose, 1200);
    } catch (err) {
      setSendError(err.message || "Send failed");
    } finally {
      setIsSending(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70" onClick={onClose}>
      <motion.div
        initial={{ y: "100%" }}
        animate={{ y: 0 }}
        exit={{ y: "100%" }}
        onClick={e => e.stopPropagation()}
        className="w-full max-w-lg bg-card border border-border rounded-t-2xl p-5 space-y-4 max-h-[90vh] overflow-y-auto"
      >
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-foreground">Scene Photo</h3>
          <button onClick={onClose}><X className="w-4 h-4 text-muted-foreground" /></button>
        </div>

        {/* Participants */}
        <div>
          <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider mb-2">Who's in the photo?</p>
          <div className="flex flex-wrap gap-2">
            {!excludeUser && (
              <button
                onClick={() => setIncludeUser(v => !v)}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs border transition-colors ${
                  includeUser ? "bg-primary/10 border-primary text-primary" : "bg-card border-border text-muted-foreground"
                }`}
              >
                {includeUser && <Check className="w-3 h-3" />}
                {displayName}
              </button>
            )}
            {alphabetizeByName(allSceneParticipants).map(char => (
              <button
                key={char.id}
                onClick={() => toggleParticipant(char.id)}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs border transition-colors ${
                  participants.includes(char.id) ? "bg-primary/10 border-primary text-primary" : "bg-card border-border text-muted-foreground"
                }`}
              >
                {participants.includes(char.id) && <Check className="w-3 h-3" />}
                {char.name}
              </button>
            ))}
          </div>
        </div>

        {/* Prompt */}
        <div>
          <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider mb-2">Describe the moment (optional)</p>
          <div className="flex gap-2">
            <input
              value={prompt}
              onChange={e => setPrompt(e.target.value)}
              placeholder={`Candid shot at ${location.name}...`}
              className="flex-1 h-10 px-3 rounded-xl bg-secondary border border-border text-sm text-foreground placeholder:text-muted-foreground"
            />
            <button
              onClick={generatePrompt}
              disabled={isGeneratingPrompt}
              className="h-10 px-3 rounded-xl bg-secondary border border-border text-muted-foreground hover:text-foreground transition-colors disabled:opacity-50 flex items-center gap-1.5 text-xs"
              title="Generate prompt with AI"
            >
              <Wand2 className={`w-3.5 h-3.5 ${isGeneratingPrompt ? "animate-spin" : ""}`} />
              {isGeneratingPrompt ? "..." : "AI"}
            </button>
          </div>
        </div>

        {/* Generate */}
        <Button onClick={generate} disabled={isGenerating || isGeneratingImage} className="w-full rounded-xl gap-2">
          <Sparkles className="w-4 h-4" />
          {(isGenerating || isGeneratingImage) ? "Generating..." : generatedImage ? "Regenerate" : "Generate Photo"}
        </Button>

        {/* Preview */}
        {generatedImage && (
          <div className="rounded-xl overflow-hidden">
            <img src={generatedImage} alt="Scene photo" className="w-full aspect-video object-cover" />
          </div>
        )}

        {/* Sender + recipients */}
        {generatedImage && (
          <div>
            <ImageShareSelector
              senders={senderOptions}
              senderId={senderId}
              onSenderChange={setSenderId}
              ownCharacters={ownShareCharacters}
              otherAccountCharacters={otherAccountCharacters}
              selectedIds={recipients}
              onToggle={toggleRecipient}
              disabled={isSending || sent}
              userLabel={displayName}
            />
            {sendError && <p className="text-xs text-destructive mt-2">{sendError}</p>}
            <Button
              onClick={sendToChats}
              disabled={isSending || recipients.length === 0 || sent}
              className="w-full mt-3 rounded-xl gap-2"
            >
              {sent ? <><Check className="w-4 h-4" /> Sent!</> : isSending ? "Sending..." : <><Send className="w-4 h-4" /> Send to chats</>}
            </Button>
          </div>
        )}
      </motion.div>
    </div>
  );
}