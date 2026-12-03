"""Record the AI approval council's advisory reviews (COUNCIL-01.001, owner decision D-COUNCIL-01-1).

Dev-time tool, not part of the embedded pipeline. The council is Claude: one reviewer per member
(formulation chemistry, safety and regulatory, quality and laboratory, cost and supply) reads the
evidence for one approval decision of one immutable formulation version and returns a verdict
with reasons. This tool appends those verdicts to `data/master/approval_council_reviews.json`.

The reviewer identity is always set here to an "ai:" id labelled advisory, whatever the input
says, so a council row can never carry a person's name. Rows are advisory only: the app shows
them next to the decision and never treats them as an approval, rejection or verification.

Input JSON: {"formulationId", "versionId", "targetStatus",
             "members": [{"member", "verdict", "reasons": [...], "evidence": [...]}]}

Usage: python approval_council.py <data_dir> <verdicts.json>
"""
from __future__ import annotations

import hashlib
import json
import os
import sys
from datetime import datetime, timezone
from typing import Any

COLLECTION = "approval_council_reviews"
MEMBERS = {
    "formulation_chemistry": "formulation chemistry",
    "safety_regulatory": "safety and regulatory",
    "quality_laboratory": "quality and laboratory",
    "cost_supply": "cost and supply",
}
VERDICTS = {"recommend_approve", "recommend_reject", "insufficient_evidence"}
TARGETS = {"pilot_approved", "production_approved"}


def _strings(value: Any, field: str, low: int, high: int, size: int) -> list[str]:
    if not isinstance(value, list) or not low <= len(value) <= high:
        raise ValueError(f"{field} must be a list of {low}-{high} items")
    out = [str(item).strip() for item in value]
    if any(not item or len(item) > size for item in out):
        raise ValueError(f"{field} items must be 1-{size} characters")
    return out


def build_rows(data_dir: str, request: dict[str, Any], reviewed_at: str) -> list[dict[str, Any]]:
    formulation_id = str(request.get("formulationId") or "").strip()
    version_id = str(request.get("versionId") or "").strip()
    target = request.get("targetStatus")
    if target not in TARGETS:
        raise ValueError(f"targetStatus must be one of {sorted(TARGETS)}")
    version_path = os.path.join(data_dir, "formulations", formulation_id, "versions", f"{version_id}.json")
    if not formulation_id or not version_id or not os.path.isfile(version_path):
        raise ValueError("the council reviews an existing saved formulation version only")
    rows = []
    for entry in request.get("members") or []:
        member = entry.get("member")
        if member not in MEMBERS:
            raise ValueError(f"unknown council member {member!r}")
        if entry.get("verdict") not in VERDICTS:
            raise ValueError(f"verdict must be one of {sorted(VERDICTS)}")
        row = {
            "schemaVersion": "1.0", "formulationId": formulation_id, "versionId": version_id,
            "targetStatus": target, "member": member, "verdict": entry["verdict"],
            "reasons": _strings(entry.get("reasons"), "reasons", 1, 20, 2000),
            "evidence": _strings(entry.get("evidence", []), "evidence", 0, 50, 500),
            "reviewer": {"userId": f"ai:claude-council/{member}",
                         "displayName": f"Claude council, {MEMBERS[member]} (AI review, advisory)"},
        }
        digest = hashlib.sha256(json.dumps(row, sort_keys=True, ensure_ascii=False).encode("utf-8")).hexdigest()
        rows.append({**row, "id": f"councilreview-{digest}", "code": f"councilreview-{digest}", "reviewedAt": reviewed_at})
    if not rows:
        raise ValueError("no council member verdicts given")
    return rows


def append_council_reviews(data_dir: str, request: dict[str, Any]) -> dict[str, int]:
    path = os.path.join(data_dir, "master", f"{COLLECTION}.json")
    existing = []
    if os.path.isfile(path):
        with open(path, encoding="utf-8") as handle:
            existing = json.load(handle)
    known = {row.get("id") for row in existing}
    reviewed_at = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    fresh = [row for row in build_rows(data_dir, request, reviewed_at) if row["id"] not in known]
    if fresh:
        os.makedirs(os.path.dirname(path), exist_ok=True)
        temporary = path + ".tmp"
        with open(temporary, "w", encoding="utf-8") as handle:
            json.dump(existing + fresh, handle, ensure_ascii=False, indent=2)
        os.replace(temporary, path)
    return {"existing": len(existing), "added": len(fresh)}


if __name__ == "__main__":
    with open(sys.argv[2], encoding="utf-8") as source:
        print(json.dumps(append_council_reviews(sys.argv[1], json.load(source))))
