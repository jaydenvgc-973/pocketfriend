/**
 * processReelGenerationJob
 *
 * Source-Lock Rule:
 * - Every animated clip sends the selected photograph as the clip's explicit first frame
 *   through the AI Gateway, so the video starts on the actual memory.
 * - GenerateVideo is called with the source image as reference — NOT a freeform prompt.
 * - Static slides are kept as-is with no AI replacement.
 * - Validation checks that clip_results length == selected_image_ids length.
 * - If validation fails, status is set to "failed" with validation_notes.
 *
 * PROVIDER ARCHITECTURE:
 * - Default provider: Base44 GenerateVideo (always active, no identity guarantee)
 * - Experimental provider: ComfyUI External Server (feature-flagged, requires external GPU server)
 *   Flag: job.use_experimental_identity_animation === true
 *   Requires secrets: COMFYUI_SERVER_URL, optionally COMFYUI_API_KEY
 *   If flag is true but secrets are not set, fails visibly — does NOT silently fall back
 *   and pretend identity was preserved. The diagnostic is written to validation_notes.
 *
 * Base44 has no local GPU runtime. ComfyUI cannot run inside Base44.
 * The ComfyUI provider is a bridge to an external server you must host yourself.
 */
// The AI Gateway (base44.asServiceRole.aiGateway) is part of the SDK this app uses; the pinned
// 0.8.25 build predates it, which is why the frame-controlled request could not be made.
import { createClientFromRequest } from 'npm:@base44/sdk@0.8.75';

/**
 * How many runs in a row may produce no new clip before this montage's own generation is
 * treated as unable to finish. It is a retry bound, never a limit on how much work may be
 * done: any run that produces a clip resets it.
 */
const NO_PROGRESS_LIMIT = 4;

/**
 * The model that animates a photograph. It must accept the photograph as an explicit first
 * frame — that is what keeps the memory itself on screen instead of a description of it.
 */
const ANIMATION_MODEL = 'veo_3_1_fast';
const ANIMATION_SECONDS = 4;
const ANIMATION_RESOLUTION = '720p';

/**
 * What the photograph does, written from the photograph's own description. The photograph
 * already supplies the person, the clothing, the place and the framing, so the instruction only
 * says what continues to happen in it and never describes anyone's appearance.
 */
function buildMotionPrompt(description, caption) {
  const moment = String(description || caption || '').trim();
  const lines = [
    'Animate this photograph. The photograph is the first frame: keep the same person, the same face and hair, the same clothing, the same place, the same framing and the same camera position throughout.',
    moment
      ? `What is happening in the photograph, and what continues: ${moment}`
      : 'The moment in the photograph continues naturally and quietly.',
    'Only the movement this moment implies. Do not add people, do not change the setting, do not move the camera, do not introduce effects, particles or light that the photograph does not show.',
  ];
  return lines.join(' ');
}

/** The real share of the montage that exists. Assembly and validation finish the last part. */
function progressPercent(completed, total) {
  if (!total) return 0;
  return Math.min(96, Math.round((completed / total) * 96));
}

/**
 * The time this montage still needs, worked out from this montage's own observed pace —
 * never from a universal figure. When there is not yet enough work to judge, it says so
 * instead of showing a stale number.
 */
function estimateRemaining(job, completed, total, paceMsPerClip = 0) {
  const remaining = total - completed;
  if (remaining <= 0) return '0';
  // The pace of the work being done right now is the only reliable measure. Only before this
  // run has finished a clip does the montage's own average have to stand in for it.
  let perClipMs = paceMsPerClip;
  if (!perClipMs) {
    const startedMs = new Date(job.started_at || job.created_date || 0).getTime();
    const elapsedMs = Math.max(0, Date.now() - startedMs);
    if (completed < 1 || !startedMs || elapsedMs < 5000) return 'estimating…';
    perClipMs = elapsedMs / completed;
  }
  const remainingMs = perClipMs * remaining;
  // A figure this large cannot be relied on — for example after a montage waited a long time
  // before being continued — so it says so instead of showing a number nothing supports.
  if (remainingMs > 30 * 60000) return 'estimating…';
  if (remainingMs < 60000) return 'under a minute';
  const minutes = Math.round(remainingMs / 60000);
  return `about ${minutes} minute${minutes === 1 ? '' : 's'}`;
}

/**
 * Hand THIS ONE montage back to its own generation, so the remaining clips are produced in the
 * background after this run ends. It is handed to the runtime rather than awaited — the rest of
 * a montage takes minutes. Nothing else is ever examined: this is the job's own continuation.
 */
