import React from "react";
import { Sparkles, User } from "lucide-react";
import { combinedScore } from "@/lib/designScoring";

/**
 * DesignScoreCard — the three results, kept distinct.
 *
 * Character judging, automated judging and the combined competition score are shown
 * separately, because they answer different questions. Characters disagree with each other
 * and with the automated standard, and that disagreement is the point.
 */
const CRITERIA_LABELS = {
  functionality: "Functionality",
  coordination: "Colour & material",
  arrangement: "Arrangement",
  brief: "Design brief",
  creativity: "Creativity & balance",
};

export default function DesignScoreCard({ automated, characterScores = [], showCombined = false }) {
  if (!automated && !characterScores.length) return null;
  const characterAverage = characterScores.length
    ? Math.round(characterScores.reduce((sum, c) => sum + (c.score || 0), 0) / characterScores.length)
    : null;
  const combined = showCombined ? combinedScore(characterAverage, automated?.total) : null;

  return (
    <div className="rounded-lg border border-border bg-card p-3 space-y-3">
      {automated && (
        <div>
          <div className="flex items-center justify-between">
            <p className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
              <Sparkles className="w-3.5 h-3.5 text-primary" /> Automated judging
            </p>
            <p className="text-sm font-bold text-foreground">{automated.total}<span className="text-[11px] text-muted-foreground">/100</span></p>
          </div>
          <div className="mt-2 space-y-1">
            {Object.entries(automated.criteria || {}).map(([key, value]) => (
              <div key={key} className="flex items-center gap-2">
                <span className="text-[11px] text-muted-foreground w-28 truncate">{CRITERIA_LABELS[key] || key}</span>
                <div className="flex-1 h-1.5 rounded-full bg-secondary overflow-hidden">
                  <div className="h-full bg-primary" style={{ width: `${(value / 20) * 100}%` }} />
                </div>
                <span className="text-[11px] text-foreground w-7 text-right">{value}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {characterScores.length > 0 && (
        <div className="pt-2 border-t border-border space-y-2">
          <p className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
            <User className="w-3.5 h-3.5 text-primary" /> Character judging
          </p>
          {characterScores.map((c) => (
            <div key={c.character_id || c.character_name} className="text-[11px]">
              <div className="flex items-center justify-between">
                <span className="text-foreground font-medium">{c.character_name}</span>
                <span className="text-foreground font-semibold">{c.score}<span className="text-muted-foreground">/100</span></span>
              </div>
              {c.comment && <p className="text-muted-foreground italic mt-0.5">{c.comment}</p>}
            </div>
          ))}
        </div>
      )}

      {combined !== null && (
        <div className="pt-2 border-t border-border flex items-center justify-between">
          <p className="text-xs font-semibold text-foreground">Competition score</p>
          <p className="text-base font-bold text-primary">{combined}<span className="text-[11px] text-muted-foreground">/100</span></p>
        </div>
      )}
    </div>
  );
}