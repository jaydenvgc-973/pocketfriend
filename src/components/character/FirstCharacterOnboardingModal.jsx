import { useEffect, useState } from "react";
import { base44 } from "@/api/base44Client";
import { Button } from "@/components/ui/button";
import { Home, Briefcase, MapPin, Sparkles } from "lucide-react";

/**
 * FirstCharacterOnboardingModal
 *
 * Shown once per account, after the account's first ACTIVE CREATED CHARACTER exists, to explain
 * the difference between the information entered at creation and actually taking part in the
 * world.
 *
 * The first-character condition is the account's own created character:
 *   character_type === 'active_created_character' AND not the automatically provisioned
 *   Servicio Hybrid (is_world_service), whose existence never counts as the first character.
 *
 * The one-time condition is a persistent account record, so a refresh, a restart, ordinary
 * navigation or a returning session never shows it again. It reads; it never creates, assigns or
 * changes a character, a residence or a job.
 */
export default function FirstCharacterOnboardingModal() {
  const [pending, setPending] = useState(null);
  const [dismissing, setDismissing] = useState(false);

  useEffect(() => {
    let cancelled = false;

    const check = async () => {
      const me = await base44.auth.me().catch(() => null);
      if (!me?.email) return;

      const seen = await base44.entities.FirstCharacterOnboarding
        .filter({ owner_email: me.email }, null, 1).catch(() => []);
      if ((seen || []).length > 0) return;

      const characters = await base44.entities.Character
        .filter({ owner_email: me.email }, '-created_date', 200).catch(() => []);
      const firstCreated = (characters || [])
        .filter((c) => c.character_type === 'active_created_character'
          && c.is_world_service !== true
          && c.status !== 'deleted'
          && c.status !== 'merged')
        .sort((a, b) => String(a.created_date || '').localeCompare(String(b.created_date || '')))[0];

      if (!firstCreated) return;
      if (!cancelled) setPending(firstCreated);
    };

    check();
    return () => { cancelled = true; };
  }, []);

  const dismiss = async () => {
    if (!pending) return;
    setDismissing(true);
    const me = await base44.auth.me().catch(() => null);
    if (me?.email) {
      await base44.entities.FirstCharacterOnboarding.create({
        owner_email: me.email,
        character_id: pending.id,
        character_name: pending.name,
        acknowledged_at: new Date().toISOString(),
      }).catch(() => {});
    }
    window.base44NativeBridge?.haptics?.selection?.();
    setPending(null);
    setDismissing(false);
  };

  if (!pending) return null;

  return (
    <div className="fixed inset-0 z-[80] flex items-end md:items-center justify-center bg-black/70 backdrop-blur-sm p-0 md:p-6">
      <div className="w-full md:max-w-lg rounded-t-2xl md:rounded-2xl bg-card border border-border p-5 space-y-4 max-h-[90vh] overflow-y-auto">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-primary/15 flex items-center justify-center flex-shrink-0">
            <Sparkles className="w-5 h-5 text-primary" />
          </div>
          <div>
            <h2 className="font-heading text-lg font-semibold text-foreground">
              {pending.name} exists in your world now
            </h2>
            <p className="text-xs text-muted-foreground mt-1">
              Two things you gave them at creation are background, not their current life.
            </p>
          </div>
        </div>

        <div className="space-y-3">
          <div className="rounded-xl border border-border bg-secondary/30 p-3">
            <div className="flex items-center gap-1.5 mb-1">
              <MapPin className="w-3.5 h-3.5 text-muted-foreground" />
              <p className="text-[10px] font-semibold uppercase tracking-widest text-muted-foreground">Place of origin</p>
            </div>
            <p className="text-sm text-foreground">
              Where they come from. It does not give them a home here — housing is established
              through Places, where a residence is assigned.
            </p>
          </div>

          <div className="rounded-xl border border-border bg-secondary/30 p-3">
            <div className="flex items-center gap-1.5 mb-1">
              <Briefcase className="w-3.5 h-3.5 text-muted-foreground" />
              <p className="text-[10px] font-semibold uppercase tracking-widest text-muted-foreground">Work history</p>
            </div>
            <p className="text-sm text-foreground">
              Their professional background. It is not a job here and pays nothing — employment
              and income are established through a workplace that actually hires them.
            </p>
          </div>

          <div className="rounded-xl border border-border bg-secondary/30 p-3">
            <div className="flex items-center gap-1.5 mb-1">
              <Home className="w-3.5 h-3.5 text-muted-foreground" />
              <p className="text-[10px] font-semibold uppercase tracking-widest text-muted-foreground">A real home and a real job</p>
            </div>
            <p className="text-sm text-foreground">
              A residence and an employer are things that exist in the world. Until one is
              established, they have neither — and that is normal.
            </p>
          </div>
        </div>

        <Button onClick={dismiss} disabled={dismissing} className="w-full h-11 rounded-xl">
          {dismissing ? "One moment…" : "Got it"}
        </Button>
      </div>
    </div>
  );
}