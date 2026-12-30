#!/usr/bin/env python3
"""Translation Harness closeout gate (G1) + audit-trail auto-commit (S1).

The harness store's only durable copy is git. This tool makes that an
enforced property instead of a ritual:

  C1  audit-trail hygiene — nothing uncommitted/untracked under
      project/, history/, imports/ (inside a git repo)
  C2  every history/submissions/SUB-*.json on disk is tracked in git
  C3  no interrupted journal ops (journal.jsonl started-without-done)
  C4  store integrity — project.json unit keys == files present in units/

Usage:
    python harness_check.py                 # report; exit 0 (pass) / 1 (fail)
    python harness_check.py --commit [-m M] # commit the audit trail, then re-check
    python harness_check.py --scope "work/**,exports/**"   # scoped write contract:
        # after an agent batch, verify NOTHING changed outside the given globs
        # (relative to repo root). Fails listing every out-of-lane path.
    python harness_check.py --json          # machine-readable

Outside a git repo the git checks degrade to warnings (nothing to enforce
against); C3/C4 always run.
"""
import argparse
import json
import subprocess
import sys
try:
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
except Exception:
    pass
from pathlib import Path

ROOT = Path(__file__).resolve().parent
AUDIT_DIRS = ("project", "history", "imports")
JOURNAL = ROOT / "history" / "transactions" / "journal.jsonl"
PROJECT_FILE = ROOT / "project" / "project.json"
UNITS_DIR = ROOT / "project" / "units"
SUBMISSIONS_DIR = ROOT / "history" / "submissions"


def _git(args, cwd=ROOT):
    r = subprocess.run(["git"] + args, cwd=str(cwd), capture_output=True, text=True)
    return r.returncode, r.stdout, r.stderr


def in_repo():
    rc, _out, _err = _git(["rev-parse", "--is-inside-work-tree"])
    return rc == 0


def check_c1():
    if not in_repo():
        return {"ok": True, "warn": "not a git repo — hygiene not enforceable"}
    rc, out, _err = _git(["status", "--porcelain", "--", *AUDIT_DIRS])
    lines = [ln for ln in out.splitlines() if ln.strip()]
    return {"ok": not lines, "dirty": lines}


def check_c2():
    if not in_repo() or not SUBMISSIONS_DIR.exists():
        return {"ok": True, "warn": None if in_repo() else "not a git repo"}
    on_disk = {p.name for p in SUBMISSIONS_DIR.glob("SUB-*.json")}
    rc, out, _err = _git(["ls-files", "history/submissions"])
    tracked = {Path(p).name for p in out.splitlines() if p.strip()}
    untracked = sorted(on_disk - tracked)
    return {"ok": not untracked, "untracked_submissions": untracked}


def check_c3():
    if not JOURNAL.exists():
        return {"ok": True, "pending": []}
    pending = {}
    for ln in JOURNAL.read_text(encoding="utf-8-sig").splitlines():
        ln = ln.strip()
        if not ln:
            continue
        try:
            e = json.loads(ln)
        except ValueError:
            continue
        op = e.get("op_id")
        if e.get("status") == "started":
            pending[op] = e
        else:
            pending.pop(op, None)
    return {"ok": not pending, "pending": sorted(pending.values(), key=lambda e: e.get("ts", ""))}


def check_c4():
    if not PROJECT_FILE.exists():
        return {"ok": True, "warn": "no store seeded yet"}
    proj = json.loads(PROJECT_FILE.read_text(encoding="utf-8"))
    want = {u.replace(":", "_") + ".json" for u in proj.get("units", {})}
    # unit_filename maps ':' -> '_' (mirror server.unit_filename)
    have = {p.name for p in UNITS_DIR.glob("*.json")} if UNITS_DIR.exists() else set()
    missing, extra = sorted(want - have), sorted(have - want)
    return {"ok": not missing and not extra, "missing": missing, "extra": extra}


REPO_ROOT = ROOT.parent.parent
CATALOG_REL = "catalog/FINAL_pairs.txt"
MANIFEST_REL = "management/project_registers/purge_manifest.csv"
FREEZE_REL = "02. research/runtime_seen_freeze.tsv"


def _norm_jp(s):
    return s.replace("\\r", "").replace("\\n", "\n").replace("\\t", "\t").replace("\r", "")


def _catalog_keys(path):
    keys = set()
    if not path.exists():
        return keys
    with open(path, "r", encoding="utf-8", errors="replace") as f:
        for ln in f:
            ln = ln.rstrip("\n")
            if not ln.strip():
                continue
            p = ln.split("\t")
            if p:
                keys.add(_norm_jp(p[0]))
    return keys


