# Unity (Mono) tooling — the actual tools

Generic native-bake toolset: no game data, no hardcoded paths. Source +
Release build committed; deliverable pinned by sha256 below. Built with .NET 9
SDK (`dotnet build -c Release` in each tool dir); deliverables are in
`bin/Release/net9.0/`.

## Managed-DLL toolset (Mono.Cecil-based)

| Tool | What it does | Usage |
|---|---|---|
| `usdump` | Probe a managed assembly's user-string usage: which methods touch given fields, or contain an exact `Ldstr` | `usdump <dll> fields <f1,f2,...>` / `usdump <dll> exact <s1> [s2...]` |
| `ldstrdump` | Dump the `#US` user-string heap (offset → literal) to JSON | `ldstrdump <in.dll> <out.json> [verbose]` |
| `uspatch` | Apply JP→EN replacements in the `#US` stream: rebuild + referencing-offset fixup + assembly hash recompute; dry-run report first, then write | `uspatch <in.dll> <out.dll> <map.json> [report.tsv] [--trace trace.json]` |
| `usref` | Find which assemblies in a Managed dir reference a given string/needle | `usref <managedDir> [needle...]` |
| `ilprobe` | Probe one assembly: types, methods, IL of matching members, enums, call refs | `ilprobe <dll> [--scan <needle>] [--full] [--enum <name>] [--callref <name>]` |
| `ildiff` | Structural diff of two assemblies (pre/post patch) | `ildiff <a.dll> <b.dll>` |
| `typescan` | Fields+methods (with IL instruction counts) of types matching a name substring, incl. nested — the structural audit probe | `typescan <dir> <typeNameSubstring>` |

## Asset toolset

| Tool | What it does | Usage |
|---|---|---|
| `herai` | Extract/inject every string field from `levelN.assets` / `sharedassetsN.assets` / bundles, incl. **TextAsset blob-level** inject (whole-CSV-byte replacement at a blob index). Source committed; no project file — pin the exe by sha256 | see `src/Program.cs` for CLI |
| `herai_ext` | Extended variant on the full AssetsTools.NET stack: per-asset field trees and component scans | `herai_ext.exe uitype tree <file> <pathId>` / `uitype scan <file> [nameFilter]` |

Both asset tools need `classdata.tpk` next to the exe (shipped here).

## Pinned deliverables (sha256)

