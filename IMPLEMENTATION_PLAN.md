# Krushi Setu (कृषी सेतू) — Implementation plan and delivery record

**Review date** — 12 December 2026  
**Delivery status** — The manual workflow passed a local browser test from document review through district approval. Live AI, container execution and hosted deployment still require verification.

This document consolidates the work completed from the original README-only repository. It describes the implementation sequence, business rules, engineering decisions, verification evidence, reviewer instructions and remaining release work.

## 1. Product scope

Agricultural officers need a way to find pending cases, compare documents, track installation deadlines, prepare inspection reports and review earlier decisions. Krushi Setu brings these tasks into a Marathi-first workspace with an English switch. The intended benefit is less repeated data entry and clearer accountability. Officer interviews and real-world productivity measurements have yet to take place.

The prototype starts after simulated selection for a Maharashtra drip irrigation subsidy. It ends at sanction or rejection. It uses synthetic records and simulated submissions. It has no connection to MahaDBT, identity verification services, beneficiary selection or payment systems.

## 2. Delivery sequence

| Phase | Implementation | Evidence or remaining check |
|---|---|---|
| 1. Research and foundation | Reviewed the scheme, recorded assumptions, configured the monorepo, database, authentication and seed | Migrated local PostgreSQL and ran the seed twice |
| 2. Workflow and API | Implemented role checks, transitions, document storage, eligibility, calculation and audit history | PostgreSQL lifecycle and concurrency tests passed |
| 3. Officer interface | Built bilingual login, queues, filters, case tabs, review forms and mobile inspection | Chromium completed the multi-role journey |
| 4. AI assistance | Added typed provider integration, scoped tools, evidence checks, drafts, cache and usage tracking | SDK test and mock regressions passed. Live provider review remains open |
| 5. Quality | Added automated tests, fixtures, screenshots, builds and operational checks | Local results are recorded in section 9 |
| 6. Deployment | Added Dockerfiles, Compose, CI, Render configuration and hosting instructions | Compose configuration validated. Images, remote CI and hosting remain unverified |

## 3. Phase 1 — Domain research and foundation

### Scheme interpretation