def check_c6_runtime_coverage():
    """C6: every JP string ever observed at runtime (frozen corpus) must remain
    in the compiled catalog. Regression-proofing: coverage may grow, never shrink."""
    freeze = REPO_ROOT / FREEZE_REL
    if not freeze.exists():
        return {"ok": True, "warn": "no runtime freeze corpus — C6 not enforceable"}
    seen = set()
    with open(freeze, "r", encoding="utf-8", errors="replace") as f:
        for ln in f:
            k = ln.split("\t")[0].strip()
            if k:
                seen.add(_norm_jp(k))
    cat = _catalog_keys(REPO_ROOT / CATALOG_REL)
    missing = sorted(seen - cat)
    return {"ok": not missing, "freeze": len(seen), "catalog": len(cat),
            "missing": missing[:10], "missing_count": len(missing)}


def check_c7_catalog_monotonicity():
    """C7: compiled catalog may only drop JP keys that are listed in the purge
    manifest (same-source/same-line adjudicated purges). Unmanifested drops fail."""
    if not in_repo():
        return {"ok": True, "warn": "not a git repo — monotonicity not enforceable"}
    cur = _catalog_keys(REPO_ROOT / CATALOG_REL)
    rc, out, _err = _git(["show", "HEAD:" + CATALOG_REL], cwd=REPO_ROOT)
    if rc != 0:
        return {"ok": True, "warn": "no HEAD catalog baseline — C7 not enforceable"}
    head_keys = set()
    for ln in out.splitlines():
        ln = ln.rstrip("\n")
        if ln.strip():
            p = ln.split("\t")
            if p:
                head_keys.add(_norm_jp(p[0]))
    dropped = head_keys - cur
    manifest = REPO_ROOT / MANIFEST_REL
    manifested = set()
    if manifest.exists():
        with open(manifest, "r", encoding="utf-8", errors="replace") as f:
            for ln in f:
                ln = ln.rstrip("\n")
                if ln and not ln.startswith("JP,") and not ln.startswith("JP\t"):
                    manifested.add(_norm_jp(ln.split(",")[0] if "," in ln else ln.split("\t")[0]))
    unmanifested = sorted(dropped - manifested)
    return {"ok": not unmanifested, "head": len(head_keys), "cur": len(cur),
            "dropped": len(dropped), "unmanifested": unmanifested[:10],
            "unmanifested_count": len(unmanifested)}


def check_c8_unit_admission():
    """C8: every unit file on disk must pass G9 admission (order sync, EN,
    provenance, release_status, register-backed ids) — manual JSON bypass is
    caught at closeout even if the watcher rejected it live."""
    import csv as _csv
    reg_ids = set()
    reg = REPO_ROOT / "management" / "project_registers" / "line_register.csv"
    if reg.exists():
        with open(reg, "r", encoding="utf-8-sig", errors="replace", newline="") as f:
            for row in _csv.DictReader(f):
                reg_ids.add((row.get("LINE_ID") or "").strip())
    bad = []
    for uf in sorted(UNITS_DIR.glob("*.json")):
        if uf.name.endswith(".bak"):
            continue
        try:
            import json as _json
            data = _json.loads(uf.read_text(encoding="utf-8"))
        except Exception as e:
            bad.append((uf.name, ["unparseable: %s" % e]))
            continue
        reasons = []
        if not isinstance(data, dict) or "lines" not in data:
            bad.append((uf.name, ["not a unit payload"]))
            continue
        lines = data.get("lines") or {}
        order = data.get("line_order") or []
        if set(order) != set(lines.keys()):
            reasons.append("line_order != lines keys")
        for lid, e in lines.items():
            if not isinstance(e, dict):
                reasons.append("%s not object" % lid); continue
            if not (e.get("raw") or "").strip(): reasons.append("%s empty raw" % lid)
            if not ((e.get("ed") or e.get("tr") or "").strip()): reasons.append("%s no EN" % lid)
            if e.get("release_status") != "included": reasons.append("%s not included" % lid)
            prov = e.get("provenance_note") or ""
            if not prov: reasons.append("%s no prov" % lid)
            elif reg_ids and lid not in reg_ids and "prov:" not in prov and "rec:" not in prov:
                reasons.append("%s unregistered w/o prov" % lid)
        if reasons:
            bad.append((uf.name, reasons[:6]))
    return {"ok": not bad, "bad_units": bad[:8], "bad_count": len(bad)}


