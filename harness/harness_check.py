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
    """C3: journal integrity, fail-closed (audit §32).

    Semantics: a non-blank line that is not valid JSON is CORRUPTION (incl.
    a truncated final line) and fails; a `started` twice for one op_id is a
    `duplicate_started` anomaly and fails; a terminal event without a matching
    `started` is an `orphan_completion` anomaly and fails; a `started` with no
    terminal event is PENDING (an unfinished op blocks closeout but is
    reported as pending, not corrupt)."""
    if not JOURNAL.exists():
        return {"ok": True, "pending": [], "corrupt": [], "anomalies": []}
    pending = {}
    corrupt = []
    anomalies = []
    for no, ln in enumerate(JOURNAL.read_text(encoding="utf-8-sig").splitlines(), 1):
        ln = ln.strip()
        if not ln:
            continue
        try:
            e = json.loads(ln)
        except ValueError:
            corrupt.append("line %d: unparseable journal record (truncated?): %.60s"
                           % (no, ln))
            continue
        op = e.get("op_id")
        if e.get("status") == "started":
            if op in pending:
                anomalies.append("duplicate_started: op_id %s started twice "
                                 "without a terminal event" % op)
            pending[op] = e
        else:
            if op not in pending:
                anomalies.append("orphan_completion: op_id %s completed without "
                                 "a started record" % op)
            pending.pop(op, None)
    return {"ok": not pending and not corrupt and not anomalies,
            "pending": sorted(pending.values(), key=lambda e: e.get("ts", "")),
            "corrupt": corrupt, "anomalies": anomalies}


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
FREEZE_REL = "02. research/runtime_seen_freeze.tsv"      # legacy observation ledger
VERIFIED_REL = "02. research/verified_coverage.tsv"      # corroborated coverage
LEDGER_REL = "02. research/runtime_observations.tsv"     # append-only observations

import csv as _csvmod
import io as _io
import re as _re

_APP_DIR = Path(__file__).resolve().parent / "app"
if str(_APP_DIR) not in sys.path:
    sys.path.insert(0, str(_APP_DIR))
import provenance as _prov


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


VHEADER = ["jp_key", "status", "integrity", "provenance", "scope",
           "corroboration", "reason", "evidence_reconsidered", "replacement"]


def _parse_verified(path):
    """Parse the verified-coverage artifact (TSV, header row). Returns
    (rows, malformed). A row is malformed when its status is not
    verified/retracted, when a verified row lacks corroboration, or when a
    retracted row lacks reason/evidence (audit §34: a retraction must name why,
    what evidence was reconsidered, and what replaces it if anything)."""
    rows, malformed = [], []
    lines = [ln for ln in path.read_text(encoding="utf-8-sig",
                                         errors="replace").splitlines()
             if ln.strip()]
    if not lines:
        return rows, malformed
    header = [c.strip() for c in lines[0].split("\t")]
    if "jp_key" not in header or "status" not in header:
        return rows, ["header missing jp_key/status: %.60s" % lines[0]]
    idx = {name: i for i, name in enumerate(header)}
    for no, ln in enumerate(lines[1:], 2):
        parts = ln.split("\t")

        def get(name):
            i = idx.get(name)
            return parts[i].strip() if i is not None and i < len(parts) else ""

        rec = {"key": _norm_jp(get("jp_key")), "status": get("status"),
               "corroboration": get("corroboration"), "reason": get("reason"),
               "evidence": get("evidence_reconsidered"),
               "replacement": get("replacement")}
        if not rec["key"]:
            malformed.append("line %d: empty jp_key" % no)
        elif rec["status"] == "verified":
            if not rec["corroboration"]:
                malformed.append("line %d: verified row without corroboration" % no)
            else:
                rows.append(rec)
        elif rec["status"] == "retracted":
            if not rec["reason"] or not rec["evidence"]:
                malformed.append("line %d: retraction missing reason/"
                                 "evidence_reconsidered" % no)
            else:
                rows.append(rec)
        else:
            malformed.append("line %d: unknown status %r" % (no, rec["status"]))
    return rows, malformed