The [MahaDBT scheme card](https://mahadbt.maharashtra.gov.in/Farmer/SchemeData/SchemeData?str=E9DDFA703C38E51AC7B56240D6D84F28) and [Farmer portal](https://mahadbt.maharashtra.gov.in/Farmer/) were reviewed on 12 December 2026. The scheme card was undated. The official context is PMKSY Per Drop More Crop, micro-irrigation component.

| Subject | Implementation |
|---|---|
| Application lifecycle | Begin after selection. Review documents, issue prior consent, receive installation evidence and invoice, inspect, recommend and decide |
| Evidence | 7/12, 8-A, electricity bill, synthetic identity reference, category certificate where configured, electronic consent and invoice |
| Area and rate | Check the 5 ha limit. Use 55% for the small/marginal rate group and 45% for other holdings |
| Installation | Treat the consent issue date as receipt and count 30 calendar days in India time |
| Manual review | Officer reviews previous survey benefits, pump connection, design, applicable category evidence and authorized purchase |
| Prototype assumptions | Officer handoffs, correction routing, operational priority and the cost ceiling are illustrative. Verify current cost norms, combined benefits, exceptions and signing powers before real use |

The seed provides versioned configurations in PostgreSQL. Eligibility checks return PASS, FAIL or UNKNOWN with evidence, explanation, source and version. Missing information remains unknown. The application requires human confirmation before progression.

### Architecture

~~~mermaid
flowchart TD
  Browser[Marathi and English browser UI] --> Web[Next.js App Router]
  Web -->|Same-origin API proxy| API[FastAPI]
  API --> Rules[Officer permissions and workflow rules]
  Rules --> DB[(PostgreSQL)]
  API --> Storage[Private local files or S3]
  API --> AI[Pydantic AI]
  AI --> Evidence[Scoped read-only evidence]
  AI --> Provider[Groq]
  API --> DB
~~~

- **Frontend.** Next.js and strict TypeScript provide the application shell and same-origin proxy. React Query manages server data. React Hook Form and Zod support login validation. Tailwind, a local shadcn-style Radix/CVA button, Lucide, Recharts and next-intl support the interface.
- **Backend.** FastAPI supplies typed HTTP validation and OpenAPI. A modular Python application keeps workflow logic separate from AI orchestration. SQLAlchemy runs Alembic migrations with psycopg2. Runtime transactions use asyncpg directly.
- **Database.** PostgreSQL provides foreign keys, numeric financial columns, row locks and JSONB for checklists and structured findings. The application uses natural case references, sequence IDs and UUIDs for private documents and photos.
- **Storage.** A private filesystem adapter supports development. An S3-compatible adapter supports hosted storage. PostgreSQL holds storage references and document hashes.

### Data model

| Area | Tables and responsibility |
|---|---|
| Access | jurisdictions, users, sessions store assignment, roles, password hashes and revocable sessions |
| Intake | farmers, scheme_rules, applications store synthetic identities, configuration versions, land, proposal, current stage, deadline and version |
| Verification | documents, eligibility_checks, pre_sanctions, invoices store evidence, confirmed checks, proposal snapshots and purchase data |
| Field work | inspections, inspection_photos store answers, observations, visit date, optional location, report and private photo references |
| Accountability | decisions and history record outcomes, actors, timestamps, transitions and remarks |
| AI operations | ai_cache and ai_usage store structured responses and operational measurements |

The initial migration indexes jurisdiction and stage, assignment, deadlines, application dates and case history. Database timestamps use timezone-aware columns. Officer-facing times use Asia/Kolkata.

### Authentication and safeguards

In demo mode, choose **नवीन खाते तयार करा** or **Create a new account** on the login screen. Use a fictional name and email and a password of at least 10 characters and at most 72 UTF-8 bytes. Include an uppercase letter, a lowercase letter, a decimal digit and a punctuation mark or symbol. Enter a synthetic employee ID, mobile number, requested officer role and location. Public signup remains demo-only. Email ownership is unverified. A request stays pending without a session or officer permissions until an administrator verifies it. Rejected users can see the reason after entering valid credentials.

### Officer administration

Run `alembic upgrade head` in the configured backend environment. Migration 002 preserves existing officer roles and active status. On a new installation, run `python -m app.bootstrap_admin` once from that environment and enter an unused email, name and password at the prompts. The command refuses a second administrator or takeover of an existing email.

Sign in as the administrator and open **User management**. Filter by **Pending approval**, review the details, select the verified role and location, then approve or reject with a reason. **Create officer account** creates an immediately active officer. Admins can update access, deactivate or reactivate officers, and review account history. An officer with open inspections must finish them before a transfer. Deactivation revokes access immediately and leaves assigned work in place. Rejected accounts retain their identifiers.

Access policy follows the approved project role design in this change. See [account transitions](backend/app/accounts.py), [account and list permissions](backend/app/main.py) and [case permissions](backend/app/workflow.py). Field officers see their own assignments in their taluka, Taluka Officers see the whole taluka, and District Officers see every taluka in their district. District scope is resolved from the selected jurisdiction’s district. Available options come from the jurisdictions table. Administrators manage users only. Account updates check the current version, record an event and revoke sessions. The application decision sequence is unchanged.


New passwords use bcrypt at cost 12. The Argon2 dependency remains for legacy verification only. Successful login upgrades existing hashes when the password fits bcrypt’s 72-byte limit. Longer legacy passwords remain on their existing hash to avoid truncation.

Implemented bcrypt password hashing, 15-minute signed access tokens, seven-day refresh sessions with stored token digests, rotation and logout revocation. Browser cookies are HttpOnly and SameSite Lax, with Secure enabled for HTTPS. Unsafe requests require a custom header and validate the Origin when supplied. Other protections include an explicit CORS origin, per-process login throttling, generic authentication failures and sanitized API errors.

The seed creates three demo accounts and 24 synthetic cases around Karvir, Kolhapur. Sample PDFs carry DEMO / SAMPLE markings. Examples include missing documents, name and land mismatches, unreadable evidence, incomplete eligibility, an approaching deadline, an inconsistent invoice, a negative inspection and completed decisions.

## 4. Phase 2 — Workflow, authorization and API

### Officer permissions

| Officer | Scope and responsibilities |
|---|---|
| Taluka | Assigned jurisdiction. Review documents, confirm eligibility, issue consent, verify invoice, assign inspection, return cases and recommend |
| Field | Assigned cases only. Read limited case information, capture evidence, save drafts, confirm and submit inspection reports |
| Admin | Account approval, direct officer creation, access updates and account history |
| District | All talukas in the assigned district. Review complete files, approve, reject with a reason or return to an eligible correction stage |

The server checks scope and role independently of visible buttons. Each workflow mutation locks the application row, checks the submitted version, validates prerequisites and writes the business records and history together. A stale version or conflicting action returns 409. Permission failures return 403. Missing prerequisites return 422.

### Transition matrix

| Current stage | Required action | Result |
|---|---|---|
| DOCUMENT_VERIFICATION | Taluka verifies required documents and confirms passing eligibility checks | PRE_SANCTION_PENDING |
| PRE_SANCTION_PENDING | Taluka enters remarks and confirms the proposal | AWAITING_INSTALLATION |
| AWAITING_INSTALLATION | Demo officer simulates receipt of the installation invoice | INVOICE_VERIFICATION |
| INVOICE_VERIFICATION | Verify the invoice and select an active local field officer | FIELD_INSPECTION_PENDING |
| FIELD_INSPECTION_PENDING | Assigned officer starts the visit | FIELD_INSPECTION_IN_PROGRESS |
| FIELD_INSPECTION_IN_PROGRESS | Save a draft or upload evidence | Same stage |
| FIELD_INSPECTION_IN_PROGRESS | Submit complete answers, valid visit date and confirmed report | RECOMMENDATION_PENDING |
| RECOMMENDATION_PENDING | Taluka confirms clear inspection findings and the illustrative calculation | FINAL_REVIEW |
| FINAL_REVIEW | District rechecks prerequisites and approves the recommended amount | APPROVED |
| FINAL_REVIEW | District rejects with a reason | REJECTED |
| Eligible taluka stages or final review | Authorized officer supplies a reason and a previously reached correction stage | RETURNED |
| RETURNED | Demo officer simulates corrected resubmission | Selected document, invoice, inspection or recommendation stage |

Corrections remove invalid downstream current records and preserve prior audit events. Negative or unknown inspection findings require resolution before recommendation. Approved and rejected files are read-only. History has no edit or delete endpoint.

### Invoice and subsidy logic

Invoice verification checks the date against consent and deadline, positive amount within estimate, area match, invoice number and dealer. Human review remains necessary for authenticity and registration.

The calculation uses Decimal and rounds to paise. The following ceiling is an **illustrative demo assumption**. The result cannot establish official entitlement.

~~~text
Example ceiling = proposed hectares × ₹60,000
Calculation base = minimum of invoice, approved estimate and example ceiling
Example subsidy = calculation base × applicable percentage
~~~

For KS-1001, an unchanged one-hectare proposal and matching ₹48,800 invoice at 55% yield an illustrative ₹26,840. The district approval action rechecks the amount.

### HTTP interface

FastAPI serves interactive documentation at /docs. Business endpoints use /api/v1.

| Area | Routes |
|---|---|
| Session | POST /auth/signup, /auth/login, /auth/refresh, /auth/logout and GET /auth/me |
| Dashboard | GET /dashboard/summary, /dashboard/priority-queue and /dashboard/recent-activity |
| Application | GET /applications and /applications/{ref} with available-actions, history, documents and inspection subpaths |
| Evidence | POST /applications/{ref}/documents, GET /documents/{uuid}/preview and PATCH /documents/{uuid}/verification |
| Workflow | POST /applications/{ref}/{action} for confirm-verification, pre-sanction, verify-invoice, start, draft, submit, recommend, approve, reject and return |
| Inspection | POST /applications/{ref}/inspection/photos and inspection action routes |
| Simulation | POST /demo/applications/{ref}/submit-installation or /resubmit, available only in demo mode |
| Assistance | POST /applications/{ref}/ai/{feature} |
| Operations | GET /health and /ready outside the version prefix |

## 5. Phase 3 — Officer experience

- **Login and navigation.** Marathi is the default. English is selectable. The interface includes officer identity, sidebar, compact mobile menu, dashboard, applications, tasks, inspection, history, settings and logout.
- **Dashboard.** Database-backed totals cover pending, urgent, approaching deadline, field inspection, approved, rejected and returned cases. Users can open the priority queue, stage chart and recent activity.
- **Priority.** Each waiting day contributes one point. Installation due within five days or overdue adds 100, correction adds 60 and an assigned pending inspection adds five. Ten waiting days, an imminent deadline or a return flags attention. These targets organize officer work only.
- **Application list.** Search by name or reference. Filter by stage, village, assigned officer, urgency and date range. Sort by date, waiting time, deadline or priority. URL parameters preserve filters. The server paginates scoped records in memory.
- **Case workspace.** The header, workflow stepper and tabs show key facts, documents, checks, inspection, decision and history. The server supplies available actions. Reviewers can preview evidence, correct extracted fields and explicitly confirm changes.
- **Mobile inspection.** Five configurable questions cover installation, operation, matching area, water and discrepancies. Each supports yes, no and unverified. The form includes progress, observations, optional location, photo upload with progress and retry, server drafts, temporary tab recovery and editable reports. Files stay out of browser storage.
- **Audit trail.** Events show actor, timestamp, old and new stages, remarks and available details. AI suggestions and human confirmations have separate events.

Browser screenshots were captured in docs/dashboard.png and docs/inspection.png. The mobile screenshot shows the English inspection form.

## 6. Phase 4 — AI implementation

| Feature key | Officer use |
|---|---|
| document-analysis | Extract supported fields with evidence from an authorized PDF or image |
| invoice-analysis | Compare purchase details with existing invoice and proposal data |
| eligibility-explanation | Explain deterministic results and missing evidence |
| pre-sanction-summary | Draft review remarks |
| inspection-report | Draft a report from checklist answers and notes |
| final-summary | Summarize evidence, workflow events, concerns and supplied calculations |

Each request creates a task-specific Pydantic AI agent. A single read-only get_record tool reads permitted sections from a preselected case. It checks scope and the requested key. The model has no mutation tools. Direct tools keep access checks in the same application and avoid a separate MCP service.

The response schema restricts fact keys, lengths, numerical ranges, sources and the mandatory human-review flag. Returned values must appear in their evidence snippets. This cannot prove that the snippets accurately quote the original. Officers must compare the preview and explicitly copy or correct drafts. Document text and tool output are treated as untrusted.

### Routing, reliability and cost

- Set GROQ_API_KEY on the backend and GROQ_MODEL=qwen/qwen3.8-27b. Leave AI_MODEL empty for the default. Use task overrides such as DOCUMENT_ANALYSIS_MODEL or INSPECTION_REPORT_MODEL. Model identifiers depend on provider availability.
- The default without a configured model is manual processing with an explicit AI unavailable message. AI_MODEL=mock is a labeled demo-only option. No cross-provider failover occurs.
- Agent limits are five requests, six tool calls and 3,500 output tokens. The default overall timeout is 35 seconds. One application retry with jitter covers selected transient failures.
- A PostgreSQL cache uses a hash of task, scope, case version, user, language, input, document digest where relevant, rules, prompt, schema and model. Entries have a renewable 24-hour reuse window. Case changes invalidate prior suggestions.
- Usage records capture feature, model, tokens, latency, cache status, success and optional estimated cost. Configure PRICES per million input/output tokens and maintain PRICE_DATE. Missing pricing produces an unknown estimate.
- Request logs include request ID, route, method, duration, status, actor and case reference where available. Run backend/metrics.sql using a read-only database account to aggregate usage, errors, latency and cost. P95 is reported for at least 20 requests.

## 7. Repository map

| Path | Responsibility |
|---|---|
| AGENTS.md and TASKS.md | Engineering conventions and delivery checklist |
| backend/app/main.py | HTTP boundary, sessions, access checks, queries, uploads and logs |
| backend/app/db.py | Connections, JSONB codecs, password hashing and time helpers |
| backend/app/workflow.py | State machine, eligibility, invoice checks, priority, finance and audit |
| backend/app/samples.py | Demo accounts, cases, PDFs, simulation, corrections and guarded reset |
| backend/app/storage.py | File validation and local or S3 storage |
| backend/app/ai.py | Agent tasks, validation, authorization, caching, routing and usage |
| backend/alembic/ | PostgreSQL migration and migration environment |
| backend/tests/ and backend/evaluations/ | Regression tests, golden dataset, runners and results |
| frontend/src/app/ | App shell, login, navigation, dashboard, lists and responsive styles |
| frontend/src/workspace.tsx | Case tabs, document review, field forms, decisions and AI panel |
| frontend/src/lib.ts and frontend/messages/ | Typed client, session refresh, localization and formatting |
| frontend/tests/ | Vitest and Playwright tests |
| backend/pyproject.toml, backend/uv.lock, frontend/package*.json | Dependencies and reproducible installs |
| Dockerfiles, docker-compose.yml, render.yaml and .github/workflows/check.yml | Packaging, local services, deployment and automated checks |
| README.md and docs/ | Reviewer instructions, research, diagrams, screenshots and runbooks |

## 8. Run locally and review

### Option A — Docker Compose

Use Docker with a running daemon. The following commands preserve an existing local environment file. They generate a secret for a clean checkout.

~~~sh
test -f .env || sed "s/^SECRET=$/SECRET=$(openssl rand -hex 32)/" .env.example > .env
docker compose config -q
docker compose up --build
~~~

Open http://localhost:3000 and use http://localhost:8000/docs for the API. Compose exposes PostgreSQL on loopback port 5439. The backend container runs migrations and seeds when DEMO=true. Named volumes persist database and private files.

### Option B — Native development

Use Node 24, Python 3.14, uv and PostgreSQL. Create an empty krushi_demo database, or start just the Compose database. Set DATABASE_URL, SECRET, PASSWORD, DEMO=true, ORIGIN and API_ORIGIN in a local .env based on .env.example. Match ORIGIN to the browser and API_ORIGIN to FastAPI. Keep secrets outside source control.

In the first terminal, from the repository root, run

~~~sh
set -a
. ./.env
set +a
cd backend
uv sync --frozen
source .venv/bin/activate
alembic upgrade head
python -m app.samples
uvicorn app.main:app --reload --no-access-log
~~~

In a second terminal, from the repository root, run

~~~sh
set -a
. ./.env
set +a
cd frontend
npm ci
npm run dev
~~~

The seed preserves existing work and passwords. For a disposable local database only, the command below deletes demo workflow records and recreates the seed. It requires demo mode, the exact database name and a loopback or local socket connection. Private files need separate lifecycle cleanup.

~~~sh
RESET=krushi_demo python -m app.samples --reset
~~~

### Reviewer accounts

The local sample password is **Reviewer123!** when the default example PASSWORD was used at first seed. Change it before hosting.

| Role | Email |
|---|---|
| Taluka | taluka@krushisetu.demo |
| Field | field@krushisetu.demo |
| District | district@krushisetu.demo |

### Five-minute walkthrough

1. **Minute 1.** Sign in as taluka, review KS-1008's approaching deadline, then search for KS-1001. Open its four documents. Select Verified and save each review. Check eligibility and confirm.
2. **Minute 2.** Enter remarks, issue prior consent and simulate invoice receipt. Verify the invoice document and assign the field officer.
3. **Minute 3.** Sign in as field, start KS-1001 and complete the fictional successful visit. Answer Yes to the first four questions and No to discrepancies. Enter today's date and observations, save a draft, then edit and submit a report.
4. **Minute 4.** Sign in as taluka. Review the inspection and example calculation in Decision. Confirm the recommendation.
5. **Minute 5.** Sign in as district, review and approve. Inspect the timeline and read-only result. For an alternate path, return KS-1002 for missing evidence or review KS-1015 for rejection with a reason.

## 9. Phase 5 — Verification record

These are recorded local results from the implementation run. Test counts refer to automated tests or fixtures, not officers or real applications.

| Check | Observed result |
|---|---|
| PostgreSQL migration and repeat seed | Completed successfully |
| Pytest | 3 passed, including the combined workflow test and SDK test |
| Vitest | 5 passed |
| Playwright Chromium | 1 complete multi-role journey passed |
| Mock AI regressions | 24 of 24 fixture cases passed |
| Ruff, ESLint and TypeScript | Passed |
| Next.js production build | Passed |
| Python source distribution, wheel and clean release install | Passed |
| Docker Compose configuration | Passed |
| Container build and execution | Unverified. Docker daemon unavailable |
| Live Groq evaluation | Unrun. Credentials and selected model required |
| GitHub Actions, managed hosting and private cloud storage | Unverified remotely |

The backend suite exercised login and refresh, assignment restrictions, stale updates, duplicate concurrent pre-sanction attempts, history consistency, evidence preview, conflicting corrected fields, photo upload, report submission, correction, recommendation, approval, rejection and logout. The browser test exercised Marathi rendering, English switching, search, correction, AI outage handling and manual completion on desktop and mobile viewports.

Implementation fixes included converting database records before API serialization, testing through the same-origin proxy to preserve cookies, narrowing the browser alert selector, correcting evaluation field mappings and checking the installed SDK's Gemini provider prefix.

### Reproduce the checks

Use a fresh disposable PostgreSQL database with krushi_test in its name. Set DATABASE_URL accordingly. Supply the demo environment and leave AI model variables unset for the outage test. In the activated backend environment run

~~~sh
ruff check .
ruff format --check .
alembic upgrade head
python -m app.samples
python -m pytest -q
python -m evaluations.run
uv build
~~~

From frontend with API_ORIGIN configured, run

~~~sh
npm ci
npm run lint
npm test
npm run build
npx tsc --noEmit
npx playwright install chromium
npx playwright test
~~~

Playwright advances KS-1001 through approval. Point the running frontend and backend at a separate fresh demo before that test. Export ORIGIN and PASSWORD for Playwright. The CI workflow demonstrates database separation.

### AI evaluation interpretation

The golden dataset covers extraction, Marathi names, numeric fields, missing and unreadable evidence, conflicting fields, unknown eligibility, negative findings, incomplete inspection data, summaries, injection, invalid outputs, timeout, outage, tool scope and cache changes. The runner writes JSON and Markdown reports under backend/evaluations/results/.

Fixture checks evaluate expected extraction or mismatch behavior, completeness, structured validity, grounding against fixture text, missing-field precision and recall, report keywords and latency. The mock run used controlled outputs and injected faults. Its results cannot establish live accuracy or Marathi quality. Cost was unknown.

For an authorized live run configure GROQ_MODEL, GROQ_API_KEY and MR_TTF pointing to a Marathi TrueType font. Running the following can incur charges.

~~~sh
python -m evaluations.run --live
~~~

Ask two fluent reviewers to score grammar, clarity, administrative register and factual fidelity from 1 to 5. Review unsupported claims, omitted negative findings, invented measurements and any decision language against original evidence. Record corrections and adjudicate disagreements.

## 10. Phase 6 — Deployment and operations

The repository includes backend and frontend Dockerfiles, a PostgreSQL Compose service with health checks, a Render blueprint and a GitHub Actions workflow. No paid resources were provisioned and no public URL has been confirmed.

| Order | Release task | Completion check |
|---|---|---|
| 1 | Run Compose with a working Docker daemon and inspect logs | Both health endpoints respond, demo login works and private files survive restart |
| 2 | Run the GitHub Actions workflow on a branch | Migrations, isolated database tests, mock checks, frontend build and browser test pass remotely |
| 3 | Create an approved isolated Neon PostgreSQL database | Direct TLS connection works and Alembic reaches head |
| 4 | Create a private S3-compatible bucket, including Supabase S3 if selected | Configure BUCKET, S3_ENDPOINT, AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY and AWS_DEFAULT_REGION on the API. Confirm unauthorized access fails |
| 5 | Import render.yaml and configure backend secrets, database, storage and exact HTTPS frontend ORIGIN | Backend readiness, migration and synthetic seed succeed. Use one instance during initial setup |
| 6 | Import frontend as the Vercel project root and set API_ORIGIN before building | Browser login, cookie rotation, preview, upload, workflow and logout work through the frontend |
| 7 | Configure approved AI routing and pricing, run live evaluation and review data handling | Record model, pricing date, quality findings, latency and cost |
| 8 | Smoke-test stale writes, role denial, outage fallback, backup and recovery | Record the confirmed URL and release evidence in project documentation |

The initial migration is forward-only. Before changes, back up the database and associated private objects together. Recovery requires the prior application image and a compatible database snapshot.

## 11. Remaining work before a real pilot

1. **Domain review.** Obtain current official cost schedules and have qualified reviewers confirm eligibility boundaries, benefit history, exceptions, document requirements and officer signing authority.
2. **Security and privacy.** Add malware scanning, isolated parsing, durable rate limits, stronger identity controls, restricted database roles, AI quotas, retention policies, archival evidence, orphan-file cleanup, backup drills and independent security review. Confirm permitted hosting and provider data handling.
3. **Scale.** Move list filtering and pagination into indexed SQL. Load verified jurisdiction data before expanding beyond the demo. Separate migrations from startup before scaling replicas.
4. **Usability.** Review untranslated technical evidence keys, accessibility and outdoor mobile use with Marathi-speaking officers. Temporary tab recovery does not provide offline synchronization.
5. **Impact measurement.** Compare manual and assisted processing of the same synthetic cases with role-matched officers. Counterbalance order and separate active handling from waiting time. Track document review time, report writing time, final review time, turnaround, missing-evidence recall, false positives, correction count, returns, completion and satisfaction.
6. **Pilot decision.** Proceed only after reviewing actual results. The proposed success criterion is lower median handling time with preserved defect detection and completion, and zero unconfirmed sanctions. No productivity gain or government compliance certification has been established.
