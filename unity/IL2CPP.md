# Unity IL2CPP — extraction, decryption, provenance, tagging, ordering

Companion to the Mono docs (`README.md`, `FORMAT.md`, `WORKFLOW.md`). Mono
builds keep managed assemblies on disk; **IL2CPP strips them to native code**,
so the Mono extraction path doesn't apply. This folder's IL2CPP path is proven
end-to-end on a commercial JP→EN job (encrypted AssetBundles, 1,222-line
catalog, live BepInEx mod, 7/7 harness gates). Engine-agnostic record rules
live in `../EXTRACTION.md`; this file is the IL2CPP mechanics.

## Toolchain

| Job | Tool |
|---|---|
| Field/type ground truth | `cpp2il` (samboy063 fork) → `dump.cs` (every type, field offset, method signature) |
| Native crypto RE | Ghidra headless scripts + REA (`rea-agents`) on `GameAssembly.dll` |
| Managed encrypter RE | ILSpy/dnSpy on shipped `*Encrypter*.dll` when it ships managed (it often does) |
| Decrypted-bundle parsing | UnityPy or a hand-rolled probe (walk bundle → objects → fields) |
| Runtime ground truth | BepInEx + Il2CppInterop mod: hook the text setter, capture corpus |

## 1. Locating the encryption (do this first)

1. Grep the dump for encryptor/crypto namespaces and classes:
   `Encrypter`, `Aes`, `Crypto`, `Seekable`. In the proven case:
   `IKA9nt.Encrypter.dll` + namespace `SeekableAesAssetBundle.Scripts`
   (`SeekableAesStream : Stream`, `EncrypterCore`, `PasswordMap`).
2. Check the bundle headers: clean Unity bundles start `UnityFS`; encrypted
   ones carry a custom header/magic — note the first bytes, they're your
   post-decrypt verification signal.
3. If an encrypter assembly ships **managed** (common even in IL2CPP games),
   decompile it directly — it hands you the whole key path for free.

## 2. Finding the key / password (cold-start recipe)

Numbered procedure for an encrypter you have never seen. Do the steps in
order; each earlier step can make later ones unnecessary.

1. **Locate the scheme** (§1 above): dump grep for encryptor/Aes/Crypto
   namespaces; bundle header magic.
2. **Managed-encrypter path (cheapest).** If an encrypter assembly ships
   managed, decompile it first. Read the password-table statics (a map-like
   object: character pool + dictionary(s)) and the `GetPassword*` /
   `*Substring` assembly functions — the password is usually **assembled from
   a character map**, not a literal. Reproduce the substring/index logic
   exactly.
3. **Runtime capture path (byte-exact; preferred once a mod is feasible).**
   Hook the load/decrypt entry point (patch the method that constructs the
   cipher stream or reads the bundle) and read the **live instances**:
   the password-table object's fields (pool, maps, any "additional contents"
   side-table) straight off the heap. Dump the values to the workspace. This
   skips static RE of the table entirely — minutes instead of a Ghidra
   marathon.
4. **Native-only path (KDF + cipher).** When only native code carries the
   derivation: find the crypto functions in the dump's method table
   (`GetPassword*`, `*Cipher`, KDF/AES/PBKDF2-named methods, or crypto imports
   they call). Decompile them (Ghidra headless, or Capstone over the IL2CPP
   dump's function table) and read out, in this order: password assembly →
   **salt derivation** (often derived from bundle metadata, e.g. a per-bundle
   hash used as the default salt) → **KDF parameters** (algorithm, iterations,
   key length) → **cipher mode + chunk/seek layout** (a seekable-AES stream is
   per-chunk, not one AES call over the file). Record every function address +
   decompile in the workspace — this is the expensive part; never redo it.
5. **Write the decryptor, run, verify by parsing** (not by eye): clean
   container header (`UnityFS`), parseable type tree, readable source strings.
6. **Write the per-build recipe section** in the workspace so a second bundle
   from the same build decrypts with zero RE. A recipe must state: password/salt
   sources, KDF string (algorithm + iterations + dkLen), cipher mode + chunk
   layout, header magic/offsets, and the verify command. Game-specific values
   live in the project workspace; only the technique lives here.

The proven case's key path (read off the decompiled encrypter, confirmed by
Ghidra decompiles of the native functions):