def check_c6_runtime_coverage():
    """C6 (audit §34 / §4.4): protect VERIFIED, corroborated coverage against
    accidental loss — raw runtime observations never force catalog inclusion.

    `verified_coverage.tsv` rows carry status/integrity/provenance/scope/
    corroboration per EXTRACTION.md §1. `status=retracted` rows (reason +
    evidence_reconsidered required) are excluded from the catalog requirement
    but MUST still appear in the append-only observation ledger, so an
    invalidated record stays historically visible. The legacy
    `runtime_seen_freeze.tsv`, when present without a verified artifact, is
    treated as ledger-only and does not enforce."""
    verified_path = REPO_ROOT / VERIFIED_REL
    ledger_path = REPO_ROOT / LEDGER_REL
    if not verified_path.exists():
        legacy = REPO_ROOT / FREEZE_REL
        if legacy.exists():
            n = sum(1 for ln in legacy.read_text(encoding="utf-8",
                                                 errors="replace").splitlines()
                    if ln.strip())
            return {"ok": True, "verified": 0, "retracted": 0, "ledger": n,
                    "warn": "legacy runtime freeze present (%d keys): treated "
                            "as observation ledger only — seed %s to activate "
                            "C6 protection" % (n, VERIFIED_REL)}
        return {"ok": True, "warn": "no verified coverage artifact — C6 not "
                                    "enforceable"}
    rows, malformed = _parse_verified(verified_path)
    if malformed:
        return {"ok": False, "malformed": malformed[:10],
                "malformed_count": len(malformed)}
    cat = _catalog_keys(REPO_ROOT / CATALOG_REL)
    verified = [r["key"] for r in rows if r["status"] == "verified"]
    retracted = [r["key"] for r in rows if r["status"] == "retracted"]
    missing = sorted(set(verified) - cat)
    ledger_keys = None
    if ledger_path.exists():
        ledger_keys = set()
        for ln in ledger_path.read_text(encoding="utf-8",
                                        errors="replace").splitlines():
            k = ln.split("\t")[0].strip()
            if k and k != "jp_key":
                ledger_keys.add(_norm_jp(k))
    ledger_missing = []
    if retracted and ledger_keys is None:
        return {"ok": False, "missing": missing, "retracted": len(retracted),
                "ledger_error": "retracted keys present but no observation "
                                "ledger (%s) — historical visibility unverifiable"
                                % LEDGER_REL}
    if retracted and ledger_keys is not None:
        ledger_missing = sorted(set(retracted) - ledger_keys)
    ok = not missing and not ledger_missing
    return {"ok": ok, "verified": len(verified), "retracted": len(retracted),
            "ledger": len(ledger_keys) if ledger_keys is not None else None,
            "catalog": len(cat), "missing": missing[:10],
            "missing_count": len(missing),
            "ledger_missing": ledger_missing[:10]}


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
    manifested, malformed = set(), []
    if manifest.exists():
        text = manifest.read_text(encoding="utf-8-sig", errors="replace")
        body = [ln for ln in text.splitlines() if ln.strip()]
        if body:
            delim = "\t" if "\t" in body[0] else ","
            rows = [r for r in _csvmod.reader(_io.StringIO(text),
                                              delimiter=delim) if any(r)]
            header = [c.strip().lower() for c in rows[0]]
            if "jp_key" not in header or "type" not in header:
                malformed.append("manifest header missing jp_key/type: %.60s"
                                 % body[0])
            else:
                i_key, i_type = header.index("jp_key"), header.index("type")
                i_reason = header.index("reason") if "reason" in header else None
                i_evid = (header.index("evidence_reconsidered")
                          if "evidence_reconsidered" in header else None)
                for no, r in enumerate(rows[1:], 2):
                    key = _norm_jp(r[i_key].strip()) if i_key < len(r) else ""
                    typ = (r[i_type].strip().lower() if i_type < len(r) else "")
                    reason = r[i_reason].strip() if i_reason is not None and i_reason < len(r) else ""
                    evid = (r[i_evid].strip() if i_evid is not None and i_evid < len(r) else "")
                    if not key:
                        malformed.append("manifest line %d: empty jp_key" % no)
                    elif typ not in ("purge", "retraction"):
                        malformed.append("manifest line %d: type %r not in "
                                         "purge/retraction" % (no, typ))
                    elif not reason:
                        malformed.append("manifest line %d: empty reason" % no)
                    elif typ == "retraction" and not evid:
                        malformed.append("manifest line %d: retraction without "
                                         "evidence_reconsidered" % no)
                    else:
                        manifested.add(key)
    if malformed:
        return {"ok": False, "malformed": malformed[:10],
                "malformed_count": len(malformed)}
    unmanifested = sorted(dropped - manifested)
    return {"ok": not unmanifested, "head": len(head_keys), "cur": len(cur),
            "dropped": len(dropped), "manifested": len(manifested),
            "unmanifested": unmanifested[:10],
            "unmanifested_count": len(unmanifested)}


