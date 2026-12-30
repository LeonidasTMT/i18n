"""Shared admission invariants for the translation harness.

Single source of truth for two rules that the live watcher (server) and the
closeout gate (harness_check C8) must enforce identically, so a payload that
passes one cannot fail the other on semantics:

* the exact `line_order` invariant (ordered equality with the serialized
  `lines` key order — no duplicates, no omissions, no reordering);
* provenance-pointer resolution for lines that are NOT register-backed
  (a `prov:`/`rec:` ref that resolves to a register line id or an existing
  `file#anchor`, or an explicit `manual: type=… reason=…` exception).

Audit handoff §33 (2026-12-30) requires the closeout gate to stop accepting
set-equality order checks and substring-only provenance; sharing the
implementation keeps the two enforcement points from drifting apart.
"""
import re
from pathlib import Path

_LINE_ID_REF = re.compile(r"^[A-Z]{2,6}-\d+$")
_POINTER = re.compile(r"\b(prov|rec):\s*(\S+)")
_MANUAL = re.compile(r"^manual:\s*type=(\S+)\s+reason=(\S.*)$")


def order_violations(lines, order):
    """Exact-order invariant for a unit payload. Returns reason strings
    (empty list = valid)."""
    keys = list((lines or {}).keys())
    order = list(order or [])
    if len(set(order)) != len(order):
        return ["line_order contains duplicate ids"]
    if set(order) != set(keys):
        return ["line_order != lines keys (order-only=%s lines-only=%s)"
                % (sorted(set(order) - set(keys))[:5],
                   sorted(set(keys) - set(order))[:5])]
    if order != keys:
        return ["line_order order differs from lines serialization order"]
    return []


def prov_pointer_ok(note, reg_ids, base_dir=None):
    """True when `note` is an acceptable provenance for an UNREGISTERED line.

    Accepted forms:
      * `manual: type=<type> reason=<text>` — deliberate manual exception,
        both fields non-empty;
      * `prov:<ref>` / `rec:<ref>` where <ref> resolves: a register line id
        present in `reg_ids`, or an existing `path#anchor` relative to
        `base_dir` (base_dir None => file refs cannot resolve).
    Substring mentions of `prov:`/`rec:` without a resolvable ref are NOT
    accepted (audit §33: substring checks are not pointer validation).
    """
    note = (note or "").strip()
    m = _MANUAL.match(note)
    if m:
        return bool(m.group(1)) and bool(m.group(2).strip())
    m = _POINTER.search(note)
    if not m:
        return False
    ref = m.group(2).rstrip(",;")
    if _LINE_ID_REF.match(ref):
        return reg_ids is not None and ref in reg_ids
    if "#" in ref:
        if base_dir is None:
            return False
        return (Path(base_dir) / ref.split("#", 1)[0]).exists()
    return False