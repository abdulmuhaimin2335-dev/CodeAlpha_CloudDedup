# CloudDedup

A serverless customer record deduplication workspace built for the CodeAlpha cloud computing internship. CloudDedup blocks exact duplicates and asks a reviewer to decide whether a close match represents a different customer.

[Open the live site](https://d3vda2zcjk911e.cloudfront.net/) · [Architecture and setup](docs/ARCHITECTURE.md) · [Verification](docs/VERIFICATION.md) · [Security limitations](SECURITY.md)

The landing page is public. Dashboard access is by invitation. Every authorized account shares one dataset, so use synthetic records only. No demo credentials are distributed.

## How a record moves through the system

1. Enter a name and email or preview a UTF-8 CSV with up to 50 rows. The browser sends JSON for the selected fields.
2. Lambda normalizes whitespace and case, then hashes the name and email together. An existing verified fingerprint produces a duplicate response.
3. A matching email or a name similarity of at least 85% queues the candidate for review. Approval stores a separate verified record and resolves the review in one transaction. Rejection closes the review without creating a verified record.
4. Search verified records, export filtered results, inspect recent activity and refresh counts. The dashboard supports keyboard navigation, dark mode and reduced motion.

## Run locally

Use Node.js 24 with npm. These commands start in the repository root. On Windows PowerShell, use `npm.cmd` if script execution is restricted.

```sh
cd frontend
npm ci --ignore-scripts
npm test
npm start
```

Open [localhost on port 3000](http://localhost:3000/) and stop the server with Ctrl+C. The first build fetches three [Fontshare](https://www.fontshare.com/licenses/itf-ffl) fonts and verifies their SHA-256 digests. The fonts are excluded from source control.

The production Cognito client accepts the CloudFront root only. For a local dashboard walkthrough use the isolated browser suite below. For interactive local authentication use a separate development stack and app client as described in [setup](docs/ARCHITECTURE.md).

## Test without AWS credentials

Run from the repository root with Python 3.10+ installed. The backend tests supply an in-memory table and stub the SDK before importing the real handler.

```sh
python -B -m unittest discover -s backend/tests -v
```

For the desktop and touch regressions, install Microsoft Edge and run the following from `frontend/` after the frontend install. The browser suite intercepts Cognito and API traffic and exercises the built site using synthetic fixtures. Expected failure scenarios include 401, 409 and 500 responses.

```sh
npm ci --prefix .qa --ignore-scripts
npm run build:production
npm run test:production
```

The build writes `release/<id>/site/` and a manifest, and records the ID in `release/current.txt`. Only the static site directory is served in production. Node runs locally for development, tests and building. None of these commands deploy anything.

## Repository map

| Path | Contents |
| --- | --- |
| [frontend/src](frontend/src) | HTML, CSS, JavaScript, SVG, Cognito and API client |
| [frontend/test](frontend/test) | Unit tests for authentication, request handling, CSV and validation |
| [frontend/.qa](frontend/.qa) | Isolated Edge workflows and a separate opt-in production check |
| [backend/lambda_function.py](backend/lambda_function.py) | Python handler from the deployed Lambda package |
| [backend/tests](backend/tests) | Offline tests of the handler, conflicts, batch processing and activity |
| [backend/verify_exports.py](backend/verify_exports.py) | Local comparison against private Lambda and API Gateway exports |

This repository contains application source and setup instructions. AWS resources are managed separately. Review [SECURITY.md](SECURITY.md) before connecting any deployment to real customer data.
