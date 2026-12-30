import React, { useState } from "react";
import { GOAL_CATEGORIES } from "@/lib/momentsObjectives";

/**
 * GoalsSection — Progress Goals.
 *
 * It draws the standing the progress engine has written down. Nothing is measured here: an
 * objective advances from the activity that actually happened, so it keeps advancing while
 * this page is closed and shows the truth the moment it opens.
 *
 * `progress` is the engine's own map: { [goalKey]: { progress, target, completed } }.
 */
export default function GoalsSection({ progress = {} }) {
  const [activeTab, setActiveTab] = useState("connection");

  const valueOf = (key) => Number(progress?.[key]?.progress ?? 0);
  const isDone = (goal) => progress?.[goal.key]?.completed === true || valueOf(goal.key) >= goal.target;

  const activeGoals = GOAL_CATEGORIES.find((c) => c.key === activeTab)?.goals || [];
  const totalCompleted = GOAL_CATEGORIES.flatMap((c) => c.goals).filter(isDone).length;
  const totalGoals = GOAL_CATEGORIES.flatMap((c) => c.goals).length;

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between px-1">
        <h2 className="text-sm font-semibold text-muted-foreground uppercase tracking-wider">🎯 Progress Goals</h2>
        <span className="text-xs text-muted-foreground">{totalCompleted}/{totalGoals}</span>
      </div>

      {/* Tabs */}
      <div className="flex gap-2 overflow-x-auto pb-1 scrollbar-hide">
        {GOAL_CATEGORIES.map(cat => (
          <button
            key={cat.key}
            onClick={() => setActiveTab(cat.key)}
            className={`flex-shrink-0 px-3 py-1.5 rounded-full text-xs font-medium transition-colors ${
              activeTab === cat.key
                ? "bg-primary text-primary-foreground"
                : "bg-secondary text-muted-foreground hover:text-foreground"
            }`}
          >
            {cat.emoji} {cat.label}
          </button>
        ))}
      </div>

      <div className="space-y-2">
        {activeGoals.map((goal) => {
          const current = Math.min(valueOf(goal.key), goal.target);
          const pct = Math.round((current / goal.target) * 100);
          const done = isDone(goal);

          return (
            <div
              key={goal.key}
              className={`flex items-center gap-3 px-4 py-3 rounded-xl border transition-all ${
                done ? "bg-primary/10 border-primary/30" : "bg-card border-border"
              }`}
            >
              <span className="text-lg flex-shrink-0">{goal.emoji}</span>
              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between mb-1">
                  <span className={`text-xs font-medium ${done ? "text-primary" : "text-foreground"}`}>{goal.label}</span>
                  <span className="text-xs text-muted-foreground ml-2 flex-shrink-0">{current}/{goal.target}</span>
                </div>
                <div className="h-1 w-full rounded-full bg-secondary overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all ${done ? "bg-primary" : "bg-primary/50"}`}
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </div>
              {done && <span className="text-xs font-bold text-primary flex-shrink-0">✓</span>}
            </div>
          );
        })}
      </div>
    </div>
  );
}