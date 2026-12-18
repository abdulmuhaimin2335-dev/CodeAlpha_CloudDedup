"""Offline tests for the exported handler. No AWS SDK, credentials or network required."""
import importlib.util
import json
import sys
import unittest
from copy import deepcopy
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch


class ClientError(Exception):
    def __init__(self, code):
        self.response = {"Error": {"Code": code}}


class MemoryTable:
    """Only the operations used by CloudDedup, with small pages to exercise pagination."""
    def __init__(self):
        self.rows = {}
        self.calls = 0

    def get_item(self, Key, ConsistentRead):
        self.calls += 1
        row = self.rows.get(Key["record_id"])
        return {"Item": deepcopy(row)} if row else {}

    def scan(self, ConsistentRead, ExclusiveStartKey=None):
        self.calls += 1
        ids = list(self.rows)
        start = 0 if not ExclusiveStartKey else ids.index(ExclusiveStartKey["record_id"]) + 1
        page = ids[start:start+3]
        result = {"Items": [deepcopy(self.rows[key]) for key in page]}
        if start + len(page) < len(ids):
            result["LastEvaluatedKey"] = {"record_id": page[-1]}
        return result

    def put_item(self, Item, ConditionExpression=None, **kwargs):
        self.calls += 1
        key = Item["record_id"]
        if ConditionExpression and key in self.rows:
            raise ClientError("ConditionalCheckFailedException")
        self.rows[key] = deepcopy(Item)

    def update_item(self, Key, ExpressionAttributeValues, ConditionExpression, **kwargs):
        self.calls += 1
        row = self.rows[Key["record_id"]]
        values = ExpressionAttributeValues
        if row["status"] != values[":pending"]:
            raise ClientError("ConditionalCheckFailedException")
        row.update(status=values.get(":approved") or values[":s"], resolved_at=values[":t"])

    def transact_write_items(self, TransactItems):
        before = deepcopy(self.rows)
        try:
            self.put_item(**TransactItems[0]["Put"])
            self.update_item(**TransactItems[1]["Update"])
        except ClientError:
            self.rows = before
            raise ClientError("TransactionCanceledException") from None


class HandlerTests(unittest.TestCase):
    original = {"name": "Asha Rao", "email": "asha@example.com"}
    near = {"name": "Asha Raoo", "email": "near@example.com"}

    def setUp(self):
        self.table = MemoryTable()
        db = SimpleNamespace(Table=lambda name: self.table, meta=SimpleNamespace(client=self.table))
        stubs = {
            "boto3": SimpleNamespace(resource=lambda service: db),
            "botocore": SimpleNamespace(),
            "botocore.exceptions": SimpleNamespace(ClientError=ClientError),
        }
        path = Path(__file__).resolve().parents[1] / "lambda_function.py"
        spec = importlib.util.spec_from_file_location("offline_handler", path)
        self.app = importlib.util.module_from_spec(spec)
        with patch.dict(sys.modules, stubs):
            spec.loader.exec_module(self.app)

    def request(self, path, data=None, status=200):
        event = {"rawPath": "/" + path,
                 "requestContext": {"http": {"method": "GET" if data is None else "POST"}}}
        if data is not None:
            event["body"] = data if isinstance(data, str) else json.dumps(data)
        result = self.app.lambda_handler(event, None)
        self.assertEqual(result["statusCode"], status)
        self.assertEqual(result["headers"]["Cache-Control"], "no-store")
        return json.loads(result["body"])

    def queue(self):
        self.request("records", self.original, 201)
        return self.request("records", self.near)["review_id"]

    def test_health_and_unknown_path(self):
        self.assertEqual(self.request("health")["status"], "operational")
        self.request("unknown", status=404)
        self.assertEqual(self.table.calls, 0)

    def test_live_probe_guard_precedes_all_table_access(self):
        for path in ["records", "reviews", "bulk"]:
            self.assertEqual(self.request(path, "{", 400), {"message": "Invalid JSON."})
            self.request(path, [], 400)
        self.assertEqual(self.table.calls, 0)

    def test_normalization_and_exact_duplicate(self):
        self.request("records", self.original, 201)
        result = self.request("records", {"name": " ASHA   Rao ", "email": "ASHA@example.com"}, 409)
        self.assertEqual(result["status"], "duplicate")
        self.assertEqual(len(self.request("records")["records"]), 1)
        self.assertEqual(self.request("stats")["duplicates_blocked"], 1)

    def test_invalid_rows_count_as_activity(self):
        for item in [{}, dict(self.original, name=" "), dict(self.original, email="bad"),
                     dict(self.original, name=5), dict(self.original, name="x"*151)]:
            self.request("records", item, 400)
        self.assertEqual(self.request("stats")["invalid_records"], 5)
        self.assertEqual(self.request("records")["records"], [])

    def test_fuzzy_queue_approve_and_replay(self):
        key = self.queue()
        review, = self.request("reviews")["reviews"]
        self.assertEqual(review["reason"], "Similar name")
        self.assertGreaterEqual(review["similarity"], 85)
        self.assertEqual(self.request("records", self.near, 409)["status"], "review_exists")
        decision = {"review_id": key, "decision": "approve"}
        self.assertEqual(self.request("reviews", decision)["status"], "approved")
        self.request("reviews", decision, 409)
        stats = self.request("stats")
        self.assertEqual((stats["unique_records"], stats["approved_reviews"], stats["pending_reviews"]), (2, 1, 0))

    def test_same_email_reject(self):
        self.request("records", self.original, 201)
        key = self.request("records", dict(self.original, name="Lin Feng"))["review_id"]
        self.assertEqual(self.request("reviews")["reviews"][0]["reason"], "Matching email")
        self.request("reviews", {"review_id": key, "decision": "reject"})
        self.assertEqual(self.request("reviews")["reviews"], [])
        self.assertEqual(self.request("stats")["rejected_reviews"], 1)
        self.assertEqual(len(self.request("records")["records"]), 1)

    def test_approval_conflict_preserves_pending(self):
        key = self.queue()
        self.app.store_verified(**self.near)
        self.request("reviews", {"review_id": key, "decision": "approve"}, 409)
        self.assertEqual(self.request("stats")["pending_reviews"], 1)

    def test_invalid_review(self):
        self.request("reviews", {"review_id": "x", "decision": "approve"}, 400)
        self.request("reviews", {"review_id": "REVIEW#missing", "decision": "reject"}, 404)

    def test_bulk_bounds_and_individual_outcomes(self):
        for rows in [[], [self.original]*51, None]:
            self.request("bulk", {"records": rows}, 400)
        self.assertEqual(self.table.calls, 0)
        result = self.request("bulk", {"records": [self.original, self.original, {}, self.near]})
        self.assertEqual(result["processed"], 4)
        self.assertEqual([r["status_code"] for r in result["results"]], [201, 409, 400, 200])
        self.assertEqual(len(self.request("activity")["activity"]), 4)

    def test_activity_page_limit_and_scan_pagination(self):
        self.request("bulk", {"records": [{}]*50})
        self.request("records", self.original, 201)
        self.assertEqual(len(self.request("activity")["activity"]), 50)
        self.assertEqual(self.request("stats")["invalid_records"], 50)
        self.assertEqual(self.request("stats")["unique_records"], 1)


if __name__ == "__main__":
    unittest.main()
