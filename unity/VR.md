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
  determinant-sign facing latch of §7) and flatten nested canvases
  (localScale = 1) before any determinant logic runs; emit a one-shot canvas
  dossier (mode / sort / chain / world-scale) so the flip is auditable.
- Translation rides the **text setter hook** (§2); movement rides the rect.
  Two independent hooks, one billboard.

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

## 2. Identity and route detection at hook time

Extraction facts (§IL2CPP.md §3–5) decide what the mod can trust:

- Capture the line identity at **node entry** (hook `OnEventEnter`-equivalent):
  cache both halves (`ExpectedJp` base, `ExpectedJpLove` variant) from the
  mirror arrays; exact lookup wins, then array-prefix (typewriter mid-string),
  then route evidence.
- **Setter-input passthrough guards**: before any fragment matching, pass
  through (a) pure-numeric strings (load counters, timers — a JP key like
  `0デバッグ表示の色` would otherwise prefix-match "0" and leak a stray EN
  word) and (b) short pure-ASCII key glyphs (O/P/ESC/R1/LB — settings hints,
  never JP keys). Without these the typewriter slices produce garbage EN.
- **Line-switch contamination adoption**: the typewriter appends onto the EN
  we returned, so a new line's first frames read as `EN_old + new-JP-chars`.
  When the naive candidate matches nothing known, adopt the **appended tail**
  as the true new-line prefix instead of the contaminated candidate.
- **Never trust a dump-declared flag holder without a census.** The obvious
  love flag (`AnimatorManager.Love`) was derived and lazily spawned — absent
  at decision time. The true holder was a different component present all
  along. Census once (`total/exact/sub` + holder list), then read the holder
  that exists.
- **Mid-line flip gate**: a pinned base identity may re-key to the variant
  only on provable evidence — appended tail ≥3 chars, prefix-matches the
  variant half, and is *excluded* by the base half. Ties never flip. On flip,
  **bypass the monotonic clamp** (prev is the stalled base EN; clamping
  freezes or word-align-truncates the variant reveal) and reset the reveal to
  the variant line from frame 0.
- **Pin clamp follows the pinned key's own length**, never the base line's —
  clamping variant reveals at base length truncates them proportionally.
- Route gates with **no managed writer** (enum statics the engine only reads)
  are set externally: a config-gated toggle writing the enum on a timer beats
  trying to find a non-existent in-game trigger.

## 3. Diagnostics that end arguments

Ship one-shot censuses and flip logs, not firehoses:
`[amscan] total/exact/sub`, `[hate] mgr/levels`, `[route] sig-changes`,
`[ident]` per-node halves, `[flip]` gate inputs, `[audit] MISMATCH/STALL`.
Every hypothesis ("flag absent" vs "wrong holder" vs "timing") must map to a
distinct log line, so one play session decides between them.

- **BepInEx 6 log-source trap**: `new ManualLogSource(...)` is an ORPHAN —
  never attached to the log manager, so every telemetry line vanishes
  silently. Create sources via `Logger.CreateLogSource`; a silent log stream
  is this trap until proven otherwise.
- **Telemetry dictionary**: keep a dictionary of log formats and **mark legacy
  formats invalid for current builds** (pre-refactor keys mislead readers of
  old captures). Log *measurements* live (e.g. all four distance
  measurements: configured / pivot-corrected / panel-corrected / near-clamped)
  instead of trusting the configured constant.

## 4. Forensics workflow (when it still doesn't work)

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

## 5. Deployment discipline

- Build → deploy → **MD5** → ledger row + CHANGELOG; the live DLL hash is
  the identity of the shipped state.
- Good versions get a frozen snapshot dir (sources + DLL + catalog + README
  noting what was fixed) so a regression is a copy, not a re-derivation.
- **Test profiles + dead-knob retirement**: keep desktop-vs-headset profiles
  as named config combinations (restart between switches); when a knob dies
  (behavior becomes unconditional), document it as RETIRED so nobody relies
  on it.
- Shared desktop: build and test headless/minimized; never steal foreground
  focus; permission to launch ≠ permission to take over the screen.
## 6. Drive architecture: prefer vanilla, suppress by predicate, re-assert last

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
  never fire). Pump from a proven game-owned tick (a postfix on a game Update),
  frame-guard so double execution is a no-op, and keep a **staleness-only**
  watchdog (fire when the pump hasn't run for N ms) — not a per-frame health
  check. `LateUpdate` trampolines and `InvokeRepeating` keepalives are backup
  carriers, not the driver.

## 7. Multi-object dialogs: capture, weld, facing authority

A dialog is usually **several objects** (frame mesh + TMP panels), not one
rect:

- **Rigid capture at attach**: collect sibling visuals (2-level ancestor scan +
  overlap scan) so the whole body moves as one.
- **UI-vs-scene discriminator = canvas ancestry** (a Renderer with no Canvas
  ancestor is a scene prop). Bounds size is NOT a discriminator — scenery can
  be metres wide.
- **Weld every root of every instance chain** to one shared pose. Caching only
  the first root misses sibling clones ("text parked in the hallway" while the
  welded one moves). Rebuild the weld cache on a timer from live followers
  (self-heal).
- **TMP replay is position-only**; rotation belongs to the facing authority.
- **Neutralize inner local rotations** before driving roots (otherwise inner
  offsets render as skewed parallelograms).
- **Kill animators** on the rect and its parent: per-frame local-pose holds pin
  world writes back every frame.
- **Facing authority (the mirror war, locked)**: yaw-only look-at from a
  root-convention-independent base; a **latched Y180** correction derived from
  the sign of the local-scale determinant product up to the root (content
  authored local −Z; a mirrored chain cancels once); small deadband + low-rate
  recheck to avoid a per-frame write flood; **never replay text rotation from
  the rigid-move list** (stale rotation fights facing and oscillates).

## 8. Lifecycle, registries, reloads

- **Never prune instance registries**; Unity fake-null carries correctness and
  stale entries fail null/activeInHierarchy checks — filter at read, not by
  deletion.
- One-shot sets must key off **instance identity**: reloaded objects are new
  instances, so one-shots re-fire correctly instead of being swallowed.
- Re-attach poll (~300 ms) + **re-snap on reactivation** (was-active flag);
  never drive hidden popups.
- Harmony patches persist across scene loads; keep a re-patch path for types
  that weren't loaded on the first pass.

## 9. Input reachability

VR lasers cannot click UI authored for mouse/keyboard. Audit click surfaces:
for every `Button` and every `IPointerClickHandler` implementor, add an
invisible raycast-target pad (≥45% of the button rect, min ~60 px). Arbitrate
debug free-cam mouse capture against UI clicks explicitly, or the camera steals
every click.
