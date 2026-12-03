"""AI approval council recorder tests (COUNCIL-01.001)."""
from __future__ import annotations

import json
import os
import tempfile
import unittest

import approval_council as council


def _request(**overrides):
    request = {
        "formulationId": "f1", "versionId": "v1", "targetStatus": "pilot_approved",
        "members": [{"member": "safety_regulatory", "verdict": "recommend_reject",
                     "reasons": ["No GHS review on record."], "evidence": ["ghs_classification_reviews: none"],
                     "reviewer": {"userId": "owner", "displayName": "Owner"}}],
    }
    request.update(overrides)
    return request


class ApprovalCouncilTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.data = self.tmp.name
        os.makedirs(os.path.join(self.data, "formulations", "f1", "versions"))
        with open(os.path.join(self.data, "formulations", "f1", "versions", "v1.json"), "w") as handle:
            json.dump({"id": "v1"}, handle)

    def tearDown(self):
        self.tmp.cleanup()

    def _rows(self):
        with open(os.path.join(self.data, "master", "approval_council_reviews.json"), encoding="utf-8") as handle:
            return json.load(handle)

    def test_reviewer_is_always_an_advisory_ai_identity(self):
        self.assertEqual(council.append_council_reviews(self.data, _request()), {"existing": 0, "added": 1})
        reviewer = self._rows()[0]["reviewer"]
        self.assertEqual(reviewer["userId"], "ai:claude-council/safety_regulatory")
        self.assertIn("advisory", reviewer["displayName"])

    def test_same_verdict_is_recorded_once(self):
        council.append_council_reviews(self.data, _request())
        self.assertEqual(council.append_council_reviews(self.data, _request()), {"existing": 1, "added": 0})

    def test_refuses_unsaved_version_unknown_member_and_bad_target(self):
        for bad in (_request(versionId="v9"), _request(targetStatus="production"),
                    _request(members=[{"member": "owner", "verdict": "recommend_approve", "reasons": ["x"]}]),
                    _request(members=[{"member": "cost_supply", "verdict": "approved", "reasons": ["x"]}]),
                    _request(members=[{"member": "cost_supply", "verdict": "recommend_approve", "reasons": []}])):
            with self.assertRaises(ValueError):
                council.append_council_reviews(self.data, bad)
        self.assertFalse(os.path.exists(os.path.join(self.data, "master", "approval_council_reviews.json")))


if __name__ == "__main__":
    unittest.main()
