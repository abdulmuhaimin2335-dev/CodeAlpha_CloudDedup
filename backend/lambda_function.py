
import json
import boto3
import hashlib
import re
import logging
import uuid
import os

from datetime import datetime, timezone
from difflib import SequenceMatcher
from decimal import Decimal
from botocore.exceptions import ClientError

# CLOUDDEDUP V2 - CONFIGURATION

TABLE_NAME = "CloudDedupRecords"
SIMILARITY_THRESHOLD = 0.85
MAX_BATCH_SIZE = 50

dynamodb = boto3.resource("dynamodb")
table = dynamodb.Table(TABLE_NAME)

logger = logging.getLogger()
logger.setLevel(logging.INFO)


def timestamp():
    return datetime.now(timezone.utc).isoformat()


def serialize(value):
    if isinstance(value, Decimal):
        return float(value)
    raise TypeError("Unsupported data type")


def response(code, data):
    return {
        "statusCode": code,
        "headers": {
            "Content-Type": "application/json",
            "Cache-Control": "no-store"
        },
        "body": json.dumps(data, default=serialize)
    }


def normalize(value):
    return " ".join(value.strip().lower().split())


def fingerprint(name, email):
    content = json.dumps(
        [normalize(name), normalize(email)],
        separators=(",", ":")
    )
    return hashlib.sha256(content.encode()).hexdigest()


def validate(data):
    if not isinstance(data, dict):
        return "Invalid record format."

    name = data.get("name", "")
    email = data.get("email", "")

    if not isinstance(name, str) or not isinstance(email, str):
        return "Name and email must be strings."

    if not name.strip() or len(name) > 150:
        return "Invalid name."

    if len(email) > 254 or not re.fullmatch(
        r"[^@\s]+@[^@\s]+\.[^@\s]+",
        email.strip()
    ):
        return "Invalid email address."

    return None


def get_items():
    result = table.scan(ConsistentRead=True)
    items = result.get("Items", [])

    while "LastEvaluatedKey" in result:
        result = table.scan(
            ExclusiveStartKey=result["LastEvaluatedKey"],
            ConsistentRead=True
        )
        items.extend(result.get("Items", []))

    return items


def verified_records(items):
    return [
        item for item in items
        if item.get("entity_type", "record") == "record"
        and item.get("status") == "verified"
    ]


def log_activity(action, message):
    try:
        table.put_item(Item={
            "record_id": "ACTIVITY#" + str(uuid.uuid4()),
            "entity_type": "activity",
            "action": action,
            "message": message,
            "created_at": timestamp()
        })
    except ClientError:
        logger.exception("Activity logging failed")


def store_verified(name, email):
    record_id = fingerprint(name, email)

    item = {
        "record_id": record_id,
        "entity_type": "record",
        "name": name,
        "email": email,
        "status": "verified",
        "created_at": timestamp()
    }

    try:
        table.put_item(
            Item=item,
            ConditionExpression="attribute_not_exists(record_id)"
        )
        return item

    except ClientError as error:
        if error.response["Error"]["Code"] == \
                "ConditionalCheckFailedException":
            return None
        raise