def check_c9_no_empty_units():
    """C9: no unit file may exist with zero lines (shells from route splits are
    purged; empties mean the store was mutated without cleanup)."""
    empties=[]
    for uf in sorted(UNITS_DIR.glob("*.json")):
        if uf.name.endswith(".bak"):
            continue
        try:
            d=json.loads(uf.read_text(encoding="utf-8"))
        except Exception:
            continue
        if not (d.get("lines") or {}):
            empties.append(uf.name)
    return {"ok": not empties, "empty_units": empties}


def check_scope(patterns):
    """Scoped write contract: within a git repo, every changed path must match one
    of the allowed globs (fnmatch on the repo-relative path; a pattern also covers
    everything under it). Used to verify an agent batch stayed in its lane."""
    if not in_repo():
        return {"ok": True, "warn": "not a git repo — scope not enforceable"}
    from fnmatch import fnmatch as _fm
    rc, out, _err = _git(["status", "porcelain", "--untracked-files=all"])
    outside = []
    for ln in out.splitlines():
        if not ln.strip():
            continue
        p = ln[3:].strip().strip('"')  # porcelain: XY<space>path — keep leading space intact
        if " -> " in p:  # rename: check the new path
            p = p.split(" -> ")[-1].strip().strip('"')
        if any(_fm(p, g) or _fm(p, g.rstrip("/**") + "/**") or _fm(p, g.rstrip("/**") + "/")
               for g in patterns):
            continue
        outside.append(p)
    return {"ok": not outside, "outside_scope": outside, "scope": patterns}


def run_all(scope=None):
    r = {"c1_hygiene": check_c1(), "c2_submissions_tracked": check_c2(),
         "c3_journal": check_c3(), "c4_store_integrity": check_c4(),
         "c6_runtime_coverage": check_c6_runtime_coverage(),
         "c7_catalog_monotonicity": check_c7_catalog_monotonicity(),
         "c8_unit_admission": check_c8_unit_admission(),
         "c9_no_empty_units": check_c9_no_empty_units()}
    if scope:
        r["scope_write_contract"] = check_scope(scope)
    return r


def do_commit(msg):
    if not in_repo():
        print("not a git repo — nothing to commit")
        return 1
    rc, out, err = _git(["status", "--porcelain", "--", *AUDIT_DIRS])
    if not out.strip():
        print("audit trail already clean — nothing to commit")
        return 0
    _git(["add", "--", *AUDIT_DIRS])
    rc, out, err = _git(["commit", "-m", msg])
    print(out.strip() or err.strip())
    return 0 if rc == 0 else 1


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--commit", action="store_true",
                    help="git add + commit project/, history/, imports/ first")
    ap.add_argument("-m", "--message",
                    default="harness: commit audit trail (submissions/revisions/journal)")
    ap.add_argument("--scope",
                    help="comma-separated globs; every changed path must be inside one "
                         "(scoped write contract — verify an agent batch stayed in its lane)")
    ap.add_argument("--json", action="store_true")
    args = ap.parse_args()

    rc = 0
    if args.commit:
        rc |= do_commit(args.message)

    scope = [g.strip() for g in args.scope.split(",") if g.strip()] if args.scope else None
    results = run_all(scope)
    ok = all(r["ok"] for r in results.values())
    if args.json:
        print(json.dumps({"ok": ok, "checks": results}, indent=1, ensure_ascii=False))
    else:
        names = {"c1_hygiene": "C1 audit-trail hygiene",
                 "c2_submissions_tracked": "C2 submissions tracked",
                 "c3_journal": "C3 journal no interrupted ops",
                 "c4_store_integrity": "C4 store integrity",
                 "c6_runtime_coverage": "C6 runtime coverage (freeze)",
                 "c7_catalog_monotonicity": "C7 catalog monotonicity (manifest)",
                 "c8_unit_admission": "C8 unit admission (G9 validator)",
                 "c9_no_empty_units": "C9 no empty unit shells",
                 "scope_write_contract": "C5 scoped write contract"}
        for k, r in results.items():
            mark = "PASS" if r["ok"] else "FAIL"
            print(f"[{mark}] {names[k]}")
            if not r["ok"]:
                for key in ("dirty", "untracked_submissions", "pending", "missing", "extra",
                            "outside_scope"):
                    v = r.get(key)
                    if v:
                        for item in (v if isinstance(v, list) else [v])[:20]:
                            print("   ", item if isinstance(item, str) else json.dumps(item, ensure_ascii=False)[:160])
            if r.get("warn"):
                print("    (warn:", r["warn"], ")")
        print("HARNESS CHECK", "OK" if ok and rc == 0 else "FAILED")
    return 0 if ok and rc == 0 else 1


if __name__ == "__main__":
    raise SystemExit(main())