import { createClientFromRequest } from 'npm:@base44/sdk@0.8.54';

/**
 * generateBlendedAvatar
 *
 * The one generation pathway for a multi-photograph avatar, used by BOTH the account's own
 * avatar (Generate Avatar) and a character's Edit Photos → Generate Avatar. The percentages the
 * interfaces display are computed HERE, from the photographs actually being sent, so the number
 * on screen and the number governing generation can never disagree.
 *
 * Why the previous behaviour was wrong: the weighting only ever existed as prose inside a prompt
 * ("each image must contribute equally"), while the actual request handed the model a plain list
 * of reference photographs. An image model given several photographs picks one as the identity
 * anchor — usually the first — and borrows details from the rest, so the prose was decoration.
 * Worse, the character prompt literally said "match the person's exact appearance", which tells
 * the model to reproduce a single reference wholesale.
 *
 * What this does instead:
 *   - Computes one weight per contributing source at full precision (photographs + the typed
 *     appearance description, which keeps its established single equal slot).
 *   - States, beside every reference, the exact share of the physical identity it carries, and
 *     names the visible characteristics to be blended rather than copied.
 *   - Forbids any reference from being the primary identity, including by upload order, and
 *     refuses clothing, accessories, background or pose as substitute contributions.
 *   - Sends every selected photograph to a model that composes multiple references, so all of
 *     them reach the generation rather than being silently reduced to one.
 *
 * Honest limit: the gateway exposes no per-image numeric weight parameter. The weights are
 * therefore enforced as instruction attached to each reference in a multi-reference composition;
 * they cannot be expressed as a mathematical blend coefficient. A visual result is a coherent
 * blend of the references in the proportions described, not a measurable percentage of each face.
 */

const CHARACTERISTICS = [
  'facial structure',
  'face shape',
  'forehead',
  'hairline',
  'hair texture and appearance',
  'eyebrow shape and density',
  'eye shape and spacing',
  'nose shape and proportions',
  'cheekbones',
  'lip shape and fullness',
  'jawline',
  'chin',
  'complexion and skin tone',
  'facial hair',
  'body type',
  'physical build',
  'muscularity',
  'body proportions',
];

// Full precision, trimmed only of meaningless trailing zeros — never rounded to a whole number
// during generation. Display rounding stays in the interfaces, untouched.
const weightLabel = (share) => `${Number(share.toFixed(6))}%`;