def process_record(data):
    error = validate(data)

    if error:
        log_activity("invalid", error)
        return 400, {
            "status": "invalid",
            "message": error
        }

    name = data["name"].strip()
    email = normalize(data["email"])
    record_id = fingerprint(name, email)

    existing = table.get_item(
        Key={"record_id": record_id},
        ConsistentRead=True
    )

    if "Item" in existing:
        log_activity("duplicate", "Exact duplicate blocked.")
        return 409, {
            "status": "duplicate",
            "message": "Exact duplicate detected."
        }

    records = verified_records(get_items())
    matches = []

    for record in records:
        score = SequenceMatcher(
            None,
            normalize(name),
            normalize(record["name"])
        ).ratio()

        email_match = email == normalize(record["email"])

        if email_match or score >= SIMILARITY_THRESHOLD:
            matches.append((email_match, score, record))

    if matches:
        email_match, score, matched = max(
            matches,
            key=lambda match: (match[0], match[1])
        )

        review_id = "REVIEW#" + record_id

        review = {
            "record_id": review_id,
            "entity_type": "review",
            "name": name,
            "email": email,
            "status": "pending",
            "matched_record_id": matched["record_id"],
            "matched_name": matched["name"],
            "matched_email": matched["email"],
            "similarity": Decimal(str(round(score * 100, 2))),
            "reason": "Matching email" if email_match
                      else "Similar name",
            "created_at": timestamp()
        }

        try:
            table.put_item(
                Item=review,
                ConditionExpression="attribute_not_exists(record_id)"
            )
        except ClientError as error:
            if error.response["Error"]["Code"] == \
                    "ConditionalCheckFailedException":
                return 409, {
                    "status": "review_exists",
                    "message": "This record has already been reviewed or queued.",
                    "review_id": review_id
                }
            raise

        log_activity("review", "Potential duplicate flagged.")

        return 200, {
            "status": "review",
            "message": "Potential duplicate detected.",
            "review_id": review_id,
            "name_similarity": round(score * 100, 2),
            "matched_record_id": matched["record_id"]
        }

    item = store_verified(name, email)

    if item is None:
        log_activity("duplicate", "Exact duplicate blocked.")
        return 409, {
            "status": "duplicate",
            "message": "Record already exists."
        }

    log_activity("unique", "Unique record accepted.")

    return 201, {
        "status": "unique",
        "message": "Unique record successfully stored.",
        "record_id": item["record_id"]
    }


def get_records():
    records = verified_records(get_items())

    records.sort(
        key=lambda item: item.get("created_at", ""),
        reverse=True
    )

    return response(200, {"records": records})


def get_reviews():
    reviews = [
        item for item in get_items()
        if item.get("entity_type") == "review"
        and item.get("status") == "pending"
    ]

    reviews.sort(
        key=lambda item: item.get("created_at", ""),
        reverse=True
    )

    return response(200, {"reviews": reviews})


def resolve_review(data):
    review_id = data.get("review_id", "")
    decision = data.get("decision", "")

    if not isinstance(review_id, str) or \
            not review_id.startswith("REVIEW#") or \
            decision not in ["approve", "reject"]:
        return response(400, {
            "message": "Invalid review request."
        })

    review = table.get_item(
        Key={"record_id": review_id},
        ConsistentRead=True
    ).get("Item")

    if not review:
        return response(404, {
            "message": "Review not found."
        })

    if review.get("status") != "pending":
        return response(409, {
            "message": "Review already resolved."
        })

    if decision == "approve":
        record_id = fingerprint(
            review["name"], review["email"]
        )

        record = {
            "record_id": record_id,
            "entity_type": "record",
            "name": review["name"],
            "email": review["email"],
            "status": "verified",
            "created_at": timestamp()
        }

        try:
            dynamodb.meta.client.transact_write_items(
                TransactItems=[
                    {
                        "Put": {
                            "TableName": TABLE_NAME,
                            "Item": record,
                            "ConditionExpression":
                                "attribute_not_exists(record_id)"
                        }
                    },
                    {
                        "Update": {
                            "TableName": TABLE_NAME,
                            "Key": {"record_id": review_id},
                            "UpdateExpression":
                                "SET #s = :approved, resolved_at = :t",
                            "ConditionExpression": "#s = :pending",
                            "ExpressionAttributeNames": {
                                "#s": "status"
                            },
                            "ExpressionAttributeValues": {
                                ":approved": "approved",
                                ":pending": "pending",
                                ":t": timestamp()
                            }
                        }
                    }
                ]
            )
        except ClientError as error:
            if error.response["Error"]["Code"] == \
                    "TransactionCanceledException":
                return response(409, {
                    "message": "Review changed or record already exists."
                })
            raise

        new_status = "approved"

    else:
        try:
            table.update_item(
                Key={"record_id": review_id},
                UpdateExpression="SET #s = :s, resolved_at = :t",
                ConditionExpression="#s = :pending",
                ExpressionAttributeNames={"#s": "status"},
                ExpressionAttributeValues={
                    ":s": "rejected",
                    ":pending": "pending",
                    ":t": timestamp()
                }
            )
        except ClientError as error:
            if error.response["Error"]["Code"] == \
                    "ConditionalCheckFailedException":
                return response(409, {
                    "message": "Review already resolved."
                })
            raise

        new_status = "rejected"

    log_activity(
        new_status,
        "Manual review " + new_status + "."
    )

    return response(200, {
        "status": new_status,
        "message": "Review successfully " + new_status + "."
    })