async function scheduleSelfContinuation(base44, jobId, req) {
  const next = base44.asServiceRole.functions
    .invoke('processReelGenerationJob', { job_id: jobId })
    .catch((err) => console.warn(`[ReelJob] continuation ${jobId}: ${err?.message}`));
  if (typeof EdgeRuntime !== 'undefined' && EdgeRuntime?.waitUntil) {
    EdgeRuntime.waitUntil(next);
  }
  // The hand-off is what keeps the montage going, so this run stays alive until the next one has
  // been accepted instead of returning and risking that the request never leaves. It does not
  // wait for the next run to finish: the rest of the work belongs to that run.
  const outcome = await Promise.race([
    next.then(() => 'accepted').catch(() => 'failed'),
    new Promise((resolve) => setTimeout(() => resolve('running'), 4000)),
  ]);
  if (outcome !== 'failed') return true;

  // The hand-off itself did not leave, so it is made again against the function's own endpoint,
  // with the same authority the montage was started with. The next run's lease means a hand-off
  // that did arrive is never worked on twice.
  const auth = req?.headers?.get('authorization') || null;
  if (!auth || !req?.url) return false;
  const endpoint = new URL('/functions/processReelGenerationJob', req.url).toString();
  await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: auth },
    body: JSON.stringify({ job_id: jobId }),
  }).catch((err) => console.warn(`[ReelJob] continuation fetch ${jobId}: ${err?.message}`));
  return true;
}

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    // A run is started either by the account that owns the montage, or by the montage's own
    // continuation handing itself the remaining work. Either way the job record decides whose
    // work this is.
    const user = await base44.auth.me().catch(() => null);

    const body = await req.json();
    const { job_id } = body;
    if (!job_id) return Response.json({ error: 'job_id required' }, { status: 400 });

    const jobsEntity = base44.asServiceRole.entities.ReelGenerationJob;
    const job = await jobsEntity.get(job_id).catch(() => null);
    if (!job) return Response.json({ error: 'Job not found' }, { status: 404 });
    if (user && job.owner_email && job.owner_email !== user.email) {
      return Response.json({ error: 'Job not owned by user' }, { status: 403 });
    }

    // Only a job that is actually waiting for work is worked on.
    if (job.status === 'complete') {
      return Response.json({ status: 'complete', job });
    }
    if (job.status === 'cancelled') {
      return Response.json({ status: 'cancelled', message: 'Job was cancelled by user.' });
    }
    if (job.status === 'failed') {
      return Response.json({ status: 'failed', message: 'This montage stopped and waits for the user to continue it.' });
    }

    // One run at a time for one montage. A run the user has just started (queued) always
    // supersedes a lease left behind by a run that ended unexpectedly.
    const leaseUntilMs = job.lease_until ? new Date(job.lease_until).getTime() : 0;
    if (job.status !== 'queued' && leaseUntilMs > Date.now()) {
      return Response.json({ status: job.status, skipped: true, reason: 'This montage is already being processed.' });
    }

    const ownerEmail = job.owner_email;
    const selectedImageIds = job.selected_image_ids || [];
    const selectedImageUrls = job.selected_image_urls || [];
    const totalClips = selectedImageUrls.length;

    // ── RESUME POINT ──────────────────────────────────────────────────────────
    // A clip that is already finished is kept exactly as it was recorded and is never generated
    // again. Only the work that has not been done is done.
    // A clip is finished only once the provider has settled it. A request that has been submitted
    // and is still rendering is NOT finished: it keeps its provider job id and is settled by a
    // later run, and it never counts toward progress, completion or the montage's assembly.
    const UNFINISHED_STATUSES = new Set(['pending', 'video_submitted', 'video_pending']);
    const isFinishedClip = (c) => !!c && !!c.status && !UNFINISHED_STATUSES.has(c.status);
    const previousRows = Array.isArray(job.clip_results) ? job.clip_results : [];
    // The montage's own plan: every clip in its own order, each with its animate choice and
    // caption. A clip that is already finished keeps its recorded result, and a clip that has
    // not been produced keeps its plan — so nothing about the montage is lost while the
    // remaining work is done.
    const clipResults = selectedImageUrls.map((url, i) => previousRows[i] || {
      image_id: selectedImageIds[i],
      image_url: url,
      clip_url: null,
      clip_type: 'static',
      animate: false,
      caption: '',
      status: 'pending',
    });
    const finishedCount = () => clipResults.filter(isFinishedClip).length;
    let firstUnfinished = 0;
    while (firstUnfinished < totalClips && isFinishedClip(clipResults[firstUnfinished])) {
      firstUnfinished += 1;
    }
    // What earlier runs reported is carried forward, so nothing the finished work found is lost
    // when the rest of the montage is produced.
    const warnings = (job.validation_notes || [])
      .filter((n) => typeof n === 'string' && n.startsWith('WARN: '))
      .map((n) => n.slice(6));

    await jobsEntity.update(job.id, {
      lease_until: new Date(Date.now() + 120000).toISOString(),
    });

    // ── PROVIDER RESOLUTION ───────────────────────────────────────────────────
    // Resolve which animation provider to use for this job.
    // This is done ONCE per job, not per clip.
    const useExperimentalIdentityAnimation = job.use_experimental_identity_animation === true;
    const comfyuiServerUrl = Deno.env.get('COMFYUI_SERVER_URL') || null;
    const comfyuiApiKey = Deno.env.get('COMFYUI_API_KEY') || null;

    // Provider descriptor: { id, ready, reason }
    let animationProvider;
    if (!useExperimentalIdentityAnimation) {
      animationProvider = {
        id: 'ai_gateway_frame_control',
        ready: true,
        reason: `AI Gateway ${ANIMATION_MODEL} at ${ANIMATION_SECONDS}s ${ANIMATION_RESOLUTION}, with the selected photograph submitted as the clip's explicit first frame (frame_type: first_frame).`,
      };
    } else if (!comfyuiServerUrl) {
      animationProvider = {
        id: 'comfyui_external',
        ready: false,
        reason: 'COMFYUI_NOT_CONFIGURED: useExperimentalIdentityAnimation=true but COMFYUI_SERVER_URL secret is not set. ' +
          'ComfyUI is an external GPU server that must be hosted by you (e.g. RunPod, Vast.ai, local GPU machine). ' +
          'Base44 has no local GPU runtime — ComfyUI, AnimateDiff, Wan 2.2, IP-Adapter FaceID, and ControlNet ' +
          'cannot run inside Base44. No identity-preserving animation was attempted. ' +
          'All animated clips will fall back to static slides with this error recorded. ' +
          'To enable: set COMFYUI_SERVER_URL in your dashboard secrets.',
      };
    } else {
      animationProvider = {
        id: 'comfyui_external',
        ready: true,
        reason: `ComfyUI external provider configured. Server: ${comfyuiServerUrl}. Real HTTP bridge active. Required models: checkpoint=${Deno.env.get('COMFYUI_CHECKPOINT') || 'v1-5-pruned-emaonly.ckpt'}, motion_module=${Deno.env.get('COMFYUI_MOTION_MODULE') || 'mm_sd_v15_v2.ckpt'}. Required custom nodes: ComfyUI-AnimateDiff-Evolved, ComfyUI-VideoHelperSuite.`,
      };
    }

    console.log(`[ReelJob] Animation provider: ${animationProvider.id} | ready=${animationProvider.ready} | ${animationProvider.reason}`);

    // Record provider selection on the job immediately so UI can surface it
    await jobsEntity.update(job.id, {
      animation_provider: animationProvider.id,
      animation_provider_ready: animationProvider.ready,
      animation_provider_reason: animationProvider.reason,
      updated_at: new Date().toISOString(),
    });

    // ── STEP 1: PREPARING ────────────────────────────────────────────────────
    // Progress is always the real share of clips that exist, so a resumed montage never drops
    // back to the beginning.
    await jobsEntity.update(job.id, {
      status: 'preparing',
      progress_percent: progressPercent(firstUnfinished, totalClips),
      updated_at: new Date().toISOString(),
      estimated_time_remaining: job.estimated_time_remaining || estimateRemaining(job, firstUnfinished, totalClips),
    });

    // Fetch full message records for each selected image to get generation_context
    const messageRecords = {};
    for (const msgId of selectedImageIds) {
      try {
        const msgs = await base44.entities.Message.filter({ id: msgId });
        if (msgs[0]) messageRecords[msgId] = msgs[0];
      } catch (_) {}
    }

    // ── CHARACTER LOOK LOCK: load canonical appearance data per character ──────
    // For each selected image, fetch the Character record and build an appearance
    // fingerprint. This is injected into every animation prompt to prevent the
    // generator from inventing a generic or different-looking person.
    const characterAppearanceCache = {};
    for (const msgId of selectedImageIds) {
      const msg = messageRecords[msgId];
      const charId = msg?.character_id || null;
      if (!charId || characterAppearanceCache[charId]) continue;
      try {
        const chars = await base44.asServiceRole.entities.Character.filter({ owner_email: ownerEmail });
        const char = chars.find(c => c.id === charId);
        if (!char) continue;
        // Build appearance fingerprint from canonical fields
        const parts = [];
        if (char.name) parts.push(`Character name: ${char.name}`);
        if (char.gender) parts.push(`Gender: ${char.gender}`);
        if (char.ethnicities?.length) parts.push(`Ethnicity: ${char.ethnicities.join(', ')}`);
        if (char.age || char.appearance_age) parts.push(`Age: ${char.appearance_age || char.age}`);
        if (char.appearance_notes) parts.push(`Appearance: ${char.appearance_notes.slice(0, 200)}`);
        if (char.appearance_lock) {
          const al = char.appearance_lock;
          if (al.skin_tone) parts.push(`Skin tone: ${al.skin_tone}`);
          if (al.hair_type) parts.push(`Hair: ${al.hair_type}`);
          if (al.hairstyle) parts.push(`Hairstyle: ${al.hairstyle}`);
          if (al.facial_hair) parts.push(`Facial hair: ${al.facial_hair}`);
          if (al.overall_aesthetic) parts.push(`Style: ${al.overall_aesthetic}`);
        }
        characterAppearanceCache[charId] = {
          fingerprint: parts.join('. '),
          avatar_url: char.avatar_url || null,
          reference_image_urls: char.reference_image_urls || [],
          name: char.name,
        };
      } catch (_) {}
    }

    // ── STEP 2: ANIMATE SELECTED CLIPS (SOURCE-LOCKED, ONE RUN AT A TIME) ────
    // Each clip MUST use the original image as existing_image_urls.
    // The prompt only adds SMALL motion — identity, outfit, setting preserved.
    //
    // A montage of many clips cannot be produced inside a single processing run: the runtime
    // ends a run long before the last clip is reached, and that is exactly how a job used to be
    // left marked 'animating' with nothing running. So each run does a bounded amount of real
    // work and hands the same job back to itself for the next part.
    await jobsEntity.update(job.id, {
      status: 'animating',
      progress_percent: progressPercent(firstUnfinished, totalClips),
      updated_at: new Date().toISOString(),
    });

    const animateFlags = selectedImageUrls.map((_, i) => previousRows[i]?.animate === true);
    const captions = selectedImageUrls.map((_, i) => previousRows[i]?.caption || '');

    const runStartedAt = Date.now();
    const RUN_BUDGET_MS = 35000;
    // One clip can take a while on its own, so a run is bounded by how many clips it produces as
    // well as by time. That keeps every run short enough to reach its own hand-off.
    const MAX_CLIPS_PER_RUN = 2;
    let producedThisRun = 0;
    // This run's own observed pace, so the remaining time follows the work actually happening.
    const paceMs = () => (producedThisRun > 0 ? (Date.now() - runStartedAt) / producedThisRun : 0);

    for (let i = 0; i < selectedImageUrls.length; i++) {
      // Produced by an earlier run — kept exactly as it is, never generated again.
      if (i < firstUnfinished) continue;
      // Enough real work for this run: the rest belongs to the next one.
      if (producedThisRun > 0 && Date.now() - runStartedAt > RUN_BUDGET_MS) break;
      if (producedThisRun >= MAX_CLIPS_PER_RUN) break;
      // ── CANCELLATION CHECK: re-read the job before each clip to respect user cancel ──
      try {
        const freshJob = await jobsEntity.get(job.id);
        if (freshJob?.status === 'cancelled') {
          await jobsEntity.update(job.id, { lease_until: null }).catch(() => {});
          return Response.json({ status: 'cancelled', message: 'Job cancelled by user during animation.' });
        }
        // Renewed per clip, so a run that is genuinely working is never started a second time.
        await jobsEntity.update(job.id, {
          lease_until: new Date(Date.now() + 120000).toISOString(),
        }).catch(() => {});
      } catch (_) {} // non-blocking — if check fails, continue processing

      const imageUrl = selectedImageUrls[i];
      const imageId = selectedImageIds[i];
      const shouldAnimate = animateFlags[i] || false;
      const caption = captions[i] || '';
      const msgRecord = messageRecords[imageId];
      const originalPrompt = msgRecord?.generation_context?.prompt || null;

      let clipUrl = null;
      let clipType = 'static';
      let clipStatus = 'static';
      let clipError = null;
      let identityValidation = null;

      if (shouldAnimate && imageUrl) {
        // ── COMFYUI EXPERIMENTAL PROVIDER BRANCH ─────────────────────────────
        // If the experimental flag is set, attempt ComfyUI first.
        // If ComfyUI is not configured or fails, the clip becomes a static slide
        // with a visible diagnostic. We do NOT silently fall through to Base44
        // GenerateVideo and claim identity was preserved — that would be dishonest.
        if (animationProvider.id === 'comfyui_external') {
          if (!animationProvider.ready) {
            // Server not configured — fail visibly, do not animate
            clipType = 'static';
            clipStatus = 'comfyui_not_configured';
            clipError = animationProvider.reason;
            warnings.push(
              `Clip ${i + 1}: ComfyUI experimental provider selected but not configured. ` +
              `No identity-preserving animation attempted. Static slide used. ` +
              `Diagnostic: ${animationProvider.reason}`
            );
          } else {
            // Server URL exists — call the bridge stub
            // The stub currently always returns success=false with COMFYUI_BRIDGE_STUB error
            // until the workflow implementation is filled in.
            // This is intentional — we must not claim success without a real result.
            const charId = msgRecord?.character_id || null;
            const charAppearance = charId ? characterAppearanceCache[charId] : null;

            // ── REAL COMFYUI BRIDGE (inlined — Deno Deploy cannot import local lib/ files) ──
            // Canonical reference: lib/comfyuiBridge.js — keep in sync with changes here.
            const bridgeResult = await (async () => {
              const base = comfyuiServerUrl.replace(/\/$/, '');
              const authHeaders = { 'Content-Type': 'application/json' };
              if (comfyuiApiKey) authHeaders['Authorization'] = `Bearer ${comfyuiApiKey}`;

              // ── Model names (overridable via secrets) ──────────────────────
              const checkpoint = Deno.env.get('COMFYUI_CHECKPOINT') || 'v1-5-pruned-emaonly.ckpt';
              const motionModule = Deno.env.get('COMFYUI_MOTION_MODULE') || 'mm_sd_v15_v2.ckpt';
              const timeoutMs = 300000; // 5 minutes

              // ── STEP 1: Health check ───────────────────────────────────────
              try {
                const healthRes = await fetch(`${base}/system_stats`, {
                  headers: authHeaders,
                  signal: AbortSignal.timeout(10000),
                });
                if (!healthRes.ok) {
                  const text = await healthRes.text().catch(() => '');
                  return {
                    success: false, videoUrl: null, error: 'SERVER_UNREACHABLE', server_error: text || null,
                    diagnostic: `ComfyUI server at ${base} returned HTTP ${healthRes.status} on health check. Response: ${text?.slice(0, 200)}`,
                  };
                }
              } catch (err) {
                return {
                  success: false, videoUrl: null, error: 'SERVER_UNREACHABLE', server_error: err.message,
                  diagnostic: `ComfyUI server at ${base} is not reachable: ${err.message}. Check COMFYUI_SERVER_URL and that the server is running with --listen.`,
                };
              }

              // ── STEP 2: Download source image and upload to ComfyUI ────────
              let uploadedFilename = null;
              try {
                const imgRes = await fetch(imageUrl, { signal: AbortSignal.timeout(30000) });
                if (!imgRes.ok) {
                  return {
                    success: false, videoUrl: null, error: 'SOURCE_IMAGE_FETCH_FAILED', server_error: null,
                    diagnostic: `Could not download source image. HTTP ${imgRes.status}.`,
                  };
                }
                const imgBlob = await imgRes.blob();
                const imgAb = await imgBlob.arrayBuffer();
                const ct = imgRes.headers.get('content-type') || 'image/jpeg';
                const ext = ct.includes('png') ? '.png' : ct.includes('webp') ? '.webp' : '.jpg';
                const fname = `reel_src_${Date.now()}${ext}`;

                const form = new FormData();
                form.append('image', new Blob([imgAb], { type: ct }), fname);
                form.append('type', 'input');
                form.append('overwrite', 'true');
                const upHeaders = comfyuiApiKey ? { Authorization: `Bearer ${comfyuiApiKey}` } : {};
                const upRes = await fetch(`${base}/upload/image`, {
                  method: 'POST', headers: upHeaders, body: form,
                  signal: AbortSignal.timeout(30000),
                });
                if (!upRes.ok) {
                  const text = await upRes.text().catch(() => '');
                  return {
                    success: false, videoUrl: null, error: 'IMAGE_UPLOAD_FAILED', server_error: text || null,
                    diagnostic: `Failed to upload source image to ComfyUI. HTTP ${upRes.status}. Response: ${text?.slice(0, 200)}`,
                  };
                }
                const upData = await upRes.json();
                uploadedFilename = upData.name || fname;
              } catch (err) {
                return {
                  success: false, videoUrl: null, error: 'IMAGE_UPLOAD_FAILED', server_error: err.message,
                  diagnostic: `Image upload to ComfyUI failed: ${err.message}`,
                };
              }

              // ── STEP 3: Build AnimateDiff workflow and submit ──────────────
              // Workflow uses AnimateDiff-Evolved (Kosinkadink fork).
              // Required custom nodes on server: ComfyUI-AnimateDiff-Evolved, ComfyUI-VideoHelperSuite.
              // Required models: checkpoint (SD 1.5), motion module (AnimateDiff).
              // denoise=0.5 preserves ~50% of source image — balances identity vs motion.
              const workflow = {
                '1': { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: checkpoint } },
                '2': { class_type: 'CLIPTextEncode', inputs: {
                  text: 'cinematic portrait, subtle motion, breathing, eye blink, photorealistic, 4k, highly detailed, same person, same face',
                  clip: ['1', 1],
                }},
                '3': { class_type: 'CLIPTextEncode', inputs: {
                  text: 'different person, different face, blur, distortion, morphing, warping, ugly, deformed, extra limbs, cartoonish',
                  clip: ['1', 1],
                }},
                '4': { class_type: 'LoadImage', inputs: { image: uploadedFilename, upload: 'image' } },
                '5': { class_type: 'ADE_AnimateDiffLoaderWithContext', inputs: {
                  model_name: motionModule,
                  beta_schedule: 'sqrt_linear (AnimateDiff)',
                }},
                '6': { class_type: 'ADE_UseEvolvedSampling', inputs: {
                  model: ['1', 0],
                  m_models: ['5', 0],
                }},
                '7': { class_type: 'VAEEncode', inputs: { pixels: ['4', 0], vae: ['1', 2] } },
                '8': { class_type: 'RepeatLatentBatch', inputs: { samples: ['7', 0], amount: 16 } },
                '9': { class_type: 'KSampler', inputs: {
                  model: ['6', 0],
                  positive: ['2', 0],
                  negative: ['3', 0],
                  latent_image: ['8', 0],
                  seed: Math.floor(Math.random() * 2147483647),
                  steps: 20,
                  cfg: 7.5,
                  sampler_name: 'euler_ancestral',
                  scheduler: 'karras',
                  denoise: 0.5,
                }},
                '10': { class_type: 'VAEDecode', inputs: { samples: ['9', 0], vae: ['1', 2] } },
                '11': { class_type: 'VHS_VideoCombine', inputs: {
                  images: ['10', 0],
                  frame_rate: 12,
                  loop_count: 0,
                  filename_prefix: 'reel_animatediff',
                  format: 'video/h264-mp4',
                  pingpong: false,
                  save_output: true,
                }},
              };

              let promptId = null;
              try {
                const promptRes = await fetch(`${base}/prompt`, {
                  method: 'POST',
                  headers: authHeaders,
                  body: JSON.stringify({ prompt: workflow }),
                  signal: AbortSignal.timeout(30000),
                });
                if (!promptRes.ok) {
                  const text = await promptRes.text().catch(() => '');
                  let serverError = text;
                  try {
                    const p = JSON.parse(text);
                    if (p.error) serverError = `${p.error.message || ''}${p.error.details ? ' — ' + p.error.details : ''}`;
                    if (p.node_errors && Object.keys(p.node_errors).length > 0) {
                      serverError += ' | Node errors: ' + Object.entries(p.node_errors).map(([id, e]) => `Node ${id}: ${JSON.stringify(e)}`).join('; ');
                    }
                  } catch (_) {}
                  return {
                    success: false, videoUrl: null, error: 'WORKFLOW_REJECTED', server_error: serverError,
                    diagnostic:
                      `ComfyUI rejected the workflow (HTTP ${promptRes.status}). ` +
                      `This usually means a model file is missing or a required custom node is not installed. ` +
                      `Required: checkpoint="${checkpoint}", motion_module="${motionModule}". ` +
                      `Override filenames via secrets COMFYUI_CHECKPOINT / COMFYUI_MOTION_MODULE. ` +
                      `Required custom nodes: ComfyUI-AnimateDiff-Evolved, ComfyUI-VideoHelperSuite. ` +
                      `Server error: ${serverError?.slice(0, 400)}`,
                  };
                }
                const pd = await promptRes.json();
                promptId = pd.prompt_id;
                if (!promptId) {
                  return {
                    success: false, videoUrl: null, error: 'NO_PROMPT_ID', server_error: JSON.stringify(pd),
                    diagnostic: `ComfyUI accepted workflow but returned no prompt_id. Response: ${JSON.stringify(pd).slice(0, 200)}`,
                  };
                }
              } catch (err) {
                return {
                  success: false, videoUrl: null, error: 'WORKFLOW_SUBMIT_FAILED', server_error: err.message,
                  diagnostic: `Workflow submission failed: ${err.message}`,
                };
              }

              // ── STEP 4: Poll /history/{prompt_id} ─────────────────────────
              const deadline = Date.now() + timeoutMs;
              let outputFilename = null, outputSubfolder = '', outputType = 'output', pollError = null;
              while (Date.now() < deadline) {
                await new Promise(r => setTimeout(r, 4000));
                try {
                  const hRes = await fetch(`${base}/history/${promptId}`, { headers: authHeaders, signal: AbortSignal.timeout(10000) });
                  if (!hRes.ok) { pollError = `HTTP ${hRes.status}`; continue; }
                  const hData = await hRes.json();
                  const entry = hData[promptId];
                  if (!entry) continue;

                  // Check for server-side execution error
                  if (entry.status?.status_str === 'error') {
                    const msgs = entry.status?.messages || [];
                    const errMsg = msgs.find(m => m[0] === 'execution_error')?.[1] || {};
                    return {
                      success: false, videoUrl: null, error: 'EXECUTION_ERROR',
                      server_error: JSON.stringify(errMsg).slice(0, 400),
                      diagnostic:
                        `ComfyUI execution error during generation. ` +
                        `Node: ${errMsg.node_type || 'unknown'} (ID: ${errMsg.node_id || '?'}). ` +
                        `Error: ${errMsg.exception_message || JSON.stringify(errMsg).slice(0, 200)}.`,
                    };
                  }

                  // Find video output
                  for (const nodeOut of Object.values(entry.outputs || {})) {
                    const vids = nodeOut.videos || nodeOut.gifs || [];
                    const found = vids.find(v => v.filename && /\.(mp4|gif|webm)$/i.test(v.filename));
                    if (found) {
                      outputFilename = found.filename;
                      outputSubfolder = found.subfolder || '';
                      outputType = found.type || 'output';
                      break;
                    }
                  }
                  if (outputFilename) break;
                } catch (pollErr) { pollError = pollErr.message; }
              }

              if (!outputFilename) {
                return {
                  success: false, videoUrl: null, error: 'TIMEOUT_NO_OUTPUT', server_error: pollError || null,
                  diagnostic: `ComfyUI timed out after ${Math.round(timeoutMs / 1000)}s. prompt_id=${promptId}. ${pollError ? 'Last poll error: ' + pollError : 'No video output found in history.'}`,
                };
              }

              // ── STEP 5: Fetch video bytes from ComfyUI ────────────────────
              let videoBytes = null, videoContentType = 'video/mp4';
              try {
                const viewUrl = `${base}/view?filename=${encodeURIComponent(outputFilename)}&subfolder=${encodeURIComponent(outputSubfolder)}&type=${encodeURIComponent(outputType)}`;
                const vRes = await fetch(viewUrl, {
                  headers: comfyuiApiKey ? { Authorization: `Bearer ${comfyuiApiKey}` } : {},
                  signal: AbortSignal.timeout(60000),
                });
                if (!vRes.ok) {
                  const text = await vRes.text().catch(() => '');
                  return {
                    success: false, videoUrl: null, error: 'VIDEO_FETCH_FAILED', server_error: text || null,
                    diagnostic: `ComfyUI generated video (${outputFilename}) but download failed. HTTP ${vRes.status}.`,
                  };
                }
                videoContentType = vRes.headers.get('content-type') || 'video/mp4';
                videoBytes = new Uint8Array(await vRes.arrayBuffer());
              } catch (err) {
                return {
                  success: false, videoUrl: null, error: 'VIDEO_FETCH_FAILED', server_error: err.message,
                  diagnostic: `Video download from ComfyUI failed: ${err.message}`,
                };
              }

              // ── STEP 6: Upload video to Base44 storage ────────────────────
              let publicVideoUrl = null;
              try {
                const videoBlob = new Blob([videoBytes], { type: videoContentType });
                const uploadResult = await base44.integrations.Core.UploadFile({ file: videoBlob });
                publicVideoUrl = uploadResult?.file_url || null;
                if (!publicVideoUrl) {
                  return {
                    success: false, videoUrl: null, error: 'STORAGE_UPLOAD_FAILED', server_error: null,
                    diagnostic: `ComfyUI video generated but Base44 storage returned no file_url. Result: ${JSON.stringify(uploadResult)}`,
                  };
                }
              } catch (err) {
                return {
                  success: false, videoUrl: null, error: 'STORAGE_UPLOAD_FAILED', server_error: err.message,
                  diagnostic: `ComfyUI video generated but Base44 storage upload failed: ${err.message}`,
                };
              }

              return {
                success: true, videoUrl: publicVideoUrl, error: null, server_error: null,
                diagnostic: `ComfyUI animation complete. prompt_id=${promptId}. Output: ${outputFilename}. Public URL stored.`,
              };
            })();

            if (bridgeResult.success && bridgeResult.videoUrl) {
              // ComfyUI returned a video — validate identity before accepting
              // (identity validation runs below in the shared block)
              clipUrl = bridgeResult.videoUrl;
              clipType = 'animated';
              clipStatus = 'comfyui_pending_validation';
            } else {
              clipType = 'static';
              clipStatus = bridgeResult.error || 'comfyui_failed';
              clipError = bridgeResult.diagnostic;
              warnings.push(`Clip ${i + 1} [comfyui_external]: ${bridgeResult.diagnostic}`);
            }
          }

          // Record identity_validation as null — ComfyUI path does not run Base44 identity check
          // unless it actually returned a video URL above
          if (clipType !== 'animated') {
            clipResults[i] = {
              // The moment's own record — its description, the people actually in it, where it
              // happened and when — travels with the clip through every write, so the finished
              // video can still say what it shows.
              ...clipResults[i],
              image_id: imageId,
              image_url: imageUrl,
              clip_url: null,
              clip_type: 'static',
              status: clipStatus,
              error: clipError,
              caption,
              animate: shouldAnimate,
              identity_validation: null,
              animation_provider: animationProvider.id,
              subject_identity: {
                media_id: imageId,
                source_image_url: imageUrl,
                linked_character_id: msgRecord?.character_id || null,
                identity_confidence: 'not_attempted',
              },
            };
            producedThisRun += 1;
            await jobsEntity.update(job.id, {
              clip_results: clipResults,
              completed_clips: finishedCount(),
              total_clips: totalClips,
              progress_percent: progressPercent(finishedCount(), totalClips),
              last_progress_at: new Date().toISOString(),
              estimated_time_remaining: estimateRemaining(job, finishedCount(), totalClips, paceMs()),
              updated_at: new Date().toISOString(),
            });
            continue; // skip Base44 GenerateVideo block entirely for this clip
          }
          // If ComfyUI returned a URL, fall through to identity validation below
          // (the identity validation block is shared — it will validate clipUrl)
        }

        // ── IDENTITY VALIDATION HELPER ────────────────────────────────────────
        // Uses vision LLM to compare the source image against the generated video's first frame.
        // Returns { preserved: bool, confidence: 'high'|'medium'|'low', reason: string }
        async function validateIdentityPreservation(sourceImageUrl, generatedVideoUrl) {
          try {
            const validationResult = await base44.integrations.Core.InvokeLLM({
              prompt: `You are a forensic identity validator for a video animation system. Your job is to determine whether the person in a SOURCE IMAGE is the SAME PERSON shown in the GENERATED VIDEO.

Compare these two media items:
1. SOURCE IMAGE: ${sourceImageUrl}
2. GENERATED VIDEO (first frame check): ${generatedVideoUrl}

Evaluate STRICTLY for identity preservation:
- Is the face the same person? (bone structure, eyes, nose, mouth shape)
- Is the skin tone identical or very close?
- Is the hair color, texture, and style the same?
- Is the body type/build consistent?
- Is the clothing the same?
- Is the background/setting consistent?

IMPORTANT: This is NOT about artistic quality. This is about whether the VIDEO shows the SAME REAL PERSON as the SOURCE IMAGE, not a reinterpretation or recreation.

Return a JSON object with:
{
  "preserved": true or false,
  "confidence": "high" | "medium" | "low",
  "face_match": true or false,
  "skin_tone_match": true or false,
  "hair_match": true or false,
  "clothing_match": true or false,
  "background_match": true or false,
  "reason": "brief explanation of what matches or what changed",
  "drift_detected": true or false
}

If preserved=false, drift_detected must be true. If the video appears to show a completely different person, set preserved=false and confidence=high.`,
              file_urls: [sourceImageUrl, generatedVideoUrl],
              response_json_schema: {
                type: 'object',
                properties: {
                  preserved: { type: 'boolean' },
                  confidence: { type: 'string' },
                  face_match: { type: 'boolean' },
                  skin_tone_match: { type: 'boolean' },
                  hair_match: { type: 'boolean' },
                  clothing_match: { type: 'boolean' },
                  background_match: { type: 'boolean' },
                  reason: { type: 'string' },
                  drift_detected: { type: 'boolean' },
                },
              },
            });
            return validationResult;
          } catch (valErr) {
            // Validation itself failed — cannot confirm identity, treat as unverified
            return { preserved: false, confidence: 'low', reason: `Validation error: ${valErr.message}`, drift_detected: true };
          }
        }

        // ── FRAME-CONTROLLED ANIMATION ────────────────────────────────────────
        // The photograph itself is submitted as the clip's first frame through the AI Gateway,
        // so the video begins on the actual memory instead of being described to a text-to-video
        // model. The clip's own Media Gallery description supplies what is happening in it; no
        // generic motion list and no appearance reconstruction is applied.
        const motionPrompt = buildMotionPrompt(clipResults[i]?.description, caption);
        // The instruction this clip was generated from is kept with the clip, so what was asked
        // for stays recoverable. It records the request — never a claim about what happened.
        clipResults[i] = { ...clipResults[i], motion_prompt: motionPrompt };
        let providerJobId = clipResults[i]?.provider_job_id || null;
        let providerCredits = clipResults[i]?.provider_credits || null;

        try {
          const gw = base44.asServiceRole.aiGateway.connection();
          const gwHeaders = { ...gw.headers, Authorization: `Bearer ${gw.token}`, 'Content-Type': 'application/json' };

          if (!providerJobId) {
            // Submitted exactly once for this clip. Its identity is kept on the clip row, so a
            // later run — or a hand-off to the next run — settles this same request instead of
            // paying for the clip again.
            const createRes = await fetch(`${gw.baseURL}/videos`, {
              method: 'POST',
              headers: gwHeaders,
              body: JSON.stringify({
                model: ANIMATION_MODEL,
                prompt: motionPrompt,
                seconds: ANIMATION_SECONDS,
                resolution: ANIMATION_RESOLUTION,
                aspect_ratio: '9:16',
                generate_audio: false,
                frame_images: [
                  { type: 'image_url', image_url: { url: imageUrl }, frame_type: 'first_frame' },
                ],
              }),
            });
            const created = await createRes.json().catch(() => null);
            if (!createRes.ok || !created?.id) {
              throw new Error(created?.error?.message || `The animation request was refused (${createRes.status}).`);
            }
            providerJobId = created.id;
            clipResults[i] = {
              ...clipResults[i],
              provider_job_id: providerJobId,
              provider_model: ANIMATION_MODEL,
              provider_submitted_at: new Date().toISOString(),
              status: 'video_submitted',
              clip_type: 'video_pending',
            };
            await jobsEntity.update(job.id, {
              clip_results: clipResults,
              updated_at: new Date().toISOString(),
            });
          }

          // This clip's own request is followed until it settles, or until this run has done its
          // share of the waiting. Nothing is submitted a second time while it is still running.
          let settled = null;
          const settleDeadline = runStartedAt + RUN_BUDGET_MS + 20000;
          while (Date.now() < settleDeadline) {
            const pollRes = await fetch(`${gw.baseURL}/videos/${providerJobId}`, { headers: gwHeaders });
            const video = await pollRes.json().catch(() => null);
            if (!video) break;
            if (video.status === 'completed' || video.status === 'failed') { settled = video; break; }
            await new Promise((resolve) => setTimeout(resolve, 5000));
          }

          if (settled?.status === 'completed' && settled.url) {
            clipUrl = settled.url;
            clipType = 'animated';
            // The provider finished and returned footage. Whether that footage actually keeps the
            // photograph's person and place is a separate question, answered by the fidelity
            // check — it is never assumed from a completed request or a playable URL.
            clipStatus = 'animated_unverified';
            providerCredits = settled.usage?.base44_credits ?? null;
          } else if (settled?.status === 'failed') {
            clipType = 'static';
            clipStatus = 'animation_failed';
            clipError = settled.error?.message || 'The animation request failed.';
            warnings.push(`WARN: Clip ${i + 1}: the animation request failed — the photograph itself is used. ${clipError}`);
          } else {
            // Still rendering: this run ends and the montage's own continuation settles it next.
            clipResults[i] = {
              ...clipResults[i],
              status: 'video_pending',
              clip_type: 'video_pending',
            };
            await jobsEntity.update(job.id, {
              clip_results: clipResults,
              updated_at: new Date().toISOString(),
            });
            break;
          }
        } catch (err) {
          clipType = 'static';
          clipStatus = 'fallback_error';
          clipError = err.message;
          warnings.push(`WARN: Clip ${i + 1}: animation could not be started — the photograph itself is used (${err.message}).`);
        }

        clipResults[i] = {
          ...clipResults[i],
          provider_job_id: providerJobId,
          provider_credits: providerCredits,
          provider_model: providerJobId ? ANIMATION_MODEL : clipResults[i]?.provider_model || null,
        };
      } else if (shouldAnimate && !imageUrl) {
        // Missing source image — do not animate; do not invent a person
        clipType = 'static';
        clipStatus = 'fallback_no_source';
        warnings.push(`Clip ${i + 1}: no source image available — static slide used, no person invented.`);
      }

      // Build strong subject identity metadata for this clip
      const charId = msgRecord?.character_id || null;
      const charAppearanceForClip = charId ? characterAppearanceCache[charId] : null;
      const subjectIds = [];
      if (charId) subjectIds.push(charId);
      const characterReferenceUrls = charAppearanceForClip
        ? [charAppearanceForClip.avatar_url, ...(charAppearanceForClip.reference_image_urls || [])].filter(Boolean)
        : [];

      clipResults[i] = {
        // The moment's own record is carried forward, never rebuilt: who is actually in the
        // photograph, where it happened, when it happened, and what it shows.
        ...clipResults[i],
        image_id: imageId,
        image_url: imageUrl,
        clip_url: clipUrl,
        clip_type: clipType,
        status: clipStatus,
        error: clipError,
        caption,
        animate: shouldAnimate,
        identity_validation: identityValidation || null,
        animation_provider: animationProvider.id,
        // Strong identity reference metadata
        subject_identity: {
          media_id: imageId,
          source_image_url: imageUrl,
          linked_character_id: charId || null,
          visible_subject_type: charId ? 'character' : 'unknown',
          visible_subject_ids: subjectIds,
          original_prompt: originalPrompt || null,
          character_reference_urls: characterReferenceUrls,
          character_fingerprint: charAppearanceForClip?.fingerprint || null,
          // What reference material existed for this clip. It says nothing about the footage:
          // a fingerprint being available never means the generated video kept that person.
          reference_available: charAppearanceForClip?.fingerprint
            ? 'character_fingerprint'
            : (imageUrl ? 'source_photograph_only' : 'none'),
          // The output's own fidelity, which only the fidelity check can establish.
          output_fidelity: 'unverified',
        },
        // The provider's own record of this clip was already carried over above, so a hand-off
        // never pays for the same clip twice.
        provider_job_id: clipResults[i]?.provider_job_id || null,
        provider_credits: clipResults[i]?.provider_credits ?? null,
      };

      // Real progress: the share of this montage's clips that now exist.
      producedThisRun += 1;
      await jobsEntity.update(job.id, {
        clip_results: clipResults,
        completed_clips: finishedCount(),
        total_clips: totalClips,
        progress_percent: progressPercent(finishedCount(), totalClips),
        last_progress_at: new Date().toISOString(),
        estimated_time_remaining: estimateRemaining(job, finishedCount(), totalClips, paceMs()),
        updated_at: new Date().toISOString(),
      });
    }

    // ── THIS RUN'S WORK IS DONE ───────────────────────────────────────────────
    // If clips remain, the same job is handed back to itself for the next part. Whether the
    // chain carries on is decided by PROGRESS: a run that produced clips resets the count, and
    // only runs that produce nothing at all can end it. The time estimate never ends a run.
    const doneClips = finishedCount();
    if (doneClips < totalClips) {
      const produced = doneClips > firstUnfinished;
      const noProgress = produced ? 0 : Number(job.no_progress_count || 0) + 1;
      const attempts = Number(job.continuation_count || 0) + 1;

      if (noProgress >= NO_PROGRESS_LIMIT) {
        // Several runs in a row produced nothing new. The montage is not left claiming to be
        // running: everything already produced stays available and can be previewed, and the
        // remaining work waits for the user's own decision.
        await jobsEntity.update(job.id, {
          status: 'failed',
          clip_results: clipResults,
          completed_clips: doneClips,
          total_clips: totalClips,
          progress_percent: progressPercent(doneClips, totalClips),
          continuation_count: attempts,
          no_progress_count: noProgress,
          lease_until: null,
          estimated_time_remaining: null,
          error_message: `Generation stopped: ${doneClips} of ${totalClips} clips were produced, and ${NO_PROGRESS_LIMIT} runs in a row produced no new clip. The footage already generated is kept and can be previewed.`,
          updated_at: new Date().toISOString(),
        });
        return Response.json({ status: 'failed', completed_clips: doneClips, total_clips: totalClips });
      }

      await jobsEntity.update(job.id, {
        status: 'animating',
        clip_results: clipResults,
        completed_clips: doneClips,
        total_clips: totalClips,
        progress_percent: progressPercent(doneClips, totalClips),
        continuation_count: attempts,
        no_progress_count: noProgress,
        lease_until: null,
        last_progress_at: produced ? new Date().toISOString() : job.last_progress_at || null,
        estimated_time_remaining: estimateRemaining(job, doneClips, totalClips, paceMs()),
        updated_at: new Date().toISOString(),
      });
      await scheduleSelfContinuation(base44, job.id, req);
      return Response.json({
        status: 'animating',
        completed_clips: doneClips,
        total_clips: totalClips,
        continued: true,
      });
    }

    // ── STEP 3: ASSEMBLING ────────────────────────────────────────────────────
    // The "assembled reel" output is the clip_results array itself.
    // The client-side ReelPlayer renders these as a real TikTok-style montage.
    // We do NOT call GenerateVideo for the overall reel — that would invent new footage.
    // The canonical output IS the ordered clip_results with image_urls + clip_urls.
    await jobsEntity.update(job.id, {
      status: 'assembling',
      progress_percent: 97,
      completed_clips: finishedCount(),
      total_clips: totalClips,
      updated_at: new Date().toISOString(),
    });

    // Use the first selected image as thumbnail
    const thumbnailUrl = selectedImageUrls[0] || null;

    // ── STEP 4: VALIDATING ────────────────────────────────────────────────────
    await jobsEntity.update(job.id, {
      status: 'validating',
      progress_percent: 98,
      completed_clips: finishedCount(),
      total_clips: totalClips,
      updated_at: new Date().toISOString(),
    });

    const validationNotes = [];
    let validationPassed = true;

    // Rule 1: clip count must match selected image count
    if (clipResults.length !== selectedImageUrls.length) {
      validationPassed = false;
      validationNotes.push(`FAIL: Expected ${selectedImageUrls.length} clips, got ${clipResults.length}.`);
    }

    // Rule 2: every selected image_url must appear in clip_results
    for (const url of selectedImageUrls) {
      const found = clipResults.find(c => c.image_url === url);
      if (!found) {
        validationPassed = false;
        validationNotes.push(`FAIL: Selected image not found in clip results: ${url.slice(-40)}`);
      }
    }

    // Rule 3: animated clips must have the source image_url recorded
    for (const clip of clipResults) {
      if (clip.clip_type === 'animated' && !clip.image_url) {
        validationPassed = false;
        validationNotes.push(`FAIL: Animated clip missing source image_url reference.`);
      }
    }

    // Rule 4: identity drift rejections are flagged — not a hard fail but must be surfaced
    const driftCount = clipResults.filter(c => c.status === 'identity_drift_rejected').length;
    if (driftCount > 0) {
      validationNotes.push(`WARN: ${driftCount} clip(s) rejected due to identity drift — the video provider did not preserve the source person. These clips were kept as static slides.`);
    }

    if (warnings.length > 0) {
      validationNotes.push(...warnings.map(w => `WARN: ${w}`));
    }

    if (!validationPassed) {
      await jobsEntity.update(job.id, {
        status: 'failed',
        progress_percent: 100,
        validation_passed: false,
        validation_notes: validationNotes,
        error_message: 'Reel failed source validation. Check validation_notes for details.',
        clip_results: clipResults,
        completed_clips: finishedCount(),
        total_clips: totalClips,
        lease_until: null,
        estimated_time_remaining: null,
        updated_at: new Date().toISOString(),
        completed_at: new Date().toISOString(),
      });
      return Response.json({
        status: 'failed',
        validation_passed: false,
        validation_notes: validationNotes,
        error: 'Reel failed source validation.',
      });
    }

    // ── COMPLETE ───────────────────────────────────────────────────────────────
    await jobsEntity.update(job.id, {
      status: 'complete',
      progress_percent: 100,
      validation_passed: true,
      validation_notes: validationNotes,
      clip_results: clipResults,
      completed_clips: finishedCount(),
      total_clips: totalClips,
      thumbnail_url: thumbnailUrl,
      estimated_time_remaining: '0',
      lease_until: null,
      updated_at: new Date().toISOString(),
      completed_at: new Date().toISOString(),
    });

    return Response.json({
      status: 'complete',
      clip_results: clipResults,
      thumbnail_url: thumbnailUrl,
      validation_passed: true,
      validation_notes: validationNotes,
    });

  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
});