import React, { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { motion } from "framer-motion";
import { Heart } from "lucide-react";
import { base44 } from "@/api/base44Client";
import { Button } from "@/components/ui/button";
import { userWorldIdentity } from "@/lib/userPregnancyParent";

function avatarOf(c) {
  return c?.avatar_url || c?.image_avatar_url || (c?.reference_image_urls || [])[0] || null;
}

function PersonChip({ person, fallback }) {
  const image = avatarOf(person);
  const name = person?.name || fallback;
  return (
    <div className="flex flex-col items-center gap-1 min-w-0">
      {image ? (
        <img src={image} alt={name || ""} className="w-14 h-14 rounded-full object-cover" />
      ) : (
        <div className="w-14 h-14 rounded-full bg-secondary flex items-center justify-center text-sm font-semibold text-muted-foreground">
          {(name || "?").slice(0, 1).toUpperCase()}
        </div>
      )}
      <p className="text-xs text-foreground truncate max-w-[110px]">{name || "—"}</p>
    </div>
  );
}

/**
 * PregnancyNotificationModal — a completed encounter has resulted in a pregnancy.
 *
 * It names the two people involved with their own names and profile images, and offers
 * Confirm, which opens the existing pregnancy interface right here over Scenes. Nothing
 * is written by this modal: the pregnancy record already exists.
 */
export default function PregnancyNotificationModal({ open, motherId, fatherId, onConfirm, onLater }) {
  const [mother, setMother] = useState(null);
  const [father, setFather] = useState(null);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const ids = [motherId, fatherId].filter(Boolean);
    if (!ids.length) return;
    base44.entities.Character.filter({ id: { $in: ids } }, null, 5)
      .then(async rows => {
        if (cancelled) return;
        setMother((rows || []).find(c => c.id === motherId) || null);
        const characterFather = (rows || []).find(c => c.id === fatherId) || null;
        setFather(characterFather);
        // The account holder is a father without a Character record: named from their own
        // profile under their established World Name.
        if (!characterFather && fatherId) {
          const me = await base44.auth.me().catch(() => null);
          const settingsRows = me?.email
            ? await base44.entities.UserSettings.filter({ owner_email: me.email }, null, 1).catch(() => [])
            : [];
          const identity = userWorldIdentity(me, settingsRows?.[0] || null);
          if (!cancelled && identity?.id === fatherId) setFather(identity);
        }
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [open, motherId, fatherId]);

  if (!open) return null;

  return createPortal(
    <div className="fixed inset-0 z-[198] flex items-center justify-center bg-black/70 p-4">
      <motion.div
        initial={{ opacity: 0, scale: 0.96 }}
        animate={{ opacity: 1, scale: 1 }}
        className="w-full max-w-sm rounded-2xl bg-card border border-border p-5 space-y-4"
      >
        <div className="flex items-center gap-2">
          <div className="w-9 h-9 rounded-xl bg-pink-400/10 border border-pink-400/20 flex items-center justify-center">
            <Heart className="w-4 h-4 text-pink-300" />
          </div>
          <p className="text-sm font-bold text-foreground">A pregnancy has begun</p>
        </div>

        <div className="flex items-center justify-center gap-4">
          <PersonChip person={mother} fallback="The mother" />
          <span className="text-xs text-muted-foreground">&amp;</span>
          <PersonChip person={father} fallback="The father" />
        </div>

        <p className="text-xs text-muted-foreground leading-relaxed">
          {mother?.name || "She"} is pregnant. {father?.name ? `${father.name} is the father.` : ""}
          {" "}Confirm to record the pregnancy now.
        </p>

        <div className="flex gap-2">
          <Button variant="ghost" className="flex-1 rounded-xl" onClick={onLater}>
            Later
          </Button>
          <Button className="flex-1 rounded-xl" onClick={onConfirm}>
            Confirm
          </Button>
        </div>
      </motion.div>
    </div>,
    document.body
  );
}