import React, { useState } from "react";
import { useNavigate } from "react-router-dom";
import { base44 } from "@/api/base44Client";
import { Tv, Loader2 } from "lucide-react";

/**
 * WatchBroadcastButton — the paper's own broadcast.
 *
 * Puts the edition you are reading on air as The Weekly Broadcast and opens the television
 * with it. The broadcast is built from this edition's own reporting and photographs, so it
 * keeps exactly the associations the edition established — it never invents a story to fill
 * airtime, and reading the paper never starts a broadcast on its own.
 */
export default function WatchBroadcastButton({ edition }) {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  if (!edition?.id || !edition?.has_sufficient_material) return null;

  const watch = async () => {
    if (loading) return;
    setLoading(true);
    setError(null);
    try {
      const response = await base44.functions.invoke("generateTelevisionProgram", {
        kind: "weekly_broadcast",
        edition_id: edition.id,
      });
      const program = response.data?.program;
      if (program?.id) {
        navigate(`/television?program=${program.id}`);
      } else {
        setError(response.data?.error || "The broadcast is not available.");
      }
    } catch (err) {
      setError(err?.response?.data?.error || "The broadcast is not available.");
    }
    setLoading(false);
  };

  return (
    <div className="flex flex-col items-end">
      <button
        onClick={watch}
        disabled={loading}
        className="flex items-center gap-1.5 text-sm text-gray-700 hover:text-black transition-colors disabled:opacity-50"
      >
        {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Tv className="w-4 h-4" />}
        <span>{loading ? "Going on air…" : "Watch Broadcast"}</span>
      </button>
      {error && <p className="text-[10px] text-red-600 mt-0.5">{error}</p>}
    </div>
  );
}