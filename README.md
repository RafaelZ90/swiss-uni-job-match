# Zurich Job Tracker

Local-first **job-search OS** for Greater Zurich. It scans official careers pages at a curated set of major employers (~100 km of Zurich), scores senior transformation / operations / programme / governance / strategy roles against a profile you choose (example presets or your own CV), and lets you shortlist, hide, and inspect full descriptions with retrieval dates.

There is no login. Clone it, run it locally (or on a private host), and share the repo — not your CV or database.

## Features

- **Scan** official ATS and careers pages (Workday, Greenhouse, Lever, SuccessFactors, Phenom, Personio, SmartRecruiters, and others). Default concurrency is 3; scans store jobs, descriptions, and per-employer health.
- **Deterministic scoring** (0–100, bands A–D) against the selected profile. Switching profiles re-scores stored jobs without a re-scan.
- **CV upload / custom profiles** — PDF or pasted text. Skills, role families, and seniority are derived locally from a lexicon (no LLM required). Custom profiles are keyed to the browser (`localStorage`) so a shared instance does not leak someone else’s CV.
- **Filters** — status (all / new / shortlisted / hidden), match band, search (title, employer, description), location, employer, role family, seniority, last-retrieved window, min score, “has description”.
- **New-job batch after scan** — when a scan finds first-seen roles, a toast and scan summary jump to that batch (`firstSeenAt` in the latest scan window).
- **Shortlist and hide** — shortlist survives in the jobs list; hide persists across re-scans.
- **Descriptions and retrieval dates** — listing text is stored when the ATS provides it; thin listings get a capped number of detail-page fetches. Each job shows **Last retrieved** (`lastSeenAt`) and **First retrieved** (`firstSeenAt`).

## Requirements

- **Node.js 18.18+** (20 or 22 LTS recommended). If the system Node is too old, `bash scripts/setup-bundled-node.sh` then `npm run install:deps`.
- **Docker** for PostgreSQL (`npm run db:up`). Compose also starts Redis; the tracker does not use Redis yet.

## Setup

```bash
npm install
cp .env.example .env          # Prisma CLI reads .env; Next.js reads .env and .env.local
npm run db:up                 # PostgreSQL on localhost:5432
npm run db:push               # apply Prisma schema
npm run db:seed               # 151 employers (148 active) + example profiles
npm run dev                   # http://localhost:3002
```

`npm start` also binds **3002**. If that port is taken, run Next on **3001**:

```bash
npx next dev -p 3001
# or:  npx next start -p 3001
```

Copy `.env.example` to `.env.local` instead of (or in addition to) `.env` if you prefer Next-only secrets; keep `DATABASE_URL` in `.env` so `db:push` / `db:seed` work.

Do not commit `.env`, `.env.local`, CV files, or database dumps.

After pulling schema changes: `npm run db:push`. Re-run `npm run db:seed` only if you want preset copy and employer URLs refreshed.

### Environment

See [`.env.example`](./.env.example). Important keys:

| Variable | Default | Purpose |
|----------|---------|---------|
| `DATABASE_URL` | `postgresql://zurich_jobs:zurich_jobs@localhost:5432/zurich_jobs?schema=public` | Postgres |
| `PORT` | `3002` | Documented app port (scripts hardcode 3002) |
| `TARGET_RADIUS_MILES` | `50` (~80 km) | Location scoring radius from Zurich centre |
| `SCAN_CONCURRENCY` | `3` | Parallel employer fetches |
| `SCAN_USER_AGENT` | ZurichJobTracker/1.0 | Fetch User-Agent |
| `SCAN_DETAIL_FETCH_LIMIT` | `6` | Max detail-page fetches per employer |
| `SCAN_DETAIL_FETCH_GLOBAL` | `200` | Max extra detail fetches per full scan |
| `OPENAI_API_KEY` | unset | Reserved for Phase 4 semantic matching (not used yet) |

Docker Postgres user/password/db match the example URL (`zurich_jobs` / `zurich_jobs` / `zurich_jobs`).

## How to use

