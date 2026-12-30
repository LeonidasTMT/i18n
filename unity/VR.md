# Unity VR — runtime-mod patching learnings

Companion to `IL2CPP.md` (extraction) and the Mono docs. This folder covers
the **live delivery model on VR/6DOF builds**: a BepInEx + Il2CppInterop mod
that translates dialog in place and moves the dialog billboard so it stays
readable without clipping the camera or the player rig. Proven end-to-end on
a commercial IL2CPP VR JP→EN job (tuned to satisfaction over ~10 shipped
builds; MD5 lineage recorded in the project's ledger).

The next VR job starts here, not from zero: every constant below shipped and
was verified in-play.

## 0. Identify first: camera, dialog box, canvas space

Tuning constants (§1) are meaningless until the three actors are resolved.
Proven resolution order:

- **Camera.** The authoritative camera in VR is the XR rig's camera field on
  the conversation/controller component (`xrCamera` / `worldCamera`), **not**
  `Camera.main`. Two traps: (a) the game only refreshes that field after its
  own headset check passes — when the check never runs (desktop, failed gate)
  the field stays null, so fall back to `Camera.main` behind a config gate;
  (b) never trust a candidate camera's tag — **validate by forward vector**:
  the candidate's forward must agree with the controller/HMD forward, else you
  are following a UI camera and every offset is wrong.
- **Dialog box.** Find the conversation UI controller component by name
  pattern (`*ConversationUI*Controller`), then read its `RectTransform` (the
  billboard target), its canvas (space detection below), and its camera field.
  Reflect **field first, then property** — IL2CPP members are sometimes
  property-wrapped and a field-only lookup silently returns null. The rect's
  pivot/size give the extents used by every gate computation in §1.
- **Canvas space.** ScreenSpace-Camera vs WorldSpace changes the follow math
  and the clip geometry; a live mod may flip the canvas to WorldSpace for
  desktop testing (config-gated, disabled for real gameplay). Detect before
  tuning, not after. When flipping a pixel-authored overlay to WorldSpace,
  rescale with a **strictly-positive** factor (a negative scale mirrors the
  determinant-sign facing latch of §5) and flatten nested canvases
  (localScale = 1) before any determinant logic runs; emit a one-shot canvas
  dossier (mode / sort / chain / world-scale) so the flip is auditable.
- **The billboard is often not one object**: frame mesh + one or more TMP
  panels are separate GameObjects. Capture the sibling family at attach and
  weld every instance-chain root to one shared pose so they anchor, move and
  face as one body (§5). A single-object assumption leaves clones parked.
- Translation rides the **text setter hook** (IL2CPP.md §7); movement rides
  the rect. Two independent hooks, one billboard.

## 1. Dialog billboard follow (the feel-critical part)

Goal: billboard tracks the head at a comfortable distance, dodges colliders,
never clips the camera, never jitter-flickers between sides.

Shipped tuning (all in camera space):

- **Base distance** ~0.9 m along the anchor forward; perceived ~0.95 m once
  panel pivot + height bias are included — measure perceived, not configured.
- **Lateral preference**: push direction = camera-space right/up blend;
  weight vertical ×0.35, and when vertical dominates the push, weight lateral
  ×2 (the rig blocks vertical escapes first).
- **Directional step**: wide safety margin (`Radius + 0.25`) only for the
  *gate* decision; the actual step uses a tight `Radius + 0.10` (~0.32 m) when
  the push is >70% lateral, ~0.47 m otherwise. One margin for both = either
  over-wide shuffles or clips.
- **Commit hysteresis**: commit a side change only when
  `dist > extents + Radius + 0.10`; keep the committed side while
  `dot > 0.25`. Without this the billboard flickers side-to-side at grazing
  angles.
- **Front clearance clamp** (`MinCamClear = 0.60`): rebuilt from camera-space
  every frame; the billboard may never enter the camera's near volume.
- **Anti-clip**: push-out skips direct camera children (rig-parented NPCs
  still push); re-probe every tick while blocked; probe cadence 10 Hz,
  motion-gated when idle. Cache expensive checks (e.g. TMP-ness per move id)
  in a `HashSet<int>`; ship **no** 1 Hz pose dumps — gate verbose telemetry
  behind a config flag (default off).
- **Probe correctness**: park your own colliders before probing (or the
  sphere-cast hits the box itself and the dodge feedback collapses); never
  consume `hit.point` unless the cast actually hit (an uninitialized
  `Vector3.zero` reads as a teleport to the world origin); when the speaker
  has no probe-able collider, add a collider-free sphere reject around the
  speaker anchor (the torso guard); park at hit depth `Radius + 0.02`,
  two-pass push-out `Radius + 0.05`.
- **Measure from ACTUAL, not from target.** The placement formula
  (`cam + fwd * Distance + up * Bias`) yields a **target**; the configured
  constant is a distance to the rect's *pivot*, not to the rendered panel —
  perceived distance includes pivot offset + height bias (a configured 0.9 m
  read ~0.95 m on screen). Any gate, clamp or telemetry that reads the target
  formula or the configured constant lies about where the panel actually is.
  Rules: gates/clamps compute from the **live transform** (rect world
  position/extents); telemetry logs the actual measurements — configured /
  pivot-corrected / panel-corrected / near-clamped — never the target; when a
  logged number disagrees with what you see, the log is the suspect, not the
  eyes.

## 2. Forensics workflow (when it still doesn't work)

1. Reproduce with the log; extract the diag lines; state what each proves.
2. Dispatch a **read-only forensic child** with the established facts locked
   (don't let it re-derive), the dump/stub/bundle paths, and a deliverable of
   root causes + a ready-to-apply patch.
3. Apply the patch, rebuild, deploy, record the MD5.

**Anti-reversion discipline.** Locked fixes survive compaction as *prose* but
not as *code*; sessions that re-implement from prose drift. Rules: freeze a
known-good source snapshot beside every shipped DLL; port locked math
**verbatim** from the pinned snapshot; on a returning symptom, **diff live vs
pinned before touching parameters**; map physical symptoms to physical causes
(parallelogram/roll = inner rotations or look-axis authority; clip = probe
exclusion or freeze; desync = two writers; lag = per-frame reflection or
hierarchy walks) — never to guessed constants.
Freeze the expectations as **code**, not prose: a static gate that asserts the
verified mechanisms (single apply writer, facing authority, clearance clamp,
last-writer hook) still exist, plus a lineage check (deployed == built ==
locked; source byte-identical across every mirror), runs before every deploy
and fails loudly on regression. Lock = snapshot dir **and a git tag in every
repo holding the lineage**; never rewrite history over a lock tag.

## 3. Deployment discipline

- Build → deploy → **MD5** → ledger row + CHANGELOG; the live DLL hash is
  the identity of the shipped state.
- Good versions get a frozen snapshot dir (sources + DLL + catalog + README
  noting what was fixed) so a regression is a copy, not a re-derivation.
- **Lock with tags, not just dirs**: a snapshot dir can be orphaned by a
  history rewrite or reflog expiry; a git tag survives both. Tag every repo
  that holds the lineage (`lock-<dllmd5>`), push the tags, and verify tags +
  `git fsck` before and after any unavoidable rewrite. When an era goes
  missing, hunt `git log --all --grep=<feature>` across **every** repo that
  mirrors the source — the verified lineage may live in a sibling repo's
  history, not the one you remember rewriting.
- **Gate before deploy**: static mechanism guards (verified mechanisms must
  survive any edit; expectations updated deliberately, never silently) +
  lineage identity (deployed dll == fresh build == lock; source identical
  across work dir and every mirror) + a post-run log audit (reflection /
  exception churn and per-frame log volume bounded). A gate that only lives
  in someone's head is not a gate.
- **Test profiles + dead-knob retirement**: keep desktop-vs-headset profiles
  as named config combinations (restart between switches); when a knob dies
  (behavior becomes unconditional), document it as RETIRED so nobody relies
  on it.
- Shared desktop: build and test headless/minimized; never steal foreground
  focus; permission to launch ≠ permission to take over the screen.
## 4. Drive architecture: prefer vanilla, suppress by predicate, re-assert last

- **Prefer the game's own placement** every frame: invoke the game's sync call
  first; your follower only takes over when the predicate says so. Suppressing
  vanilla wholesale leaks developer-intended poses on flat display (box
  embedded in the character).
- **Suppress by explicit predicate** (XR-active OR a dialog under control),
  never unconditionally; guard recursion from inside your own prefix.
- **Re-assert as last writer** in the game's own per-frame validate hook after
  its pin; if XR dies mid-frame (camera null), **self-remove** and hand
  placement back rather than freezing a stale pose.
- **XR-presence detection ladder**: config force → stereo-enabled camera
  (try/catch) → the game's own static XR-state props (field OR property).
  Never trust `CameraType.VR`: a real headset renders `CameraType.Game` (VR is
  an editor-only flag). If the game gates XR init behind a resettable flag,
  force it and re-assert every poll; log which gate fails.
- **Carrier reliability under IL2CPP**: injected `Start`/`Update` lie (Start may
  never fire). Drive from the game's own per-frame sync methods (a prefix on
  the sync calls is a proven carrier); keep attach/maintenance on a
  **throttled** tick (~300 ms) in a binder component; the game's per-frame
  validate hook is the last-writer re-assert. `InvokeRepeating` keepalives and
  LateUpdate trampolines are backup carriers, not the driver; a
  **staleness-only** watchdog (fire when the pump hasn't run for N ms) beats a
  per-frame health check.
- **A per-frame carrier must be cheap and silent**: no reflection resolution,
  no hierarchy walks, no log lines per tick. Cache every member lookup per
  (type, name) **including the not-found sentinel** — a failed il2cpp lookup
  that re-scans assembly types on every call is an exception storm, not a
  feature. Log attach once per instance; gate first-snap on a `_snapped` flag;
  never duplicate the binder's poll inside the prefix. Audit churn from the
  log after every VR session (type-scan / exception counts, attach-line
  volume): the log is the regression detector for carrier cost.

## 5. Multi-object dialogs: capture, weld, facing authority

A dialog is usually **several objects** (frame mesh + TMP panels), not one
rect:

- **Rigid capture at attach**: collect sibling visuals (2-level ancestor scan +
  overlap scan) so the whole body moves as one.
- **UI-vs-scene discriminator = canvas ancestry** (a Renderer with no Canvas
  ancestor is a scene prop). Bounds size is NOT a discriminator — scenery can
  be metres wide.
- **Weld every root of every instance chain** to one shared pose through a
  **single apply writer**: one function writes position + rotation for the
  whole captured list from the same world pose in the same tick (non-TMP
  visuals ride the frozen local rotation captured at attach; TMP text is
  excluded from rotation replay and takes the facing authority instead).
  Caching only the first root misses sibling clones ("text parked in the
  hallway" while the welded one moves). Key the weld cache by instance id and
  resolve it once in the last-writer hook; re-snap on reactivation (§6) is the
  self-heal — not a timer.
- **TMP replay is position-only**; rotation belongs to the facing authority.
- **Neutralize inner local rotations** before driving roots (otherwise inner
  offsets render as skewed parallelograms).
- **Kill animators** on the rect and its parent: per-frame local-pose holds pin
  world writes back every frame.
- **Facing authority (the mirror war, locked)**: yaw-only look-at from a
  root-convention-independent base; a **latched Y180** correction derived from
  the sign of the local-scale determinant product up to the root (content
  authored local −Z; a mirrored chain cancels once); a small angular deadband
  (skip the write under ~5° of error) to avoid a per-frame write flood;
  **never replay text rotation from the rigid-move list** (stale rotation
  fights facing and oscillates).

## 6. Lifecycle, registries, reloads

- **Never prune instance registries**; Unity fake-null carries correctness and
  stale entries fail null/activeInHierarchy checks — filter at read, not by
  deletion.
- One-shot sets must key off **instance identity**: reloaded objects are new
  instances, so one-shots re-fire correctly instead of being swallowed.
- Re-attach poll (~300 ms) + **re-snap on reactivation** (was-active flag);
  never drive hidden popups.
- Harmony patches persist across scene loads; keep a re-patch path for types
  that weren't loaded on the first pass.

## 7. Input reachability

VR lasers cannot click UI authored for mouse/keyboard. Audit click surfaces:
for every `Button` and every `IPointerClickHandler` implementor, add an
invisible raycast-target pad (≥45% of the button rect, min ~60 px). Arbitrate
debug free-cam mouse capture against UI clicks explicitly, or the camera steals
every click.

## 8. Tight side-hug placement (3.8.x candidate, unverified as of 2026-12-30)

The verified baseline (lock `lock-f2e0f7f9`, v3.7.0) places the box on the
camera-forward line, which puts it in front of the NPC's face in conversation.
The candidate line anchors it TIGHT to her side instead:

- Anchor: the game's own `ConversationUIRectXController.characterAnchor`
  (public Transform), read off the controller instance the Harmony prefix
  already holds (`__instance`) - do NOT search ancestor chains for the
  controller; it is not in the rect's parent chain.
- Offset: `TightShift` (0.22 m) along the horizontal side axis (cross of up
  and her facing). Side = toward the camera, committed with a deadband so the
  choice never springs; reset per conversation attach.
- Margin ONLY in her front/reverse facing cones (±`FrontConeDeg` around her
  facing): step further aside until out of cone; the side sector stays tight.
  Plus a camera-min-distance guard.
- Sandwich probes must pass `QueryTriggerInteraction.Collide` - character
  colliders are often triggers and default physics queries ignore them.
- The hug shifts the target BEFORE the unconditional push-out passes run;
  push-out is never gated by placement logic (see behavior ledger S8/S9).
- Pitfall: per-poll re-attach paths (e.g. a "late carrier" poll inside the
  follower) must preserve already-resolved references - a 1-arg re-attach
  silently cleared the anchor and made the whole mechanism dead.
- Verify via log: `head-follow attached ... anchor=<name>` and the
  `charAnchor probe` line; `anchor=NULL` means the mechanism fell back.
