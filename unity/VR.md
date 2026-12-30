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
  tuning, not after.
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

## 4. Forensics workflow (when it still doesn't work)

1. Reproduce with the log; extract the diag lines; state what each proves.
2. Dispatch a **read-only forensic child** with the established facts locked
   (don't let it re-derive), the dump/stub/bundle paths, and a deliverable of
   root causes + a ready-to-apply patch.
3. Apply the patch, rebuild, deploy, record the MD5.

## 5. Deployment discipline

- Build → deploy → **MD5** → ledger row + CHANGELOG; the live DLL hash is
  the identity of the shipped state.
- Good versions get a frozen snapshot dir (sources + DLL + catalog + README
  noting what was fixed) so a regression is a copy, not a re-derivation.
- Shared desktop: build and test headless/minimized; never steal foreground
  focus; permission to launch ≠ permission to take over the screen.