1. Open [http://localhost:3002](http://localhost:3002) (or 3001 if you started Next there).
2. **Scan careers pages** (hero or Scan section). Keep the tab open; a full scan of ~148 employers takes a few minutes.
3. When the scan finishes, use **N new — view** (or the toast) to see roles first retrieved in that run. **Show all jobs** returns to the scored list.
4. Pick a **Scoring profile** — example presets, or **Upload CV** / **Paste a profile**. Matching uses that profile; switching profiles re-weights existing jobs.
5. Filter the jobs table: default listing is **A + B** bands, all active (non-hidden) jobs. Search descriptions from the filter bar. Open a row for full text plus first/last retrieved timestamps.
6. **Shortlist** roles you want to revisit; **Hide** roles you do not want to see again (hide survives re-scan).
7. **Employer universe** (collapsed) shows source health. Broken sources need adapter work, not a re-scan loop.

Custom profiles: max 8 per browser client key. Remove the active custom profile from **Your profile**.

## Employer coverage

Seed lives in [`data/employers.ts`](./data/employers.ts): **151** employers within ~100 km of Zurich (city plus Zug, Aargau, Basel, Lucerne, Bern, St. Gallen, Thurgau, and similar). Banking, insurance, consulting, big tech, fintech/crypto, industrial, pharma, retail, logistics, healthcare, and research.

**148 are active** for Scan all. Inactive in seed (still in the table, skipped by scan):

- Innosuisse
- Huawei Switzerland
- Burkhalter

Priorities 1–159 control ranking. PATCH `/api/employers` or Prisma Studio can set `ignore` / `watch` / `active` without a code change. LinkedIn and Indeed are never canonical sources — every job links to the employer’s official posting.

## Matching

Two-stage design: **Stage A (shipped)** is deterministic; **Stage B (Phase 4)** is reserved for embeddings.

| Component | Weight |
|-----------|--------|
| Role fit | 30 |
| Seniority | 15 |
| Domain fit | 20 |
| Functional fit | 20 |
| Location | 10 |
| Language / work auth | 5 |

Skill and employer-sector overlap add a small extra. Weak role fit is capped so keyword stuffing cannot produce a high band.

**Critical rule:** domain experience is transferable. A “Lead strategic transformation across a regulated financial institution” role can score highly on governance, KYC/KYB, portfolio operations, and stakeholder management — even without prior bank employment. Conversely, “Senior ML Engineer — Python/PyTorch” scores low against an AI-governance profile.

**Bands:** A (85–100), B (70–84), C (55–69), D (&lt;55, hidden by the default A+B filter).

### Example presets (seeded, safe to share)

| Profile | Focus |
|---------|-------|
| General Executive | Operations + programme + transformation + governance |
| Financial Services | Banking, insurance, regulatory transformation |
| Digital Assets / Web3 | Blockchain, foundations, ecosystem governance |
| AI / Digital Governance | AI governance, digital platforms (not ML engineering) |
| Consulting | Strategy + transformation + programme leadership |

## Architecture

```
Next.js (app router)
 ├── Dashboard  app/ZurichDashboardClient.tsx
 ├── API        /api/scan  /api/employers  /api/zurich/jobs  /api/zurich/profiles
 ├── Prisma     PostgreSQL
 ├── Adapters   lib/zurich/adapters/  (ATS-specific + HTML fallback)
 └── Matching   lib/zurich/matching/deterministic.ts
                lib/zurich/profileFromCv.ts  (lexicon CV → profile)

PostgreSQL
 ├── employers, locations
 ├── jobs, job_versions, job_matches
 ├── candidate_profiles  (seed presets + origin=custom)
 └── scans, scan_employer_results
```

Adapter order: official ATS/API first (Workday, Greenhouse, Lever, SuccessFactors, Phenom, Personio, SmartRecruiters, Ashby, Recruitee, Refline, Prospective, Oracle HCM, Teamtailor, Amazon Jobs, plus a few site-specific parsers), then static HTML + JSON-LD. Fetches use a configurable User-Agent, timeouts, and Switzerland location filters where the careers URL asks for CH. The scanner does not bypass robots.txt, CAPTCHA, login, or WAFs.

## Scripts

| Command | Purpose |
|---------|---------|
| `npm run dev` | Dev server on 3002 |
| `npm run build` / `npm start` | Production build / server on 3002 |
| `npm run db:up` / `db:down` | Start / stop Docker Postgres (+ Redis) |
| `npm run db:push` | Apply Prisma schema |
| `npm run db:seed` | Seed employers + example profiles |
| `npm run db:studio` | Prisma Studio |
| `npm run db:migrate` | `prisma migrate dev` (if you use migrations) |
| `npm run test` | Vitest unit tests |
| `npm run lint` | Next lint |
| `npx tsx scripts/audit-adapters.ts` | Live probe of every employer source |
| `npx tsx scripts/report-employer-health.ts` | DB health summary after scans |

## Known limitations

- **Lexicon CV matching.** Uploaded CVs are mapped with keyword/regex lexicons (`lib/zurich/profileFromCv.ts`), not an LLM. Unusual titles, non-English CVs, or skills outside the lexicon under-specify the profile. Semantic matching is not wired (`OPENAI_API_KEY` is unused).
- **Deferred / fragile sources.** Several high-value boards still fail or return empty lists: **UBS** (SuccessFactors `createyourowncareer.com`, often JS/WAF), **Roche** and other **Phenom** tenants (PCS/widgets frequently 403 behind a WAF), and other WAF-protected HTML. They stay in the universe so health shows as broken/warning; they are not Playwright-scraped.
- **HTML SPAs.** The HTML adapter parses static markup and JSON-LD only. Client-rendered careers sites without a public jobs API typically yield zero listings until a dedicated adapter exists. `playwright` is a schema `SourceType`, not an implemented adapter.
- **Description coverage.** Title-only boards get at most `SCAN_DETAIL_FETCH_LIMIT` detail fetches per employer and `SCAN_DETAIL_FETCH_GLOBAL` per scan.
- **No auth.** Anyone who can reach the instance can trigger scans and read stored jobs. Custom CVs are isolated by client key, not by a user account.
- **Geo scoring** uses a ~50 mile default around Zurich plus city-name heuristics; it is not full geocoding of every posting.

## Implementation status

- [x] Foundation: schema, 151-employer seed, dashboard, deterministic matching
- [x] Ingestion: ATS adapters + HTML fallback; source-health on the employer table
- [x] Job lifecycle timestamps, hide/shortlist, new-job view, CV profiles
- [ ] Semantic matching + explanations
- [ ] Application Kanban, notes, next actions
- [ ] Notifications / scheduled scans

## Legacy: Swiss Uni Job Match

The original academic vacancy matcher remains under `lib/jobSources/` and `/api/jobs/*`. The home page is the Zurich executive tracker.

## License

MIT — see [LICENSE](./LICENSE).
