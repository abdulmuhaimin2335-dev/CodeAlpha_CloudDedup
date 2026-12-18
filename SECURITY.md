# Security and operational limits

CloudDedup is an invitation-only demonstration with one shared dataset. Use synthetic data. An authorized user can read, export and review records across that dataset. Do not use this installation to hold confidential customer information.

## Access controls

- The deployed HTTP API definition requires a Cognito JWT and `openid` on seven routes. [API Gateway checks the token’s scopes](https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api-jwt-authorizer.html). This common scope does not distinguish readers from reviewers. Separate read, write and review permissions and enforce ownership on the backend before allowing multiple independent organizations.
- The Lambda relies on API Gateway for authentication. Restrict direct invoke grants, function URLs and other ingress paths. The offline handler tests bypass the gateway intentionally.
- Public registration was disabled at the last console review. **MFA enrollment is unconfirmed.** The earlier user pool view showed no MFA enforcement. Verify the current policy and actual enrollment separately, including the AWS administrator’s MFA. Consider [authenticator-app MFA](https://docs.aws.amazon.com/cognito/latest/developerguide/user-pool-settings-mfa-totp.html) and test recovery first.
- Logging out clears the application session and redirects through Cognito. Previously issued bearer tokens can remain usable until expiry. Keep lifetimes short and protect against script injection. A previous hosted sign-in attempt reported a CSRF validation error. Its cause was not established. Start a fresh sign-in from the app if it recurs and keep CSRF checks enabled.
- The deployed CORS list includes localhost on port 3000 and the production site. Review whether localhost is still needed. The earlier production Cognito redirect list was limited to the production site. CORS controls browser access and cannot replace authorization.

## Production response headers

| Header | Observed on the public homepage | Recommended policy |
| --- | --- | --- |
| Strict-Transport-Security | `max-age=31536000` | Retain |
| X-Content-Type-Options | `nosniff` | Retain |
| X-Frame-Options | `SAMEORIGIN` | `DENY` if embedding is unnecessary |
| Referrer-Policy | `strict-origin-when-cross-origin` | `no-referrer` |
| Content-Security-Policy | Missing as an HTTP header | Use [policy.js](frontend/policy.js) with `frame-ancestors 'none'` |
| Permissions-Policy | Missing | Disable unused camera, microphone, location and payment features |

HTML includes a meta CSP and no-referrer policy. The response still lacks the custom CSP and Permissions-Policy headers. The production build manifest describes the target configuration. Local fixture tests serve these target headers, while CloudFront serves the values above. Before applying a [CloudFront response headers policy](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/understanding-response-headers-policies.html), confirm the Cognito and API origins in `connect-src` and test callback, logout and dashboard requests.

## Data, resilience and cost

- **DynamoDB deletion protection was off** at the last console check. Consider [enabling table deletion protection](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/WorkingWithTables.Basics.html) after approval. It does not prevent item deletion or overwrites. Point-in-time recovery was also off. Assess restore requirements and cost independently.
- Reads and similarity checks can scan the entire table, sometimes once per input row. The activity response shows only 50 events but scans before trimming. For larger workloads, index common lookups, narrow candidate searches, paginate responses and track consumed capacity. Concurrent fuzzy matches may race. Exact inserts use conditional writes.
- Approval is transactional, but the separate activity event can fail. Statistics derived from events can undercount. CSV batches are not atomic. Keep the 50-row limit and check results before resubmitting.
- Throttling and browser request limits reduce load. Neither is a hard spending ceiling. The earlier billing view showed a monthly budget with unverified email recipients. Recheck delivery, credit expiration and usage separately. [Budget notifications can lag](https://docs.aws.amazon.com/cost-management/latest/userguide/budgets-managing-costs.html).

## Handling reports and secrets

Send suspected security issues privately to the repository owner. Include the affected feature, approximate time and sanitized reproduction steps. Omit credentials, customer data, callback URLs, signed links, screenshots containing account identifiers, and raw logs. Rotate exposed credentials immediately. Keep raw AWS exports, browser session data and test artifacts out of version control. Public Cognito identifiers and the API origin are required by the browser and grant no AWS permissions on their own.
