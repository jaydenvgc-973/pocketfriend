import { createClientFromRequest } from 'npm:@base44/sdk@0.8.25';

/**
 * purchaseFurniture — buying a furnishing for actual use.
 *
 * The price is worked out here, from the approved range for that item type and the design
 * direction, so a client can never name its own price. A piece the owner already has is
 * never charged again: it is simply returned, because it is already theirs.
 *
 * The purchase uses the existing financial system — the character's own financial record, or
 * the account holder's balance — and the existing belongings record, never a parallel wallet
 * or a second belongings system.
 */

// Approved price range per item type (USD). Kept here because this is where money is taken.
const TYPE_RANGES = {
  sofa: [250, 650], sectional: [450, 950], loveseat: [175, 400], accent_chair: [80, 250],
  bed_frame: [125, 350], mattress: [150, 450], bedding: [25, 100], dresser: [100, 300],
  nightstand: [35, 100], dining_set: [200, 500], coffee_table: [50, 150],
  entertainment_center: [80, 250], desk: [60, 200], bookshelf: [40, 150], rug: [30, 150],
  lighting: [15, 100], curtains: [15, 60], artwork: [15, 100], accessory: [5, 50], plant: [10, 60],
};

const STYLE_FACTORS = {
  contemporary: 1.0, traditional: 1.1, industrial: 1.0, minimalist: 0.85, bohemian: 0.9,
  glamorous: 1.25, rustic: 0.95, mid_century: 1.05, coastal: 0.95,
};

function priceFor(type, style) {
  const range = TYPE_RANGES[type];
  if (!range) return null;
  const factor = STYLE_FACTORS[style] ?? 1.0;
  const raw = range[0] + (range[1] - range[0]) * ((factor - 0.8) / 0.5);
  return Math.round(Math.min(range[1], Math.max(range[0], raw)) / 5) * 5;
}

const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : `f_${Date.now()}_${Math.random().toString(36).slice(2)}`);

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();
    if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });

    const body = await req.json();
    const { payer_type, payer_id, item_id, color, location_id, location_name } = body || {};
    if (!item_id || typeof item_id !== 'string') return Response.json({ error: 'item_id required' }, { status: 400 });

    const [style, type] = item_id.split(':');
    const price = priceFor(type, style);
    if (price === null) return Response.json({ error: 'Unknown furnishing' }, { status: 400 });

    // ── The owner whose belongings this piece joins ──
    const ownerType = payer_type === 'user' ? 'user' : 'character';
    const ownerId = ownerType === 'user' ? (payer_id || user.id) : payer_id;
    if (!ownerId) return Response.json({ error: 'A payer is required' }, { status: 400 });

    let ownerName = user.full_name || user.email;
    let character = null;
    if (ownerType === 'character') {
      character = await base44.asServiceRole.entities.Character.get(ownerId).catch(() => null);
      if (!character) return Response.json({ error: 'Character not found' }, { status: 404 });
      if (character.owner_email && character.owner_email !== user.email && user.role !== 'admin') {
        return Response.json({ error: 'Not your character' }, { status: 403 });
      }
      ownerName = character.name || character.display_name || ownerName;
    }

    // ── Existing belongings: a piece already owned is never bought twice ──
    const belongingRows = await base44.asServiceRole.entities.OwnerBelongings.filter(
      { owner_type: ownerType, owner_id: ownerId }, null, 1
    );
    const belongings = belongingRows[0] || null;
    const existing = (belongings?.furniture || []).find((f) => f.item_id === item_id && !f.stored);
    if (existing) {
      return Response.json({ success: true, already_owned: true, charged: 0, belonging: existing });
    }

    // ── Charge through the existing financial system ──
    let newBalance = null;
    if (ownerType === 'character') {
      const financials = await base44.asServiceRole.entities.CharacterFinancial.filter({ character_id: ownerId }, null, 1);
      const financial = financials[0];
      if (!financial) return Response.json({ error: 'This character has no financial record' }, { status: 400 });
      if ((financial.current_balance || 0) < price) {
        return Response.json({ error: 'Not enough money for this piece', balance: financial.current_balance, price }, { status: 400 });
      }
      newBalance = (financial.current_balance || 0) - price;
      await base44.asServiceRole.entities.FinancialTransaction.create({
        character_id: ownerId,
        character_name: financial.character_name || ownerName,
        owner_email: character?.owner_email || financial.owner_email || user.email,
        sender_id: ownerId,
        sender_type: 'character',
        sender_name: financial.character_name || ownerName,
        receiver_type: 'system',
        receiver_name: 'Furniture store',
        amount: price,
        direction: 'expense',
        transaction_type: 'purchase',
        description: `Furnishing purchased: ${item_id.split(':')[1].replace(/_/g, ' ')} (${style.replace(/_/g, ' ')})`,
        location_id: location_id || null,
        location_name: location_name || null,
        balance_after: newBalance,
        timestamp: new Date().toISOString(),
      });
      await base44.asServiceRole.entities.CharacterFinancial.update(financial.id, {
        current_balance: newBalance,
        total_expenses: (financial.total_expenses || 0) + price,
        last_updated: new Date().toISOString(),
      });
    } else {
      const settingsRows = await base44.asServiceRole.entities.UserSettings.filter({ owner_email: user.email }, null, 1);
      const settings = settingsRows[0];
      if (!settings) return Response.json({ error: 'No account settings record' }, { status: 400 });
      const balance = settings.user_balance ?? 0;
      if (balance < price) return Response.json({ error: 'Not enough money for this piece', balance, price }, { status: 400 });
      newBalance = balance - price;
      await base44.asServiceRole.entities.UserSettings.update(settings.id, { user_balance: newBalance });
      await base44.asServiceRole.entities.FinancialTransaction.create({
        character_id: 'user',
        character_name: ownerName,
        owner_email: user.email,
        sender_id: user.id,
        sender_type: 'user',
        sender_name: ownerName,
        receiver_type: 'system',
        receiver_name: 'Furniture store',
        amount: price,
        direction: 'expense',
        transaction_type: 'purchase',
        description: `Furnishing purchased: ${item_id.split(':')[1].replace(/_/g, ' ')} (${style.replace(/_/g, ' ')})`,
        location_id: location_id || null,
        location_name: location_name || null,
        balance_after: newBalance,
        timestamp: new Date().toISOString(),
      });
    }

    // ── The piece becomes part of the owner's existing belongings ──
    const belonging = {
      belonging_id: uuid(),
      item_id,
      item_type: type,
      name: `${style.replace(/_/g, ' ')} ${type.replace(/_/g, ' ')}`,
      color: color || null,
      price_paid: price,
      acquired_at: new Date().toISOString(),
      acquired_for_location_id: location_id || null,
      stored: false,
    };

    const furniture = [...(belongings?.furniture || []), belonging];
    if (belongings) {
      await base44.asServiceRole.entities.OwnerBelongings.update(belongings.id, { furniture, owner_name: ownerName });
    } else {
      await base44.asServiceRole.entities.OwnerBelongings.create({
        owner_type: ownerType,
        owner_id: ownerId,
        owner_email: user.email,
        owner_name: ownerName,
        furniture,
      });
    }

    return Response.json({
      success: true,
      charged: price,
      new_balance: newBalance,
      balance_belongs_to: ownerType === 'character' ? ownerId : user.email,
      belonging,
    });
  } catch (error) {
    console.error('[purchaseFurniture]', error);
    return Response.json({ error: error.message }, { status: 500 });
  }
});