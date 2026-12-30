#!/usr/bin/env python3
"""Canonical ↔ distribution sync contract for the translation harness (audit §9).

`harness/` is canonical; `template/management/dashboard/` is the distribution
copy a new project starts from. The two used to drift while carrying the same
VERSION stamp. This tool makes the relationship verifiable:

    python harness/sync_template.py --check   # verify manifest hashes + parity
    python harness/sync_template.py --sync    # copy canonical → template,
                                              # then run the test suite in BOTH

MANIFEST lists the files that must be byte-identical (source, tests, README,
VERSION). Files outside the manifest (store data, history, exports, releases,
config) are project-local and never copied. After --sync the two trees are
identical, so an identical VERSION stamp is honest; if the copy ever lags
again, --check fails loudly instead of the VERSION lying.
"""
import argparse
import hashlib
import shutil
import subprocess
import sys
from pathlib import Path

CANON = Path(__file__).resolve().parent
TMPL = CANON.parent / "template" / "management" / "dashboard"

MANIFEST = [
    "harness_check.py",
    "harness.py",
    "qc_scan.py",
    "qc_show.py",
    "sync_template.py",
    "harness.config.example.json",
    "run_server.bat",
    "README.md",
    "VERSION",
    "app/server.py",
    "app/git_adapter.py",
    "app/lint.py",
    "app/provenance.py",
    "app/import_adapters/__init__.py",
    "app/import_adapters/csv.py",
    "app/import_adapters/json.py",
    "app/import_adapters/tsv.py",
    "app/frontend/app.js",
    "app/frontend/index.html",
    "app/frontend/styles.css",
    "tests/test_harness.py",
]


def _sha(p):
    return hashlib.sha256(p.read_bytes()).hexdigest()


def check():
    drift = []
    for rel in MANIFEST:
        a, b = CANON / rel, TMPL / rel
        if not a.exists():
            drift.append("canonical missing: %s" % rel)
            continue
        if not b.exists():
            drift.append("template missing: %s" % rel)
            continue
        if _sha(a) != _sha(b):
            drift.append("hash drift: %s" % rel)
    return drift


def _run_tests(where):
    r = subprocess.run([sys.executable, "-m", "pytest", "tests/test_harness.py", "-q"],
                       cwd=str(where), capture_output=True,
                       encoding="utf-8", errors="replace")
    tail = [ln for ln in (r.stdout or "").splitlines() if ln.strip()][-1:]
    return r.returncode, (tail[0] if tail else "no output")


def sync():
    for rel in MANIFEST:
        src = CANON / rel
        if not src.exists():
            print("SKIP (canonical missing):", rel)
            continue
        dst = TMPL / rel
        dst.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(src, dst)
        print("copied", rel)
    ok = True
    for where in (CANON, TMPL):
        rc, summary = _run_tests(where)
        print("pytest in %s: %s" % (where.name, summary))
        ok = ok and rc == 0
    return 0 if ok else 1


def main():
    ap = argparse.ArgumentParser()
    g = ap.add_mutually_exclusive_group(required=True)
    g.add_argument("--check", action="store_true",
                   help="verify manifest hashes + VERSION/README parity")
    g.add_argument("--sync", action="store_true",
                   help="copy canonical → template, then test both trees")
    args = ap.parse_args()
    if args.check:
        drift = check()
        for d in drift:
            print("DRIFT", d)
        print("SYNC", "OK - %d manifest files identical" % len(MANIFEST)
              if not drift else "FAILED (%d)" % len(drift))
        return 0 if not drift else 1
    return sync()


if __name__ == "__main__":
    raise SystemExit(main())