- `PasswordMap` statics: `passCharacter` (string), `map`, `additionalMap`
  (`Dictionary<string,string>`).
- `EncrypterCore.GetPasswordFromMap` / `GetPasswordFromAdditionalMap` +
  `PasswordCharacterSubstring` — the password is **assembled from a character
  map**, not a literal. Reproduce the substring/index logic exactly.
- `SeekableAesStream.Cipher` — AES over seekable ranges (per-chunk), so a
  decryptor must honour the stream layout, not just one AES call over the file.

Method when no managed encrypter ships: Ghidra-headless decompile the
`GetPassword*`/`Cipher` functions (addresses from the dump's method table),
read the derivation, reimplement in your decrypt script. Record every function
address + decompile in the workspace (`gscripts/`, `ghidra_*_out.txt`) — this
is the expensive part; never redo it.

On the proven IKA9nt build, steps 2–4 resolved as: `PasswordMap` statics +
`EncrypterCore.GetPasswordFromMap`/`GetPasswordFromAdditionalMap` +
`PasswordCharacterSubstring` (table), runtime capture of the map instances
(step 3), and a small native PBKDF2 function found via the dump's method table
(step 4) — the KDF was a small native function, not an obfuscated blob.

## 3. Field ground truth in IL2CPP

- `dump.cs` gives offsets and *protected/private* members the managed dump
  hides. Reflection against live instances **must** use
  `BindingFlags.Instance | Public | NonPublic` — `GetField` without them
  silently returns null for instance fields (this once killed line identity
  for an entire session: `What`/`WhatLove` read null, expected-JP never set).
- Mirror structures are the tagging gold (see §5): `Conv` + `ConvRoute2`,
  `What` + `WhatLove` live side by side on the same object.
- Field-ref precedence: when two sources disagree (bundle field vs runtime
  capture), the **bundle field ref wins** for identity; runtime capture wins
  for exact escape form (`\r\n` vs `\n`).

## 4. Runtime capture (the second source of truth)

- Hook the text setter (`TMP`/dialog setter) and buffer unique JP frames to a
  corpus; this is your *runtime_seen* key set and your freeze baseline.
- Add a render audit: log MISMATCH (returned ≠ catalog for the input key) and
  STALL (result frozen while the candidate grows) — these catch translation
  regressions the catalog gates can't see.
- One-shot census diagnostics beat repeated logging: when a flag reads false
  everywhere, log `total/exact/sub` counts of the MonoBehaviour scan once
  (`[amscan]`), the holder census once (`[hate] mgr=…`), and flip events
  (`[flip]`, `[route]`). One play session then separates "scan broken" vs
  "instance absent" vs "name variant" vs "wrong holder".

## 5. Data-backed tagging (variant dimensions)

Derive categories from structures the data actually carries (full rule in
`../EXTRACTION.md` §3). IL2CPP cases proven:

- **Route mirrors**: every `Conv` object carries a parallel `ConvRoute2`
  mirror + a top-level `ConvRoute2` bool → a route dimension exists for every
  line; unit split by **primary provenance segment** (`…|ConvRoute2.`), tail
  mentions are not evidence.
- **Affection/love**: per-character `HATE_LEVEL` enum (NORMAL/LOVE/HATE) on
  `HiroineInfo.Hate`, held by `CharacterInfoManager` — the *true* holder.
  `AnimatorManager.Love` looked authoritative in the dump but is a **derived,
  lazily-spawned** flag (zero instances at scenario entry). Always census
  before trusting a dump-declared holder.
- **Route enums**: `SCENARIO_ROUTE` → `GameDataStore.Route` static exists but
  has **no managed writer** in normal play — some gates are only reachable
  externally (config toggle writing the enum), which is a finding, not a bug.

## 6. Ordering and segmenting monolithic pools

The game may dump every line into one pool/script. Segment it (per
`../EXTRACTION.md` §4) using, in precedence: bundle/state-machine structure
(scene objects, `EventStateBehaviour` states, route mirrors) → primary
provenance tags → runtime playback order (validate, don't invent). Keep
`line_order == lines` a hard compile invariant; splits are diff-based
reclassification (move register rows, never mint ids), empty shells get
purged.