// The image API accepts at most 10 reference photographs in one request (verified: 11 or more
// is refused outright, so a larger set produced no image at all). Ten is therefore the supported
// quantity, and a larger selection is blended from ten spread evenly across it — never the first
// ten — so no part of the selection is favoured by position.
const MAX_REFERENCES = 10;

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me().catch((e) => (e.status === 401 ? null : Promise.reject(e)));
    if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });

    const body = await req.json().catch(() => ({}));

    // Only the photographs currently selected for this request. A previously generated avatar is
    // never a source unless it was explicitly uploaded as a reference photograph.
    const selected = (Array.isArray(body.reference_image_urls) ? body.reference_image_urls : [])
      .filter((url) => typeof url === 'string' && url.trim().length > 0);

    // Ten photographs are spread evenly across the whole selection, so the blend still draws on
    // the entire set instead of collapsing onto its first or last entries.
    const references = selected.length > MAX_REFERENCES
      ? Array.from({ length: MAX_REFERENCES }, (_, i) => selected[Math.round((i * (selected.length - 1)) / (MAX_REFERENCES - 1))])
      : selected;

    const description = String(body.description_text || '').trim();
    const descriptor = String(body.descriptor || '').trim() || 'this person';

    const imageCount = references.length;
    const hasText = description.length > 0;
    const totalSources = imageCount + (hasText ? 1 : 0);

    if (totalSources === 0) {
      return Response.json({ error: 'Upload at least one photograph or add an appearance description.' }, { status: 400 });
    }

    // One equal share per contributing source, at full precision.
    const share = 100 / totalSources;
    const images = references.map((url, index) => ({
      index: index + 1,
      url,
      share,
      label: weightLabel(share),
    }));

    const lines: string[] = [];

    lines.push(`Realistic portrait photograph of ${descriptor}.`);
    lines.push('');

    if (totalSources === 1 && imageCount === 1) {
      lines.push('ONE REFERENCE PHOTOGRAPH — 100% of the physical identity.');
      lines.push('Use this photograph as the sole source of truth for the person\'s physical appearance: build, facial structure, hair, skin tone and every visible physical characteristic.');
    } else {
      if (imageCount === 0) {
        lines.push('ONE PERSON, FROM THE TYPED APPEARANCE DESCRIPTION (100% of the physical identity).');
        lines.push(`TYPED APPEARANCE DESCRIPTION: ${description}`);
      } else {
        lines.push(`ONE NEWLY SYNTHESIZED PERSON — ${totalSources} contributing source${totalSources === 1 ? '' : 's'}, not ${totalSources === 1 ? 'a template' : 'templates'}.`);
        lines.push('');
        lines.push('CONTRIBUTION WEIGHTS (each source\'s share of the resulting physical identity):');
        images.forEach((image) => {
          lines.push(`  Reference photograph ${image.index} — ${image.label} of the physical identity.`);
        });
        if (hasText) {
          lines.push(`  Typed appearance description — ${weightLabel(share)} of the physical identity.`);
        }
        lines.push('');
        lines.push(`Build ONE coherent, anatomically consistent person whose ${CHARACTERISTICS.join(', ')} are a weighted blend of every source above. The result is a new individual, not a copy of any single photograph.`);
        lines.push('');
        lines.push('HOW THE SOURCES ARE BLENDED:');
        lines.push('- Every source contributes in proportion to the weight stated beside it. No source is optional and none is decorative.');
        lines.push('- No photograph is the primary identity. Do not reproduce any single reference wholesale, and do not let one reference supply the face while the others only supply secondary details.');
        lines.push('- Upload order means nothing. Reference photograph 1 has exactly the same standing as the last one; do not favour the first, the last or any position in the list.');
        lines.push('- A photograph showing mainly the face contributes its visible facial characteristics. A photograph showing face and body contributes both its facial and its physical characteristics.');
        lines.push('- When sources disagree about one characteristic, blend that characteristic in the stated proportions rather than taking one source\'s version outright.');
        lines.push('- Never invent physical detail for anything obscured, cropped or unavailable in a source.');
        lines.push('- Clothing, accessories, hairstyle styling, jewellery, background and pose are NOT identity contributions. They must never stand in for a physical characteristic, and the result must not be dressed as any one reference.');
        if (hasText) {
          lines.push('');
          lines.push(`TYPED APPEARANCE DESCRIPTION (${weightLabel(share)} of the physical identity): ${description}`);
        }
      }
    }

    lines.push('');
    // ── WHAT AN AVATAR IS ────────────────────────────────────────────────────
    // The default purpose of this image is a clear, identifiable portrait of one individual.
    // Background crowds and unrequested handheld objects were being added automatically, which
    // made the portrait unreadable, so the default is now explicit. It is a default only: an
    // explicit instruction in the typed description still wins.
    lines.push('COMPOSITION — this is a portrait of one person, not a scene:');
    lines.push('- The subject is the ONLY person in the image. No pedestrians, strangers, crowds, bystanders, companions or background figures.');
    lines.push('- The subject\'s hands are empty. Do not place a coffee cup, drink, phone or any other object in their hands.');
    lines.push('- Do not default to a crowded café, a busy sidewalk, a street or a public interior. Use a simple, natural, well-lit background appropriate to this person, varied naturally from one generation to the next.');
    lines.push('- The face and physical build stay clearly visible, with a natural expression and natural posture. The subject is the primary visual focus.');
    lines.push('- People, drinks or objects that merely happen to appear in a reference photograph are NOT part of the identity. Never reproduce them.');
    if (hasText) {
      lines.push(`- The one exception is the typed appearance description: where it explicitly asks for a prop, a drink, a particular setting or another person, that request is honored exactly.`);
    }

    lines.push('');
    lines.push('STYLE: Photorealistic, natural lighting, authentic skin texture and real human proportions. This must read as a real photograph of one person — not an illustration, painting, digital render, anime or 3D render.');
    lines.push('FRAMING: A single person, head and shoulders, centred, facing the camera.');

    const prompt = lines.join('\n');

    const { baseURL, token, headers } = base44.asServiceRole.aiGateway.connection();
    const request = {
      model: 'automatic',
      prompt,
      n: 1,
      response_format: 'url',
      aspect_ratio: '1:1',
      // A description-only avatar sends no photographs at all rather than an empty list.
      ...(references.length ? { reference_image_urls: references } : {}),
      ...(body.dry_run === true ? { dry_run: true } : {}),
    };

    const response = await fetch(`${baseURL}/images/generations`, {
      method: 'POST',
      headers: { ...headers, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(request),
    });
    const payload = await response.json().catch(() => null);

    if (!response.ok) {
      const message = payload?.error?.message || payload?.detail || 'The avatar could not be generated.';
      // A refused request keeps its own reason and its own status, so the interface can show what
      // actually went wrong instead of a bare "failed".
      return Response.json({ error: message }, { status: response.status >= 400 && response.status < 500 ? 400 : 502 });
    }

    // What actually governed this generation: how many photographs were selected, how many were
    // blended, and the weight each one carried.
    const selection = {
      references_selected: selected.length,
      references_sent: references.length,
      references_omitted: selected.length - references.length,
      max_references: MAX_REFERENCES,
      weights: images.map((image) => ({ index: image.index, weight: image.label })),
      description_weight: hasText ? weightLabel(share) : null,
    };

    if (body.dry_run === true) {
      return Response.json({
        dry_run: true,
        prompt,
        credits: payload?.usage?.base44_credits ?? null,
        ...selection,
      });
    }

    const url = payload?.data?.[0]?.url || null;
    if (!url) {
      return Response.json({ error: 'The avatar could not be generated.' }, { status: 502 });
    }

    return Response.json({
      url,
      prompt,
      // What actually governed this generation, so the interfaces can show it truthfully.
      ...selection,
    });
  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
});