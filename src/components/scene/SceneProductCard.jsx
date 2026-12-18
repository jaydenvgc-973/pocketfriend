import React, { useState, useEffect } from "react";
import { base44 } from "@/api/base44Client";
import { RefreshCw, Check, X, ShoppingBag, Shirt, PawPrint, Car } from "lucide-react";
import { pickMerchandise, PET_TYPE_OPTIONS } from "@/lib/venueMerchandise.js";
import { applySceneNeedEvent } from "@/lib/sceneNeedsEffects";
import { markPurchasedMeal } from "@/lib/sceneMealAvailability";

// A consumable offer that is a meal, in the categories a restaurant actually sells.
// Groceries are bought to keep — they never restore Hunger by being purchased.
const MEAL_CATEGORIES = new Set(["food", "meal", "drink", "beverage", "dessert", "coffee", "snack"]);
const GROCERY_CATEGORIES = new Set(["grocery", "groceries", "produce"]);

function isMealOffer(msg, location) {
  if (msg.purchase_type !== "consumable") return false;
  const category = String(msg.item_category || "").toLowerCase();
  if (GROCERY_CATEGORIES.has(category)) return false;
  if (MEAL_CATEGORIES.has(category)) return true;
  return String(location?.category || "") === "food_drink";
}

/** What kind of animal this offer is, in the existing pet-type wording. */
function speciesLabel(details) {
  const option = PET_TYPE_OPTIONS.find((o) => o.value === details?.species);
  return option ? option.label : (details?.breed || "Pet");
}

/**
 * SceneProductCard — venue-aware product card with:
 * 1. Item-specific AI-generated image (never scene/venue photo)
 * 2. Pass / Buy / Try On — trying on is free, buying goes through the purchase flow
 * 3. Show me something else — another item from the same shopping category
 * 4. Clothing → ProductPurchaseModal for closet save
 * 5. Consumable → direct deduction only after explicit Accept
 */