def check_c8_unit_admission():
    """C8: every unit file on disk must pass G9 admission (order sync, EN,
    provenance, release_status, register-backed ids) — manual JSON bypass is
    caught at closeout even if the watcher rejected it live."""
    reg_ids = set()
    reg = REPO_ROOT / "management" / "project_registers" / "line_register.csv"
    if reg.exists():
        with open(reg, "r", encoding="utf-8-sig", errors="replace", newline="") as f:
            for row in _csvmod.DictReader(f):
                rid = (row.get("LINE_ID") or "").strip()
                if rid:
                    reg_ids.add(rid)
    unit_files = [uf for uf in sorted(UNITS_DIR.glob("*.json"))
                  if not uf.name.endswith(".bak")] if UNITS_DIR.exists() else []
    if not reg_ids:
        # audit §33: an empty/absent register is an explicit unseeded state —
        # with units on disk it must fail admission, never silently bypass the
        # register-backing check.
        if unit_files:
            return {"ok": False, "unseeded_register": True,
                    "warn": "line register absent/empty while %d unit file(s) "
                            "exist — seed management/project_registers/"
                            "line_register.csv" % len(unit_files)}
        return {"ok": True, "warn": "store not seeded — C8 not enforceable"}
    bad = []
    for uf in unit_files:
        try:
            data = json.loads(uf.read_text(encoding="utf-8"))
        except Exception as e:
            bad.append((uf.name, ["unparseable: %s" % e]))
            continue
        reasons = []
        if not isinstance(data, dict) or "lines" not in data:
            bad.append((uf.name, ["not a unit payload"]))
            continue
        lines = data.get("lines") or {}
        order = data.get("line_order") or []
        reasons.extend(_prov.order_violations(lines, order))
        for lid, e in lines.items():
            if not isinstance(e, dict):
                reasons.append("%s not object" % lid); continue
            if not (e.get("raw") or "").strip(): reasons.append("%s empty raw" % lid)
            if not ((e.get("ed") or e.get("tr") or "").strip()): reasons.append("%s no EN" % lid)
            if e.get("release_status") != "included": reasons.append("%s not included" % lid)
            prov = (e.get("provenance_note") or "").strip()
            if not prov:
                reasons.append("%s no prov" % lid)
            elif lid not in reg_ids and not _prov.prov_pointer_ok(
                    prov, reg_ids, REPO_ROOT):
                reasons.append("%s unregistered: provenance pointer does not "
                               "resolve (need resolvable prov:/rec: ref or "
                               "manual: type=… reason=…)" % lid)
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