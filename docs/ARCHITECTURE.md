# Architecture and setup

```text
Browser ──HTTPS──> CloudFront ──origin access control──> private S3
   │
   ├──authorization code + PKCE──> Amazon Cognito
   │
   └──access token──> API Gateway HTTP API ──> Lambda ──> DynamoDB
```

The frontend requests `openid email` and passes the access token as a bearer credential. The ID token supplies identity claims. Short-lived redirect state uses session storage. The app keeps the access token in memory and requests a fresh login on reload. It verifies access through `GET /stats` before displaying the workspace.

## API contract

The seven protected routes use a JWT authorizer with the Cognito issuer, the public app client as audience, and the `openid` authorization scope. Cross-origin preflights are handled by API Gateway. The public health response describes the service and does not verify database connectivity.

| Method | Path | Request or result |
| --- | --- | --- |
| GET | `/health` | Public service and version |
| GET | `/stats` | Verified, duplicate, invalid, pending, approved, rejected and flagged counts |
| GET | `/records` | Verified records, newest first |
| POST | `/records` | Name and email. Returns 201 for unique, 200 for review, 409 for duplicate or existing review, 400 for invalid input |
| GET | `/reviews` | Pending reviews and matched record details |
| POST | `/reviews` | `review_id` and `decision` of `approve` or `reject`. A stale decision can return 409 |
| GET | `/activity` | Up to 50 recent events |
| POST | `/bulk` | `records` array with 1–50 rows. Inspect each row’s `status_code`, even on HTTP 200 |

**Example CSV for an isolated development dataset**

```csv
name,email
Asha Rao,asha@example.com
Asha Raoo,near@example.com
```

The second row should enter review when the first record is verified. A batch runs sequentially. Earlier accepted rows can persist if a later operation fails. Check the latest records before retrying. Even invalid record submissions can create activity entries.

## Reproduce in an independent AWS account

The steps below describe dependencies. Provisioning may incur charges and is separate from running the local tests.

1. Create the DynamoDB table `CloudDedupRecords` with a string partition key `record_id` and no sort key. The handler uses SHA-256 hex fingerprints for verified records, `REVIEW#` plus a fingerprint for reviews, and `ACTIVITY#` plus a UUID for activity. Restrict access to trusted identities.
2. Package `backend/lambda_function.py` at the ZIP root. Use a supported Lambda Python runtime with handler `lambda_function.lambda_handler`. The exported function uses the [runtime-provided boto3 and botocore](https://docs.aws.amazon.com/lambda/latest/dg/python-package.html). The SDK versions depend on the runtime. No layers or vendored SDK are present in the downloaded code. Grant the execution role log access and table-specific GetItem, PutItem, UpdateItem and Scan for the current logic. Review least privilege and test transaction permissions before rollout.
3. Create a Cognito pool and public browser client with no secret, authorization code grant, `openid` and `email`, and self-registration disabled. Configure the exact HTTPS site root with its trailing slash for callback and sign-out. Use a separate development client with `http://localhost:3000/` for local preview and a separate API authorizer and dataset.
4. Connect the routes above as Lambda proxy integrations using the HTTP API event format. Restrict invoke permissions to the intended API. Require the JWT authorizer on every protected method and explicitly require `openid`. Permit only intended origins, GET, POST, OPTIONS, Authorization and Content-Type. Set route throttles appropriate to workload and budget.
5. Change the four **public** identifiers in [config.js](../frontend/src/config.js) for your own stack. Use the API origin without a trailing slash, the Cognito issuer matching the pool, the hosted login origin and the public client ID. Never place credentials or secrets in the frontend. Review the live QA origin separately before operating a fork.
6. Generate the static release. Use a private S3 REST origin, Block Public Access, owner-enforced ownership and CloudFront origin access control. Limit the bucket policy to CloudFront GetObject from the intended distribution ARN. Use `index.html` as default root, redirect HTTP to HTTPS and apply the manifest’s recommended headers and cache metadata. Keep manifests and deployment ZIPs outside the served directory.
7. Check the actual responses against [the security notes](../SECURITY.md). Validate the deployment independently of any local fixture tests. Configure and verify billing notifications before sharing the site.