export default function SceneProductCard({
  msg,
  settings,
  location,
  currentUser,
  queryClient,
  base44: b44,
  setPendingPurchase,
  setMessages,
  // Try On runs through the existing top-Scenes image pathway, choosing WHO tries it on
  // from the people actually in this scene. It never charges and never touches a closet.
  onTryOn,
  // Play With and Test are the same kind of interaction for a live animal and a vehicle:
  // the existing top-Scenes image, the exact merchandise from this card, no charge.
  onPlayWith,
  onTestVehicle,
}) {
  const isPet = msg.item_category === "pet";
  const isVehicle = msg.item_category === "vehicle";
  const isProperty = isPet || isVehicle;
  // The image this card generated is kept on the message itself, so a re-render or a
  // remount reuses the exact image the user saw instead of generating a different one.
  const [itemImageUrl, setItemImageUrl] = useState(msg.item_image_url || null);
  const [isLoadingImage, setIsLoadingImage] = useState(!msg.item_image_url);
  const [status, setStatus] = useState("pending"); // pending | accepted | rejected

  // Build a focused product image prompt — item-specific, never scene/venue background.
  // item_category is the authoritative type set by the action and venue context.
  const buildItemPrompt = () => {
    const itemLabel = msg.item_label || "product";
    const category = msg.item_category;
    // What the shopper said they were looking for, kept with this card's own merchandise.
    const statedStyles = (msg.shopping_preferences?.categories || []).map((c) => String(c).replace(/_/g, " "));
    const statedNote = String(msg.shopping_preferences?.note || "").trim();
    const preference = [
      statedStyles.length > 0 ? `styled for ${statedStyles.join(", ")}` : null,
      statedNote ? `as described: ${statedNote}` : null,
    ].filter(Boolean).join(", ");
    const prefSuffix = preference ? `, ${preference}` : "";

    switch (category) {
      case "drink": {
        // Serve the item in the drinkware and setting its own name implies —
        // coffee in a mug, a shake in a tall glass, a cocktail in bar glassware.
        const l = itemLabel.toLowerCase();
        if (/coffee|espresso|latte|cappuccino|mocha|americano|macchiato|tea|chai|matcha|cocoa|hot chocolate/.test(l)) {
          return `Professional café beverage photography of a ${itemLabel}, served hot in a ceramic mug or cup on a café counter, close-up, clean background, high detail, no alcohol, not a cocktail, no food items`;
        }
        if (/milkshake|smoothie|juice|soda|cola|lemonade|water|iced/.test(l)) {
          return `Professional beverage photography of a ${itemLabel}, served in a tall glass with a straw, close-up, clean background, high detail, no alcohol, no food items`;
        }
        return `Professional bar photography of a ${itemLabel}, beautifully presented in a glass on a bar surface, close-up, clean background, high detail, no food items`;
      }
      case "food": {
        const f = itemLabel.toLowerCase();
        if (/buffet/.test(f)) {
          // Buffet format: one loaded plate from the spread, not a single à la carte dish.
          return `Professional food photography of a loaded buffet plate — rice, vegetables, crab legs, pizza, seafood, grilled chicken and pasta — warm buffet counter lighting, close-up, high detail, no drinks`;
        }
        if (msg.is_free) {
          return `Professional food photography of ${itemLabel}, served generously in a simple bowl or on a tray at a community meal service, warm natural light, close-up, high detail, no drinks`;
        }
        return `Professional food photography of ${itemLabel}, beautifully plated on a dish, restaurant quality, close-up, clean light background, high detail, no drinks`;
      }
      case "pet": {
        // The animal is shown as itself, in the enclosure its species actually lives in.
        const species = msg.item_details?.species;
        const setting = species === "fish"
          ? "inside a clean glass aquarium with water, gravel and plants"
          : species === "reptile"
            ? "inside a clean glass terrarium with substrate and a hide"
            : species === "bird"
              ? "perched inside a clean bird cage with perches"
              : "in a clean, well-lit pet store enclosure with bedding";
        return `Photorealistic photograph of a ${itemLabel} ${setting} at a pet store, the animal's breed, coloring and markings clearly visible, full body, sharp detail, no people`;
      }
      case "vehicle": {
        const d = msg.item_details || {};
        const kind = d.vehicle_type ? ` ${String(d.vehicle_type).replace(/_/g, " ")}` : "";
        return `Photorealistic automotive photograph of a ${itemLabel}, a ${d.exterior_color || ""}${kind} parked in a car dealership showroom, full-body exterior three-quarter view, the whole vehicle in frame, accurate body style and paint, interior visible through the glass${prefSuffix}, no people, no added text`;
      }
      case "clothing":
        // A complete outfit is photographed as a whole look; a single item on its own.
        if (msg.item_kind === "outfit") {
          return `Professional retail flat-lay photography of a complete ${itemLabel} outfit — every piece of the look laid out together on a clean light background, studio lighting, high detail, no people wearing it`;
        }
        return `Professional retail product photography of ${itemLabel}, isolated on clean white background, studio lighting, high detail, no people${prefSuffix}`;
      case "home_goods":
        return `Professional product photography of ${itemLabel}, clean white or light grey background, studio shot, sharp detail, no people`;
      case "hardware":
        return `Professional product photography of ${itemLabel}, isolated on clean background, hardware store presentation, sharp detail, no people`;
      case "grocery":
        return `Professional grocery product photography of ${itemLabel}, clean background, sharp detail, well-lit, no people`;
      case "pharmacy":
        return `Professional pharmacy product photography of ${itemLabel}, clean white background, clinical presentation, sharp detail, no people`;
      case "electronics":
        return `Professional electronics product photography of ${itemLabel}, isolated on clean dark or white background, tech product style, high detail, no people`;
      default: {
        // Infer from label
        const labelLower = itemLabel.toLowerCase();
        if (/\b(cocktail|drink|beer|wine|shot|mojito|margarita|vodka|rum|gin|whiskey|bourbon|lager|cider|champagne|prosecco|daiquiri|martini|latte|espresso|coffee)\b/i.test(labelLower)) {
          return `Professional bar or café photography of a ${itemLabel}, beautifully presented, close-up, clean background`;
        }
        if (/\b(shirt|jacket|pants|shoes|boots|bag|dress|coat|sneakers|hoodie|jeans)\b/i.test(labelLower)) {
          return `Professional retail product photography of ${itemLabel}, clean white background, studio lighting, high detail`;
        }
        if (/\b(drill|hammer|wrench|saw|screwdriver|paint|lumber|tool)\b/i.test(labelLower)) {
          return `Professional product photography of ${itemLabel}, hardware store presentation, clean background, sharp detail`;
        }
        return `Professional product photography of ${itemLabel}, clean background, studio lighting, sharp detail, no people`;
      }
    }
  };

  // Generate item-specific image on mount
  useEffect(() => {
    // Already generated for this card: keep it, never generate a second one.
    if (msg.item_image_url) {
      setItemImageUrl(msg.item_image_url);
      setIsLoadingImage(false);
      return;
    }
    let cancelled = false;
    setIsLoadingImage(true);
    base44.integrations.Core.GenerateImage({ prompt: buildItemPrompt() })
      .then(r => {
        if (cancelled) return;
        setItemImageUrl(r.url);
        // Stored on the message so the purchased entry carries this exact image.
        setMessages(prev => prev.map(m => m.id === msg.id ? { ...m, item_image_url: r.url } : m));
      })
      .catch(() => { if (!cancelled) setItemImageUrl(null); })
      .finally(() => { if (!cancelled) setIsLoadingImage(false); });
    return () => { cancelled = true; };
  }, [msg.id]); // only once per card

  // Wearable store merchandise can be tried on. Food, drink and non-wearable goods cannot.
  const canTryOn = msg.purchase_type === "purchase"
    && msg.item_category === "clothing"
    && msg.item_wearable !== false;

  const handleAccept = () => {
    if (status !== "pending") return;

    if (msg.purchase_type === "clothing" || msg.purchase_type === "purchase") {
      // A pet or a vehicle purchase can be cancelled, so its card stays usable until it is
      // actually bought — nothing is owned just because the modal was opened.
      if (!isProperty) setStatus("accepted");
      // Clothing/durable goods → ProductPurchaseModal (handles closet save + transaction authority)
      setPendingPurchase({
        price: msg.price,
        productId: msg.id,
        preview_image_url: itemImageUrl,
        item_label: msg.item_label,
        item_category: msg.item_category,
        item_wearable: msg.item_wearable,
        // A pet or a vehicle keeps its own established details into the purchase.
        item_details: msg.item_details || null,
        action_id: msg.id,
        purchase_type: msg.purchase_type,
        action_class: msg.action_class || 'purchase',
        purchase_source: msg.purchase_source || 'menu',
        item_kind: msg.item_kind || 'item',
        // The person who chose to shop is the payer offered first. It stays editable, and
        // the recipient is never derived from it.
        default_payer_id: msg.shopper_character_id || (msg.shopper_is_user ? "user" : null),
      });
    } else {
      // Consumable — route through transaction authority.
      // RULE: No direct UserSettings.update here. Balance changes must pass through executeSceneTransaction.
      const cost = msg.price;
      // The offer knows who is paying. A character buying their own food pays with their
      // own funds; the person clicking the card is not turned into the payer.
      const payerIsCharacter = msg.payer_type === 'character' && !!msg.payer_character_id;
      if (cost > 0) {
        base44.functions.invoke('executeSceneTransaction', {
          action_class: 'purchase',
          is_paid: true,
          cost,
          payer_type: payerIsCharacter ? 'character' : 'user',
          character_id: payerIsCharacter ? msg.payer_character_id : null,
          action_id: msg.id,
          purchase_source: msg.purchase_source || 'menu',
          action_label: msg.item_label,
          location_name: msg.locationName,
        }).then(() => {
          queryClient.invalidateQueries({ queryKey: ['userSettings'] });
          if (payerIsCharacter) queryClient.invalidateQueries({ queryKey: ['characters'] });
        }).catch(() => {});
      }

      // The meal that was just paid for is eaten. This is the same eating-event and Life
      // Needs pipeline a strip Eat activity and an eating narrative use — one hunger
      // writer, so the purchase and the eating that follows can never count twice.
      if (isMealOffer(msg, location)) {
        const eaterId = payerIsCharacter ? msg.payer_character_id : (msg.shopper_character_id || null);
        if (eaterId) {
          applySceneNeedEvent({
            person: { id: eaterId, name: msg.shopper_name || null },
            mealSize: "meal",
            action: { id: "eat", label: msg.item_label },
            locationName: msg.locationName || location?.name || null,
            queryClient,
            // This purchase IS the meal's identity: the Hunger benefit already credited here
            // is never credited again when the same food is eaten.
            mealEventId: msg.id,
          }).catch(() => {});
          // The food that was just paid for is waiting to be eaten. The contextual Eat
          // activity offers it without charging again, and clears it once it is eaten.
          markPurchasedMeal({
            characterId: eaterId,
            label: msg.item_label,
            locationName: msg.locationName || location?.name || null,
            mealEventId: msg.id,
          });
        }
      }
      setMessages(prev => prev.map(m =>
        m.id === msg.id ? { ...m, purchased: true } : m
      ));
    }
  };

  const handleReject = () => {
    setStatus("rejected");
    // Fade the card — no transaction, no save
    setMessages(prev => prev.map(m =>
      m.id === msg.id ? { ...m, rejected: true } : m
    ));
  };

  const handleAskAnother = () => {
    // Another offer from the SAME shopping category this card came from — never unrelated
    // merchandise, never a charge. The offer is made from the store's own merchandise.
    const families = msg.item_merchandise_families
      || (msg.item_merchandise ? [msg.item_merchandise] : null);
    const next = families ? pickMerchandise(families, msg.shopping_preferences) : null;
    if (next) {
      setMessages(prev => [
        ...prev.filter(m => m.id !== msg.id),
        {
          ...msg,
          id: `product_${Date.now()}`,
          item_image_url: null,
          item_label: next.label,
          item_category: next.category,
          item_wearable: next.wearable !== false,
          item_merchandise: next.family,
          item_merchandise_families: families,
          item_details: next.details || null,
          tried_on: false,
          timestamp: new Date().toISOString(),
        },
      ]);
      return;
    }
    // No known merchandise family: keep the established behaviour.
    setMessages(prev => prev.filter(m => m.id !== msg.id));
    setMessages(prev => [...prev, {
      id: `regen_${Date.now()}`,
      sender: "user",
      content: `Show me a different ${msg.item_label ? msg.item_label.toLowerCase() : "option"}.`,
      timestamp: new Date().toISOString(),
    }]);
  };

  // Rejected — visually faded, no interaction
  if (msg.rejected || status === "rejected") {
    return (
      <div className="flex flex-col items-center gap-1 p-2 rounded-2xl bg-card border border-border/30 max-w-[220px] opacity-40">
        <p className="text-xs text-muted-foreground line-through">{msg.item_label || "Item"}</p>
        <p className="text-[10px] text-muted-foreground">Rejected</p>
      </div>
    );
  }

  // Purchased state (consumable accepted)
  if (msg.purchased || status === "accepted" && msg.purchase_type !== "clothing") {
    return (
      <div className="flex flex-col items-center gap-2 p-3 rounded-2xl bg-card border-2 border-green-500/40 max-w-[220px] opacity-70">
        {itemImageUrl && (
          <div className="w-28 h-28 rounded-xl overflow-hidden">
            <img src={itemImageUrl} alt={msg.item_label} className="w-full h-full object-cover" />
          </div>
        )}
        <p className="text-xs font-semibold text-foreground">{msg.item_label || "Item"}</p>
        <p className="text-sm font-bold text-green-400">{msg.is_free ? "✓ Received · Free" : `✓ Purchased · $${msg.price}`}</p>
      </div>
    );
  }

  return (
    <div className="flex flex-col items-center gap-3 p-3 rounded-2xl bg-card border-2 border-primary/40 max-w-[220px] shadow-lg">
      {/* Item image — the authoritative reference for this merchandise */}
      <div className="w-32 h-32 rounded-xl bg-secondary flex items-center justify-center overflow-hidden relative">
        {isLoadingImage ? (
          <div className="flex flex-col items-center gap-1 text-muted-foreground">
            <RefreshCw className="w-5 h-5 animate-spin" />
            <span className="text-[10px]">Loading...</span>
          </div>
        ) : itemImageUrl ? (
          <img src={itemImageUrl} alt={msg.item_label || "Product"} className="w-full h-full object-cover" />
        ) : (
          <div className="flex flex-col items-center gap-1 text-muted-foreground">
            <ShoppingBag className="w-8 h-8" />
            <span className="text-[10px]">{msg.item_label || "Item"}</span>
          </div>
        )}
      </div>

      {/* Item info */}
      <div className="text-center">
        <p className="text-xs font-semibold text-foreground leading-tight">{msg.item_label || "Item"}</p>
        <p className="text-sm font-bold text-primary mt-0.5">{msg.is_free ? "Free" : `$${msg.price}`}</p>
        {isPet && (
          <p className="text-[10px] text-muted-foreground mt-0.5 leading-tight">
            {speciesLabel(msg.item_details)}
            {msg.item_details?.breed && msg.item_details.breed !== msg.item_label ? ` · ${msg.item_details.breed}` : ""}
          </p>
        )}
        {isVehicle && (
          <p className="text-[10px] text-muted-foreground mt-0.5 leading-tight">
            {[String(msg.item_details?.vehicle_type || "").replace(/_/g, " "), msg.item_details?.exterior_color, msg.item_details?.interior_color]
              .filter(Boolean).join(" · ")}
          </p>
        )}
        {(isPet || isVehicle) && msg.item_details?.description && (
          <p className="text-[10px] text-muted-foreground/80 italic mt-0.5 leading-tight">{msg.item_details.description}</p>
        )}
        {msg.locationName && (
          <p className="text-[10px] text-muted-foreground">{msg.locationName}</p>
        )}
      </div>

      {/* Review actions — Pass, Buy, and (for wearables) Try On */}
      <div className="flex gap-1.5 w-full">
        <button
          onClick={handleReject}
          className="flex-1 flex items-center justify-center gap-1 py-1.5 rounded-lg bg-secondary border border-border text-xs text-muted-foreground hover:bg-destructive/10 hover:text-destructive hover:border-destructive/30 transition-all"
        >
          <X className="w-3 h-3" /> Pass
        </button>
        <button
          onClick={handleAccept}
          disabled={isLoadingImage}
          className="flex-1 flex items-center justify-center gap-1 py-1.5 rounded-lg bg-primary text-primary-foreground text-xs font-medium hover:bg-primary/90 disabled:opacity-50 disabled:cursor-not-allowed transition-all"
        >
          <Check className="w-3 h-3" /> {msg.purchase_type === "clothing" || msg.purchase_type === "purchase" ? "Buy" : (msg.is_free ? "Take" : "Order")}
        </button>
        {canTryOn && (
          <button
            onClick={() => onTryOn?.(msg, itemImageUrl)}
            disabled={isLoadingImage || !itemImageUrl}
            title="Try it on — no charge"
            className="flex-1 flex items-center justify-center gap-1 py-1.5 rounded-lg bg-secondary border border-border text-xs text-foreground hover:bg-primary/10 hover:text-primary hover:border-primary/40 disabled:opacity-50 disabled:cursor-not-allowed transition-all"
          >
            <Shirt className="w-3 h-3" /> Try On
          </button>
        )}
        {isPet && (
          <button
            onClick={() => onPlayWith?.(msg, itemImageUrl)}
            disabled={isLoadingImage || !itemImageUrl}
            title="Play with this pet — no charge, nothing is bought"
            className="flex-1 flex items-center justify-center gap-1 py-1.5 rounded-lg bg-secondary border border-border text-xs text-foreground hover:bg-primary/10 hover:text-primary hover:border-primary/40 disabled:opacity-50 disabled:cursor-not-allowed transition-all"
          >
            <PawPrint className="w-3 h-3" /> Play With
          </button>
        )}
        {isVehicle && (
          <button
            onClick={() => onTestVehicle?.(msg, itemImageUrl)}
            disabled={isLoadingImage || !itemImageUrl}
            title="Sit in it and try it out — no charge, nothing is bought"
            className="flex-1 flex items-center justify-center gap-1 py-1.5 rounded-lg bg-secondary border border-border text-xs text-foreground hover:bg-primary/10 hover:text-primary hover:border-primary/40 disabled:opacity-50 disabled:cursor-not-allowed transition-all"
          >
            <Car className="w-3 h-3" /> Test
          </button>
        )}
      </div>

      {/* Ask for another */}
      <button
        onClick={handleAskAnother}
        className="w-full text-[10px] text-primary/70 hover:text-primary underline transition-colors"
      >
        Show me something else
      </button>
    </div>
  );
}