```
4f617fc7d2924338d9f15c58737f288b0a821680ba1fb55c536baec95d079370  herai/herai-extractinject-unity.exe
129e1f80f930415db6779fe6089afa75280cb51462bcee812beab6cd81a764c6  herai/classdata.tpk
e48e3ccc19fcea5fc54c865b9050d350599e246c59ca877db4633dc291eb122a  herai_ext/bin/Release/net9.0/AssetsTools.NET.Cpp2IL.dll
d9358259facaf85356ed3bdec5aebfd9c026eca05ef28e6413b85935770ace67  herai_ext/bin/Release/net9.0/AssetsTools.NET.MonoCecil.dll
60aa43d8fc284c1599b478e8e197e915979fe5b31df7f3f3dd446e78d2435959  herai_ext/bin/Release/net9.0/AssetsTools.NET.dll
e52d10a25aa3226feb6e91142f42868a26cd045361087ace183018ac7653d9f8  herai_ext/bin/Release/net9.0/IndexRange.dll
426082b10961e8e4844ce2ac41d88756e18e636b888c2b9abc5f9565939bfd82  herai_ext/bin/Release/net9.0/LibCpp2IL.dll
5dd65700e11d8a9e3461044b0e6f82abbedddd6fc90afb53c2b53744b9281233  herai_ext/bin/Release/net9.0/Mono.Cecil.Mdb.dll
f5234d2a93e1e25a5ca703cadab9cd9f0218975f1a78ee6355c0a9d3978c5de0  herai_ext/bin/Release/net9.0/Mono.Cecil.Pdb.dll
b8106c90112b3d474ed3a7da8683c010f4cb9be724c0eaf459143464e611f8a8  herai_ext/bin/Release/net9.0/Mono.Cecil.Rocks.dll
a4ac5e4d0d66dffdae43498e95ad502d042b0fc5c9d70264b9d4c88c3cc94955  herai_ext/bin/Release/net9.0/Mono.Cecil.dll
f487be8716ff70164f66dc4522197aeb1a86919469fc47e98584ba0fa5d82b86  herai_ext/bin/Release/net9.0/WasmDisassembler.dll
129e1f80f930415db6779fe6089afa75280cb51462bcee812beab6cd81a764c6  herai_ext/bin/Release/net9.0/classdata.tpk
c1f5fa8512658ce50b014d0c3bfceaf252d5ca480c3d0002f015e62bed3152d6  herai_ext/bin/Release/net9.0/herai_ext.deps.json
bb7dab5db12fc331cb8239bb48986a506109cd64cd2c27e4711ff959b68bc9e9  herai_ext/bin/Release/net9.0/herai_ext.dll
04277b3e249bb1c50041ede7ecb44b03037fb0a2267080bdaa38ca48243f480c  herai_ext/bin/Release/net9.0/herai_ext.exe
1b0192170affc78aca782aef58706ee567868191654d3a06868930c0fd88f9aa  herai_ext/bin/Release/net9.0/herai_ext.pdb
86f305aced9638bcf63e9ed062b33bd4b51ede05e37bbdec2ea3eb782a606483  herai_ext/bin/Release/net9.0/herai_ext.runtimeconfig.json
9c2908709da6761e9b5b9d4d46102d65851145bac987787d6c5a05ffe5689487  ildiff/bin/Release/net9.0/Mono.Cecil.dll
b1926b9f45dbe2861eb348de1d7608836761d6c7efb94d2887d318c906bc8d07  ildiff/bin/Release/net9.0/ildiff.deps.json
245a140d7999110ceab13cf02cd5d37a5f6a5debb53e36472b26fba5aacd4741  ildiff/bin/Release/net9.0/ildiff.dll
d8329cf0179ada1838cc25a2d41d2055eb4d1f58f5c66751b2e937e72254ab73  ildiff/bin/Release/net9.0/ildiff.exe
7cbf3c9edcd0373c011b3f2c891f54c2fc848ce21ea699e5860bc1733a067936  ildiff/bin/Release/net9.0/ildiff.pdb
3c0bf772b95c93363a0a14e5df78e4ec408c90f04cb7103205af97b2d276fab0  ildiff/bin/Release/net9.0/ildiff.runtimeconfig.json
7ae470288fff4a402899c254d0a76cefef55877f5c54f96e83c797cc5bb6e2f6  ilprobe/bin/Release/net9.0/Mono.Cecil.dll
23d4d489f32068459a06e088960771c3c3da4f935cdd4a44da199705325276af  ilprobe/bin/Release/net9.0/ilprobe.deps.json
afa6200158095e662bcc4c2a76dc086fa41c05ab4ede84eae2cdb04c54353f3d  ilprobe/bin/Release/net9.0/ilprobe.dll
41fdb97b15d26aca8dd74c8d2a6f15b6016d7f3f9b01c303a6c708229809322e  ilprobe/bin/Release/net9.0/ilprobe.exe
6797c3fad1fcbfff2a0d2d49437c8daa8f39228f348886e686d786b8a1a5c4ed  ilprobe/bin/Release/net9.0/ilprobe.pdb
3c0bf772b95c93363a0a14e5df78e4ec408c90f04cb7103205af97b2d276fab0  ilprobe/bin/Release/net9.0/ilprobe.runtimeconfig.json
9c2908709da6761e9b5b9d4d46102d65851145bac987787d6c5a05ffe5689487  ldstrdump/bin/Release/net9.0/Mono.Cecil.dll
7e4af6932f342b06a24fb1fe24189f2202d70b500b22d925aba2bcb297d7f58b  ldstrdump/bin/Release/net9.0/ldstrdump.deps.json
89986639b73babc01833eac44b21a6474c41e990528210b0b8d50b535d1f5bd0  ldstrdump/bin/Release/net9.0/ldstrdump.dll
11d9686dcb6b7ace319d53b7d1d7cb752ff318bb7fa42968dd70e10c2726a75a  ldstrdump/bin/Release/net9.0/ldstrdump.exe
21d86101cc0bef1441707e5138c371df95a67f6e160818cd389b1e55d6423277  ldstrdump/bin/Release/net9.0/ldstrdump.pdb
3c0bf772b95c93363a0a14e5df78e4ec408c90f04cb7103205af97b2d276fab0  ldstrdump/bin/Release/net9.0/ldstrdump.runtimeconfig.json
7ae470288fff4a402899c254d0a76cefef55877f5c54f96e83c797cc5bb6e2f6  typescan/bin/Release/net9.0/Mono.Cecil.dll
542258e2c9023ce39c51dc3fbcda82f1e3231d7d96e2455f4607d600ae99d6c1  typescan/bin/Release/net9.0/typescan.deps.json
e352e57c9d5c2494679c882d322a02bda1e4c1ea03fd04e0c4a0aa2eb69da7a1  typescan/bin/Release/net9.0/typescan.dll
8d32e55c358774c50ecb19b537d96c6c948d8f3ad504199a590bf7ed8a84d9d7  typescan/bin/Release/net9.0/typescan.exe
7d2c6c9e0cda4a19bdd52d9943f603e5288620a85f1cb7fec18845a468d3abd1  typescan/bin/Release/net9.0/typescan.pdb
3c0bf772b95c93363a0a14e5df78e4ec408c90f04cb7103205af97b2d276fab0  typescan/bin/Release/net9.0/typescan.runtimeconfig.json
9c2908709da6761e9b5b9d4d46102d65851145bac987787d6c5a05ffe5689487  usdump/bin/Release/net9.0/Mono.Cecil.dll
e9f17f459af2d2a1c2a91fb7517012ef102af40e184bc14388d66c1dd507d45d  usdump/bin/Release/net9.0/usdump.deps.json
3af2f8a3203cdb818dd2c302d1d91c544ce736a7b3e952dda9d7d5cca7ad270c  usdump/bin/Release/net9.0/usdump.dll
a6f99ce435bffc539d316aff1b3e00b140da736b4986708fb31e922c482c790e  usdump/bin/Release/net9.0/usdump.exe
d0a58fbab5977391b59c4a0df371e75cbd38a91b1913545e9cc305ce792a6e7a  usdump/bin/Release/net9.0/usdump.pdb
3c0bf772b95c93363a0a14e5df78e4ec408c90f04cb7103205af97b2d276fab0  usdump/bin/Release/net9.0/usdump.runtimeconfig.json
9c2908709da6761e9b5b9d4d46102d65851145bac987787d6c5a05ffe5689487  uspatch/bin/Release/net9.0/Mono.Cecil.dll
e1ce506f44a08af48ec4bc11a55111af6ec95d1aa739781c8eb15a73eb69dd18  uspatch/bin/Release/net9.0/uspatch.deps.json
1a30bf23f5f747b4ffbf04855fbf03df1ceb87eb5030f268e24ed7fbef5e69c5  uspatch/bin/Release/net9.0/uspatch.dll
aa5c391a60e601d50e9abf5fc6ce0c35d6d36745a5126d3cd0abf83b2ee5f868  uspatch/bin/Release/net9.0/uspatch.exe
accf107eac7e3db0000c071725d573984fecbcb4235531e6bdecd4e89c6d1e09  uspatch/bin/Release/net9.0/uspatch.pdb
3c0bf772b95c93363a0a14e5df78e4ec408c90f04cb7103205af97b2d276fab0  uspatch/bin/Release/net9.0/uspatch.runtimeconfig.json
7ae470288fff4a402899c254d0a76cefef55877f5c54f96e83c797cc5bb6e2f6  usref/bin/Release/net9.0/Mono.Cecil.dll
ba88f235a1a76ed4b240642359ad36431ac90811981f2293609f4516bea11e7d  usref/bin/Release/net9.0/usref.deps.json
d230f7d324150c4ee1c269bcd73fffe5973eec5d5a0beaf3d1120e11b32bf7d8  usref/bin/Release/net9.0/usref.dll
97c31eac1f7e94ce08d113f1c0d000f76890bb816cb205d38b80f65992ee701b  usref/bin/Release/net9.0/usref.exe
9101c3665a0ffe9b0cf3f1526e8941615a764b1e37a6f59b9e7b5831bfcdb6d5  usref/bin/Release/net9.0/usref.pdb
3c0bf772b95c93363a0a14e5df78e4ec408c90f04cb7103205af97b2d276fab0  usref/bin/Release/net9.0/usref.runtimeconfig.json
```

Third-party components and licenses: `NOTICE.md`.
