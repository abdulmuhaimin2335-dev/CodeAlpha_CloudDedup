# Verification report · 18 December 2026

**PASS for production login and route authorization.** The live checks intentionally stop before any customer write. The offline tests cover successful inserts, bulk processing and review outcomes. See [remaining limitations](../SECURITY.md).

## Deployment parity

- The public homepage and all nine deployed files matched the SHA-256 manifest for `75b497a2682eded7`. A clean frontend install reproduced this 177,030-byte static build.
- The Lambda console export contained a single 14,476-byte `lambda_function.py`. The copy in this repository is byte-identical. Its SHA-256 digest is `9f20209f149320aa5b3182368d336758b794e349e07cb147f44ebde8a7ff53c3`. The earlier handover differed in presentation but parsed to the same Python syntax tree.
- The API Gateway OpenAPI export came from the deployed default stage. All seven protected methods use the same JWT authorizer, configured issuer, public app client audience and `openid`. Each method points to the same unqualified Lambda function. The public health route has no authorizer.

## Live results

Cognito issued a token after interactive sign-in. The access token sent by the app had the expected issuer, client, expiry, token type and `openid` scope. The callback URL was clean, browser storage was empty, and the verified and pending counts agreed with their list responses. Logout redirected home, cleared the dashboard and left browser storage empty.

| Route | Anonymous | Authenticated | Result |
| --- | --- | --- | --- |
| GET /stats | 401 | 200 | PASS |
| GET /records | 401 | 200 | PASS |
| GET /reviews | 401 | 200 | PASS |
| GET /activity | 401 | 200 | PASS |
| POST /records | 401 | 400 from JSON guard | PASS for authorization |
| POST /reviews | 401 | 400 from JSON guard | PASS for authorization |
| POST /bulk | 401 | 400 from JSON guard | PASS for authorization |
| GET /health | 200 | Public | PASS |

All eight browser preflights returned 204 and allowed the deployed origin. Authenticated POST probes sent a single opening brace as bytes. The first test attempt used a string which Playwright serialized as a JSON string. A loopback test reproduced this behavior. The corrected run checked the specific `Invalid JSON.` response and CORS on all three methods. Lambda rejects that input before any table call. Statistics and activity matched before and after the probes.

No valid production write was attempted. No alternate valid access token missing the required scope was available for a negative runtime test. The deployment export confirms the scope configuration. No production load test, real token expiry wait or account enrollment test was performed.

## Offline regression results

| Suite | Result |
| --- | --- |
| Frontend Node tests | 23 passed |
| Lambda unit tests with a paginated in-memory table | 10 passed |
| Isolated release workflows in Edge | Desktop and touch passed |
| Accessibility spot checks | No automated violations reported for landing and login at 390 and 1440 pixels |
| npm audit | Zero reported advisories in the frontend and QA lockfiles at check time |

The browser fixtures exercise authorization errors, theme changes, search, CSV export escaping, import preview, duplicate handling, review confirmation and session cleanup. Simulated responses do not establish DynamoDB transaction behavior. The checks do not certify accessibility or guarantee security.

## Repeat the checks

Follow [the local test commands](../README.md) first. For a local comparison, download the Lambda function ZIP and the deployed stage’s OpenAPI JSON with API Gateway extensions. Keep both outside the repository. From the repository root run the following with your own private file paths.

```sh
python -B backend/verify_exports.py /path/to/function.zip /path/to/stage.json
```

The comparison reads the archives and configuration locally. It does not execute the downloaded package. The check is specific to the current app client, route set, authorizer and function name.

Only the deployment owner or an authorized tester should run the optional live check. First confirm the frontend settings and the handler’s early JSON rejection still match the deployment. From `frontend/` with QA dependencies installed, run the following and sign in privately in Edge.

```sh
node .qa/live.mjs --verify-production
```

The live script blocks ordinary dashboard writes and sends only the three explicit non-writing POST probes. It uses the short-lived bearer credential in memory, outputs status checks, and signs out after the checks. It is excluded from the default test commands. Use a dedicated test account and avoid parallel database work when comparing before and after results.