def get_stats():
    items = get_items()

    records = verified_records(items)

    reviews = [
        item for item in items
        if item.get("entity_type") == "review"
    ]

    activities = [
        item for item in items
        if item.get("entity_type") == "activity"
    ]

    duplicates = sum(
        item.get("action") == "duplicate"
        for item in activities
    )

    invalid = sum(
        item.get("action") == "invalid"
        for item in activities
    )

    pending = sum(
        item.get("status") == "pending"
        for item in reviews
    )

    approved = sum(
        item.get("status") == "approved"
        for item in reviews
    )

    rejected = sum(
        item.get("status") == "rejected"
        for item in reviews
    )

    return response(200, {
        "unique_records": len(records),
        "duplicates_blocked": duplicates,
        "pending_reviews": pending,
        "approved_reviews": approved,
        "rejected_reviews": rejected,
        "invalid_records": invalid,
        "total_flagged": len(reviews)
    })


def get_activity():
    activities = [
        item for item in get_items()
        if item.get("entity_type") == "activity"
    ]

    activities.sort(
        key=lambda item: item.get("created_at", ""),
        reverse=True
    )

    return response(200, {
        "activity": activities[:50]
    })


def bulk_process(data):
    records = data.get("records", [])

    if not isinstance(records, list) or \
            not 1 <= len(records) <= MAX_BATCH_SIZE:
        return response(400, {
            "message": "Submit between 1 and 50 records."
        })

    results = []

    for index, record in enumerate(records):
        code, result = process_record(record)

        results.append({
            "row": index + 1,
            "status_code": code,
            **result
        })

    return response(200, {
        "processed": len(results),
        "results": results
    })


def lambda_handler(event, context):
    try:
        request_context = event.get("requestContext", {})

        method = request_context.get("http", {}).get(
            "method",
            event.get("httpMethod", "POST")
        )

        path = event.get(
            "rawPath",
            event.get("path", "/records")
        ).rstrip("/") or "/"

        raw_body = event.get("body")

        if raw_body is None:
            data = event if not request_context else {}

        elif isinstance(raw_body, str):
            try:
                data = json.loads(raw_body)
            except json.JSONDecodeError:
                return response(400, {
                    "message": "Invalid JSON."
                })

        else:
            data = raw_body

        if not isinstance(data, dict):
            return response(400, {
                "message": "Invalid request format."
            })

        if method == "GET" and path == "/health":
            return response(200, {
                "service": "CloudDedup",
                "version": "2.0",
                "status": "operational"
            })

        if method == "POST" and path == "/records":
            code, result = process_record(data)
            return response(code, result)

        if method == "GET" and path == "/records":
            return get_records()

        if method == "GET" and path == "/reviews":
            return get_reviews()

        if method == "POST" and path == "/reviews":
            return resolve_review(data)

        if method == "GET" and path == "/stats":
            return get_stats()

        if method == "GET" and path == "/activity":
            return get_activity()

        if method == "POST" and path == "/bulk":
            return bulk_process(data)

        return response(404, {
            "message": "Endpoint not found."
        })

    except Exception:
        logger.exception("CloudDedup request failed")

        return response(500, {
            "status": "error",
            "message": "Internal server error."
        })
