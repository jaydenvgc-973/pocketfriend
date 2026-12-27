import { useEffect, useState } from "react";
import { base44 } from "@/api/base44Client";
import VickServiceCard from "./VickServiceCard";

/**
 * ServiceOperatorSection — every established Service Operator this account has.
 *
 * The homepage used to resolve ONE operator and render that single card. An account with
 * two operators therefore showed whichever record the lookup happened to return first and
 * silently lost the other: murqart@gmail.com's Victoria Servicio appeared and Vick Servicio
 * did not, because both records qualify and `find` keeps only the first match.
 *
 * The section renders the SAME card once per operator, each resolved by its own record id.
 * One operator means one card, two means two, and the same record can never appear twice.
 * Nothing is created, provisioned or classified here — it only decides what is displayed.
 */
export default function ServiceOperatorSection({ ownerEmail, locationMap = {} }) {
  const [operators, setOperators] = useState(null);

  useEffect(() => {
    if (!ownerEmail) { setOperators([]); return; }
    let cancelled = false;

    const load = async () => {
      const byFlag = await base44.entities.Character.filter(
        { owner_email: ownerEmail, is_world_service: true }, null, 20
      ).catch(() => []);
      const byType = await base44.entities.Character.filter(
        { owner_email: ownerEmail, character_type: "npc_world_service" }, null, 20
      ).catch(() => []);

      // Identity is the record id — a character matching both queries is still one operator.
      const byId = new Map();
      for (const c of [...(byFlag || []), ...(byType || [])]) {
        if (!c?.id || byId.has(c.id)) continue;
        if (c.status && c.status !== "active") continue;
        if (c.life_status === "deceased" || c.status === "deceased") continue;
        byId.set(c.id, c);
      }

      // A stable order, so the cards never swap places between visits.
      const list = [...byId.values()].sort((a, b) =>
        String(a.display_name || a.name || "").localeCompare(String(b.display_name || b.name || "")));

      if (!cancelled) setOperators(list);
    };

    load();
    return () => { cancelled = true; };
  }, [ownerEmail]);

  if (!ownerEmail) return null;

  // While the list resolves — and for any account whose operator carries neither marker —
  // the existing card resolves the operator exactly as it always has.
  if (!operators || operators.length === 0) {
    return <VickServiceCard ownerEmail={ownerEmail} locationMap={locationMap} />;
  }

  return (
    <>
      {operators.map((operator) => (
        <VickServiceCard
          key={operator.id}
          ownerEmail={ownerEmail}
          locationMap={locationMap}
          character={operator}
        />
      ))}
    </>
  );
}