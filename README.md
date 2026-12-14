# कृषी सेतू · Krushi Setu

**सुलभ प्रक्रिया. सक्षम अधिकारी. समृद्ध शेतकरी.**

A Marathi-first work queue for Maharashtra agricultural officers reviewing synthetic drip irrigation subsidy applications. Officers can identify overdue work, check inconsistent paperwork, record site visits on a phone and review a proposed sanction with a traceable history. The design targets repeated checks and report writing. These are unvalidated hypotheses.

Independent hiring prototype. No government affiliation, MahaDBT integration, beneficiary selection, Aadhaar authentication or payments. Use synthetic data only. No public deployment confirmed.

![Marathi officer dashboard](docs/dashboard.png)

<details><summary>Mobile inspection from the browser walkthrough</summary>
<img src="docs/inspection.png" width="320" alt="Mobile checklist and editable field report">
</details>

## Run locally

For a clean checkout with Docker Compose, from the repository root run the following. In an existing checkout keep your existing .env.

```sh
test -f .env || sed "s/^SECRET=$/SECRET=$(openssl rand -hex 32)/" .env.example > .env
docker compose up --build
```

Open [localhost:3000](http://localhost:3000). The API at [localhost:8000/docs](http://localhost:8000/docs) migrates the database and loads synthetic applications across multiple districts on demo startup. Rerunning the seed preserves existing work. The local sample password for each role is **Reviewer123!**. Set PASSWORD before the first seed to change it. Never reuse this password outside the local demo.

| Role | Email |
|---|---|
| Taluka | taluka@krushisetu.demo |
| Field | field@krushisetu.demo |
| District | district@krushisetu.demo |

### Account signup

In demo mode, choose **नवीन खाते तयार करा** or **Create a new account** on the login screen. Use a fictional name and email and a password of at least 10 characters and at most 72 UTF-8 bytes. Include an uppercase letter, a lowercase letter, a decimal digit and a punctuation mark or symbol. Enter a synthetic employee ID, mobile number, requested officer role and location. Public signup remains demo-only. Email ownership is unverified. A request stays pending without a session or officer permissions until an administrator verifies it. Rejected users can see the reason after entering valid credentials.

### Officer administration

Run `alembic upgrade head` in the configured backend environment. Migration 002 preserves existing officer roles and active status. On a new installation, run `python -m app.bootstrap_admin` once from that environment and enter an unused email, name and password at the prompts. The command refuses a second administrator or takeover of an existing email.

Sign in as the administrator and open **User management**. Filter by **Pending approval**, review the details, select the verified role and location, then approve or reject with a reason. **Create officer account** creates an immediately active officer. Admins can update access, deactivate or reactivate officers, and review account history. An officer with open inspections must finish them before a transfer. Deactivation revokes access immediately and leaves assigned work in place. Rejected accounts retain their identifiers.

Access policy follows the approved project role design in this change. See [account transitions](backend/app/accounts.py), [account and list permissions](backend/app/main.py) and [case permissions](backend/app/workflow.py). Field officers see their own assignments in their taluka, Taluka Officers see the whole taluka, and District Officers see every taluka in their district. District scope is resolved from the selected jurisdiction’s district. Available options come from the jurisdictions table. Administrators manage users only. Account updates check the current version, record an event and revoke sessions. The application decision sequence is unchanged.


New passwords use bcrypt at cost 12. The Argon2 dependency remains for legacy verification only. Successful login upgrades existing hashes when the password fits bcrypt’s 72-byte limit. Longer legacy passwords remain on their existing hash to avoid truncation.

### Native development

DATABASE_URL accepts `postgresql+psycopg2://`, `postgresql://` and `postgresql+asyncpg://`. Alembic uses psycopg2. The asynchronous API and seed use asyncpg with the same host, database and credentials. Compose uses its own database service. To use a local PostgreSQL instance on port 5432, run the native backend with the root environment file.

Use Node 24, Python 3.14, uv and PostgreSQL. Create an empty krushi_demo database and configure DATABASE_URL in .env or start only the Compose database with docker compose up -d db. Wait for readiness. The example assumes localhost port 5439. Keep ORIGIN aligned with the browser and API_ORIGIN aligned with FastAPI. In a shell that can source your local .env, run these commands.

```sh
set -a
. ./.env
set +a
cd backend
uv sync --frozen
source .venv/bin/activate
alembic upgrade head
python -m app.samples
uvicorn app.main:app --reload --no-access-log
```

In a second terminal from the repository root run

```sh
set -a
. ./.env
set +a
cd frontend
npm ci
npm run dev
```

For a disposable, loopback or Unix-socket database named krushi_demo only, RESET=krushi_demo python -m app.samples --reset clears workflow tables and reseeds. This deletes demo work. Old private files require separate cleanup. Do not run on shared databases.

## Run without cloud services

Document uploads and previews use local storage when `BUCKET` is empty. With Docker Compose, this storage is the `objects` volume. The application workflow can be reviewed with `GROQ_API_KEY` empty. Use the sample applications and synthetic documents for demonstrations.

## Groq setup

Set GROQ_API_KEY from [Groq Console](https://console.groq.com/keys) in the backend environment and use GROQ_MODEL=qwen/qwen3.8-27b. Leave AI_MODEL blank. Restart the backend. Never expose the key to the browser. Without a key, manual workflows remain available. See [Groq vision](https://console.groq.com/docs/vision) for supported image models.

## Five-minute review

1. Sign in as taluka. Switch to English if preferred. Review the approaching deadline on KS-1008, then search for **KS-1001**. Open each of four sample documents, choose Verified and save each review. Examine eligibility results and confirm verification.
2. Enter remarks and issue pre-sanction. Simulate invoice receipt. Mark the invoice verified, select the field officer and confirm assignment.
3. Sign out and enter as field. Open KS-1001 and start inspection. For this fictional successful installation answer Yes to the first four questions and No to discrepancies. Enter today's date, optional sample photo and observations. Save a draft. Enter or edit a report, then confirm and submit.
4. As taluka inspect the Decision tab and illustrative breakdown. Recommend. As district review evidence and approve. Inspect the history and read-only result.
5. Use KS-1015 for a different final decision or KS-1002 to return missing paperwork to document review. The demo resubmission supplies corrected sample evidence. AI is optional throughout.

## Domain and workflow

The [MahaDBT scheme card](https://mahadbt.maharashtra.gov.in/Farmer/SchemeData/SchemeData?str=E9DDFA703C38E51AC7B56240D6D84F28) describes prior consent, authorized purchase, installation and invoice submission. [Research notes](docs/domain-research.md) separate the portal's area limit, rates and 30-day window from simulated officer responsibilities. The demo uses 55% or 45% of the minimum of approved estimate, invoice and **illustrative ₹60,000 per hectare**. It cannot establish entitlement. Versioned configurations are in PostgreSQL, seeded from backend/app/samples.py. Human officers verify source evidence and decide.

```mermaid
flowchart LR
  Documents --> Consent --> Installation --> Invoice --> Inspection --> Recommendation --> District
  District --> Approved
  District --> Rejected
  District --> Correction
  Documents --> Correction
  Correction -->|Simulated resubmission| Documents
  Correction --> Invoice
  Correction --> Inspection
  Correction --> Recommendation
```

See the [transition matrix and API guide](docs/workflow.md) for correction targets and guards.

## Engineering choices

```mermaid
flowchart TD
  Browser[Marathi and English officer UI] --> Next[Next.js App Router]
  Next -->|Same-origin proxy| API[FastAPI]
  API --> Workflow[Role and version checks]
  Workflow --> DB[(PostgreSQL)]
  API --> Private[Local files or private S3]
  API --> Agent[Pydantic AI]
  Agent --> Tools[Scoped read-only evidence]
  Agent --> Provider[Groq]
  API --> DB
```

- **frontend/** contains strict TypeScript, Tailwind, the local Radix/CVA button, React Query, next-intl messages, Recharts and tests. Next.js provides routing, a same-origin boundary and a buildable frontend. Large Marathi controls and temporary tab drafts support field work with intermittent connectivity.
- **backend/app/** contains FastAPI routes, asyncpg transactions, workflow rules, AI and private storage. FastAPI shares typed validation with agent outputs. PostgreSQL provides foreign keys, NUMERIC, row locks and JSONB. Alembic uses SQLAlchemy with psycopg2. The cache fits alongside case records without another service. [Architecture, privacy and operational metrics](docs/architecture.md).
- **backend/evaluations/** holds fixtures and reports. Pydantic AI provides typed responses and bounded evidence tools for extraction, explanation, editable reports and review summaries. Deterministic checks keep eligibility and calculations reproducible. Only officers can sign off. [Model configuration, caching and limitations](docs/ai-design.md).
- **docs/** contains research, screenshots, operating notes and the [pilot protocol](docs/evaluation.md). Root Compose, render.yaml and .github/workflows/check.yml cover packaging and CI. See the [deployment runbook](docs/deployment.md) for Neon, private storage, Render and Vercel.

## Verification

Use isolated databases. The integration test modifies its fixtures, requires a fresh DATABASE_URL containing krushi_test and expects AI disabled initially. Set DEMO=true, SECRET, ORIGIN and PASSWORD as above. From backend with its virtual environment activated run

```sh
ruff check .
ruff format --check .
alembic upgrade head
python -m app.samples
python -m pytest -q
python -m evaluations.run
uv build
```

For opt-in live evaluation set GROQ_MODEL, GROQ_API_KEY and MR_TTF, then run python -m evaluations.run --live. This can incur charges. See [evaluation design](docs/evaluation.md). The [observed mock report](backend/evaluations/results/mock.md) covers fixture behavior only.

From frontend with API_ORIGIN set run

```sh
npm ci
npm run lint
npm test
npm run build
npx tsc --noEmit
npx playwright install chromium
npx playwright test
```

Playwright needs a running frontend and API pointed at a separate fresh demo with the same PASSWORD and ORIGIN, AI disabled and KS-1001 untouched. It advances that case to approval. CI demonstrates both database setups.

Local observations on 12 December 2026 — 3 pytest tests passed, including PostgreSQL lifecycle and concurrency, 5 Vitest tests passed, 1 Chromium workflow passed and 24 mock cases passed. Ruff, ESLint, TypeScript, Next production build, Python wheel, release dependency install and Compose configuration validation succeeded. The Docker daemon was unavailable. Hosted deployment, GitHub Actions and live AI were not run.

## Limitations and next work

The example models one taluka within one district. Backend pagination filters scoped rows in memory. Scale this with indexed SQL queries. The prototype retains current documents and immutable event summaries, without a full evidence archive. Original applicant names and some technical evidence keys remain untranslated. A session draft is temporary and does not synchronize offline. AI evidence still requires human comparison against originals. No official cost schedule, model quality study or measured officer productivity gain is claimed. Add formal rule review, file scanning, stronger archival controls, shared throttling, accessibility testing with officers and reviewed live model benchmarks before any pilot.
