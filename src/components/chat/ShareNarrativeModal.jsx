import { useState, useEffect } from "react";
import { createPortal } from "react-dom";
import { motion, AnimatePresence } from "framer-motion";
import { X, Share2, Check, Loader2, Globe2 } from "lucide-react";
import { base44 } from "@/api/base44Client";
import { resolveNarrativeShareRecipients } from "@/lib/narrativeShareRecipients";
import { resolveAvatar } from "@/lib/avatarRegistry";

export default function ShareNarrativeModal({ message, onClose, channel = "direct" }) {
  const [ownCharacters, setOwnCharacters] = useState([]);
  const [crossAccountCharacters, setCrossAccountCharacters] = useState([]);
  const [isLoadingRecipients, setIsLoadingRecipients] = useState(true);
  const [selectedIds, setSelectedIds] = useState([]);
  const [isSending, setIsSending] = useState(false);
  const [sent, setSent] = useState(false);

  useEffect(() => {
    if (!message) return;
    let cancelled = false;
    setIsLoadingRecipients(true);
    base44.auth.me().then(me => {
      if (!me?.email) return;
      return resolveNarrativeShareRecipients({ message, me }).then(({ own, crossAccount }) => {
        if (cancelled) return;
        setOwnCharacters(own);
        setCrossAccountCharacters(crossAccount);
      });
    }).catch(() => {}).finally(() => {
      if (!cancelled) setIsLoadingRecipients(false);
    });
    return () => { cancelled = true; };
  }, [message]);

  const toggle = (id) => setSelectedIds(prev =>
    prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]
  );

  const handleShare = async () => {
    if (selectedIds.length === 0) return;
    setIsSending(true);
    try {
      const allRecipients = [...ownCharacters, ...crossAccountCharacters];
      for (const charId of selectedIds) {
        const char = allRecipients.find(c => c.id === charId);
        if (!char) continue;

        // A character on another account is delivered through the existing
        // shareNarrativeToCharacter pathway: it writes into that character's own
        // thread on their account, which the client cannot reach directly.
        if (crossAccountCharacters.some(c => c.id === charId)) {
          await base44.functions.invoke("shareNarrativeToCharacter", {
            source_message_id: message.id,
            recipient_character_id: charId,
            channel,
          });
          continue;
        }

        // Find or create direct conversation for this character
        const convos = await base44.entities.Conversation.filter({ type: "direct", character_ids: [charId] });
        const direct = convos.filter(c => c.character_ids?.length === 1 && c.character_ids[0] === charId);
        let convoId = direct[0]?.id;
        if (!convoId) {
          const newConvo = await base44.entities.Conversation.create({
            title: `direct with ${char.name}`,
            type: "direct",
            character_ids: [charId],
          });
          convoId = newConvo.id;
        }

        // Create as a narrative message (not forwarded, not a bubble)
        await base44.entities.Message.create({
          conversation_id: convoId,
          sender_type: "character",
          character_id: message.character_id,
          character_name: message.character_name,
          content: message.content,
          is_narrative: true,
          timestamp: new Date().toISOString(),
        });

        await base44.entities.Conversation.update(convoId, {
          last_message_preview: message.content.substring(0, 100),
          last_message_date: new Date().toISOString(),
        }).catch(() => {});
      }
      setSent(true);
      setTimeout(onClose, 1200);
    } catch (err) {
      console.error("[ShareNarrative] Failed:", err.message);
    } finally {
      setIsSending(false);
    }
  };

  if (!message) return null;

  const renderRecipient = (char, isCrossAccount = false) => (
    <button
      key={char.id}
      onClick={() => toggle(char.id)}
      className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl border transition-colors text-left ${
        selectedIds.includes(char.id)
          ? "bg-primary/10 border-primary/40"
          : isCrossAccount
            ? "bg-secondary/30 border-dashed border-border hover:border-primary/30"
            : "bg-secondary/50 border-border hover:border-primary/30"
      }`}
    >
      <div className="w-8 h-8 rounded-full bg-primary/20 flex-shrink-0 overflow-hidden flex items-center justify-center">
        {resolveAvatar(char)
          ? <img src={resolveAvatar(char)} alt={char.name} className="w-full h-full object-cover" />
          : <span className="text-xs font-bold text-primary">{char.name?.[0]}</span>
        }
      </div>
      <span className="flex-1 min-w-0">
        <span className="block text-sm font-medium text-foreground truncate">{char.name}</span>
        {isCrossAccount && (
          <span className="mt-0.5 inline-flex items-center gap-1 text-[10px] text-muted-foreground">
            <Globe2 className="w-2.5 h-2.5" /> Other account
          </span>
        )}
      </span>
      <div className={`w-5 h-5 rounded-full border-2 flex items-center justify-center flex-shrink-0 transition-colors ${
        selectedIds.includes(char.id) ? "bg-primary border-primary" : "border-border"
      }`}>
        {selectedIds.includes(char.id) && <Check className="w-3 h-3 text-white" />}
      </div>
    </button>
  );

  return createPortal(
    <AnimatePresence>
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        className="fixed inset-0 bg-black/70 z-[60] flex items-end justify-center"
        onClick={onClose}
      >
        <motion.div
          initial={{ y: "100%" }}
          animate={{ y: 0 }}
          exit={{ y: "100%" }}
          transition={{ type: "spring", damping: 25, stiffness: 300 }}
          onClick={e => e.stopPropagation()}
          className="w-full max-w-lg bg-card border-t border-border rounded-t-2xl p-5 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-foreground flex items-center gap-2">
              <Share2 className="w-4 h-4 text-primary" /> Share narrative to...
            </h3>
            <button onClick={onClose}><X className="w-4 h-4 text-muted-foreground" /></button>
          </div>

          {/* Preview */}
          <div className="px-3 py-2 rounded-xl bg-secondary border border-border text-xs text-muted-foreground max-h-16 overflow-hidden italic">
            {message.content.substring(0, 120)}
            {message.content?.length > 120 && "..."}
          </div>

          {/* Character list — own characters first, then known cross-account characters */}
          <div className="max-h-56 overflow-y-auto space-y-1">
            {isLoadingRecipients && (
              <p className="text-xs text-muted-foreground px-1 py-3 flex items-center gap-2">
                <Loader2 className="w-3.5 h-3.5 animate-spin" /> Loading recipients...
              </p>
            )}
            {!isLoadingRecipients && ownCharacters.length === 0 && crossAccountCharacters.length === 0 && (
              <p className="text-xs text-muted-foreground px-1 py-3">No characters available to share to.</p>
            )}

            {ownCharacters.map(char => renderRecipient(char))}

            {crossAccountCharacters.length > 0 && (
              <div className="pt-2 space-y-1">
                <p className="flex items-center gap-1.5 px-1 pt-1 text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
                  <Globe2 className="w-3 h-3" /> From other accounts
                </p>
                {crossAccountCharacters.map(char => renderRecipient(char, true))}
              </div>
            )}
          </div>

          <button
            onClick={handleShare}
            disabled={selectedIds.length === 0 || isSending || sent}
            className="w-full flex items-center justify-center gap-2 py-3 rounded-xl bg-primary text-primary-foreground text-sm font-medium hover:bg-primary/90 transition-colors disabled:opacity-50"
          >
            {sent ? (
              <><Check className="w-4 h-4" /> Shared!</>
            ) : isSending ? (
              <><Loader2 className="w-4 h-4 animate-spin" /> Sharing...</>
            ) : (
              <><Share2 className="w-4 h-4" /> Share to {selectedIds.length > 0 ? `${selectedIds.length} chat${selectedIds.length > 1 ? "s" : ""}` : "..."}</>
            )}
          </button>
        </motion.div>
      </motion.div>
    </AnimatePresence>,
    document.body
  );
}