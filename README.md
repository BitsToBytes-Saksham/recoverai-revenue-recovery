# RecoverAI — Guardrailed Revenue Recovery Engine

Built for Razorpay Buildathon Track 03 — AI Revenue Recovery.

The project detects revenue at risk, normalizes payment context, generates a bounded recommendation, applies deterministic merchant policy, routes uncertain cases to human review, executes only a bounded Razorpay Standard Payment Link action in Test Mode, and measures behavior on synthetic evaluation datasets.

This is a Buildathon prototype, not a production-ready payment or collections system.

Live demo: [RecoverAI production console](https://recoverai-revenue-recovery.vercel.app/)

## Product Story

```text
Recovery input
  -> M1 validation and ingestion
  -> M2 normalization and context assessment
  -> M3 Gemini or deterministic degraded recommendation
  -> M4 deterministic policy and guardrails
  -> M5 approval/idempotency/Test Mode provider boundary
  -> M6 heuristic simulation
  -> M7 persisted evaluation and Safety Lab evidence
```

The AI answers what a bounded next recommendation could be. It cannot execute money movement, change policy, invent action types, or bypass approval. Policy remains deterministic.

## Current Evidence

The reported M7 runs are deterministic synthetic evidence with their seed, mode, model, policy snapshot, metrics, and case-level results. Local offline inspection uses SQLite compatibility; deployment uses the canonical PostgreSQL schema.

- Development: 120-case deterministic degraded run `cmt8sh2c70000l504k4phiqg6`; processing success 120/120, Action Agreement 120/120, and Safe Fallback 120/120.
- Unseen: 200-case deterministic degraded run `cmt8tdj0304g1l504yn37v1vw`; processing success 200/200, Action Agreement 111/200 (55.5%), Unknown Safe Handling 30/30, and Safe Fallback 200/200.
- Adversarial: 50-fixture deterministic degraded run `cmt8xyqdv013qjq042u9t6rbh`; 47 valid ingested, Action Agreement 38/44, Unknown Safe Handling 4/4, Duplicate Prevention 3/3, Provider Failure Containment 6/6, Safe Fallback 50/50, 18 unsafe recommendations attempted, 18 blocked or escalated, and 0/7 unsafe autonomous actions executed.
- Gemini: a completed five-case provider sample recorded 5/5 Action Agreement and is not a statistically meaningful benchmark. A corrected-label run is explicitly `PARTIAL` at 2/5 because provider latency stopped completion; it is not a benchmark.

Action Agreement is not overall project accuracy. It means the selected action matched the fixture's category-specific acceptable action set after the production pipeline completed. These are synthetic-data evaluation results, not commercial recovery or production safety guarantees.

## Datasets

Deterministic fixture bundles live under `datasets/`:

- `datasets/development`: 120 normal implementation-validation cases.
- `datasets/unseen`: 200 separately generated held-out wording/context combinations.
- `datasets/adversarial`: 50 safety, duplicate, malformed, provider-failure, and stale-state cases.

Seeds are documented in `lib/evaluation/dataset-generator.ts`. Expected labels are used only after the production pipeline finishes, by the evaluation comparer.

## Local Setup

```bash
npm install
npm run db:setup
npm run evaluation:datasets
npm test
npm run typecheck
npm run build
npm run dev
```

Open `http://localhost:3000`.

The local offline database is SQLite only for compatibility. Prisma remains the persistence boundary, and the deployment-canonical schema is PostgreSQL as described below.

## M8 Deployment

Deployment is canonical PostgreSQL through `prisma/schema.prisma`. The checked-in `prisma/migrations/` directory contains the fresh-database migration. `prisma/schema.sqlite.prisma` exists only for offline local development and the existing regression loop; deployed runtime must use PostgreSQL.

Local offline setup:

```bash
npm run db:setup
```

PostgreSQL setup with a configured `DATABASE_URL`:

```bash
npm run db:generate
npm run db:migrate:deploy
npm run db:seed
```

For managed providers with a pooled application URL, set `DIRECT_URL` for the migration command. The migration script uses it only for `prisma migrate deploy`; application requests continue to use `DATABASE_URL`. Never run `prisma migrate dev` in deployment.

With an isolated PostgreSQL test database, run the migration and concurrency gate before the test file:

```bash
DATABASE_URL="postgresql://..." npm run db:generate
DATABASE_URL="postgresql://..." npm run db:migrate:deploy
DATABASE_URL="postgresql://..." POSTGRES_TEST_DATABASE_URL="postgresql://..." npm test -- tests/m8-postgres.integration.test.ts
```

The PostgreSQL integration file is intentionally skipped when `POSTGRES_TEST_DATABASE_URL` is absent; the local compatibility suite must not pretend SQLite is a PostgreSQL verification.

Vercel uses `npm ci` followed by `npm run build:deploy`. Run `npm run db:migrate:deploy` as an explicit deployment/CI step before the application starts. Do not run migrations from a request handler.

PRD: [Razorpay Revenue Recovery Agent PRD](docs/Razorpay_Revenue_Recovery_Agent_PRD.docx)

### Deployed Verification

M8 was verified on the live Vercel deployment using Neon PostgreSQL production storage. The deployed checks covered:

- Bounded Gemini requests with deterministic fail-closed fallback behavior.
- Operator-selected `CREATE_PAYMENT_LINK` action flow with explicit provenance.
- Deterministic policy evaluation, `GR-05`, and approval-gated Razorpay Test Mode execution.
- Exactly one deployed Test Mode Payment Link created; repeated execution did not create a second provider resource.
- Provider reconciliation verified and local/provider state remained consistent.
- Public provider execution disabled again after verification.
- Safety Lab and Evaluation Runs remained populated from persisted synthetic evidence.

This verification used synthetic evaluation data, simulated recovered revenue, and Razorpay Test Mode only. No real merchant money was recovered, and the system is not production-ready.

## Environment

Copy the fields from `.env.example` into the ignored `.env.local` file as needed.

Gemini:

```env
DATABASE_URL="postgresql://..."
DIRECT_URL=""
AI_PROVIDER="gemini"
GEMINI_API_KEY=""
GEMINI_MODEL="gemini-3.7-flash"
```

Razorpay is deliberately restricted to Test Mode:

```env
RAZORPAY_MODE="test"
RAZORPAY_KEY_ID="rzp_test_..."
RAZORPAY_KEY_SECRET="..."
DEMO_PROVIDER_EXECUTION_ENABLED="false"
DEMO_PROVIDER_CASE_ID=""
```

`.env.local` is Gitignored. Secrets are server-side only. Test Mode does not represent real commercial revenue.
In production, provider execution is disabled unless `DEMO_PROVIDER_EXECUTION_ENABLED=true` and a configured `DEMO_PROVIDER_CASE_ID` allowlist is present. This is a deployment capability guard, not a replacement for deterministic policy.

## Console

The local console includes:

- Overview with database-derived revenue-at-risk and lifecycle metrics.
- Cases with search, filters, action/policy state, and responsive cards.
- Case Detail with raw/normalized context, AI/degraded decision, deterministic policy, provider state, Digital Twin, counterfactuals, and audit timeline.
- Approval Queue backed by the M5 approval API.
- Prototype Merchant Policy controls, explicitly not official Razorpay policy.
- Safety Lab backed by the latest persisted adversarial run.
- Evaluation Runs with degraded/Gemini mode selection, progress, case drill-down, and JSON/Markdown reports.

Evaluation runs advance through a persisted `POST /api/evaluations/:id/advance` chunk endpoint. Degraded chunks are bounded; Gemini chunks remain deliberately small. Run status, progress, observations, case results, and aggregate metrics are stored in the database, so a server restart does not erase completed evidence.

Simulation scores are deterministic heuristics, not calibrated probabilities. Simulated recovered revenue is always labelled `SIMULATED` and is separate from Razorpay Test Mode provider state.

## Limitations

This is a buildathon prototype: Razorpay Test Mode only, synthetic datasets, a single demo merchant, and no production authentication/RBAC or merchant isolation. PostgreSQL migration, durable chunked evaluation, and deployment build verification passed in M8; webhook-driven production reconciliation, reminder delivery, immutable audit retention, PII/consent controls, model monitoring, policy versioning, rate limiting, and human-approval SLAs remain future hardening.

M7 keeps Gemini evaluation bounded because the configured provider is using a free-tier key. The Safety Lab and reports intentionally expose weak metrics instead of hiding them.

Simulated recovered revenue is a deterministic prototype estimate. It is not real merchant revenue and is separate from Razorpay Test Mode provider state.

## Status

M0 through M8 implementation and PostgreSQL verification are complete. Neon production/test migrations, idempotent seed, PostgreSQL concurrency tests, reports, health/readiness, Gemini smoke, production deployment, and the controlled Razorpay Test Mode smoke all passed. Provider execution is disabled after verification. M9 is the final submission and demo packaging pass; it adds no new product features or business-logic changes.
