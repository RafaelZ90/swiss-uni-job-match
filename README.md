# Swiss Uni Job Match

Self-hosted **Next.js** app that aggregates **institutional vacancies** from Swiss universities, universities of applied sciences (FH / HES), and ETH Domain institutes. It keeps only **academic-style titles** (professor, lecturer/Dozent, research assistant / Wiss. Mitarbeiter, research fellow / postdoc, Projektleiter, and multilingual variants), stores listings locally, and ranks them with a simple **lexical fit score** against a CV you upload.

Nothing is sent to an external “matching” API — profile text and job data stay on disk in this project.

## Quick start

Requirements: **Node.js 18.18+**

```bash
npm install
cp .env.example .env.local   # optional tweaks
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

1. **Upload your CV** (PDF or TXT) — there is no sample profile; each user brings their own.
2. Click **Fetch / refresh jobs** — the server scrapes configured Swiss portals and filters titles.
3. Sort by **Fit** (0–100 keyword overlap vs your CV). Hide or mark applied as needed.

Job and exclusion data write to `data/store.json` and `data/excluded-jobs.json` (gitignored).

## Academic title filter

After fetch, titles must match at least one family (DE / EN / FR / IT variants, including gendered forms like `Mitarbeiter:in`):

| Family | Examples |
|--------|----------|
| Professor | Professor, Professur, Assistant/Associate Professor, Tenure Track, Professeur, SNSF Professorship |
| Dozent / lecturer | Dozent:in, Lecturer, Senior Lecturer, Chargé de cours, Docente, Lehrauftrag |
| Research assistant | Research Assistant, Wissenschaftliche:r Mitarbeiter:in, Collaborateur scientifique |
| Research fellow | Research Fellow, Postdoc / Postdoctoral Fellow, Postdoktorand:in |
| Projektleiter | Projektleiter:in, Project Leader / Manager, Chef de projet, Principal Investigator |

Admin/IT/apprenticeship listings from the same portals are dropped.

## Built-in sources

Defaults cover ETH, EPFL, UZH, Uni Basel/Bern/Geneva/Lausanne/Fribourg/Neuchâtel/Lucerne, USI, HSG, ZHAW, FHNW, BFH, HSLU, HES-SO, SUPSI, OST, FHGR, FFHS, PSI/Empa/Eawag/WSL, PHZH, plus Prospective.ch career-center pages where available.

See `lib/jobSources/swissInstitutions.ts`. Some boards only hydrate jobs in the browser — those may return 0 rows until a dedicated adapter exists. ETH’s public listing is a strong HTML source today.

Optional env:

- `SWISS_SOURCE_IDS=ethz,epfl,uzh,zhaw` — limit which built-in sources run
- `CAREER_SCRAPE_URLS=…` — extra listing URLs

## Fit score

**Fit** is a **0–100 heuristic**: shared vocabulary between your merged CV text and each job’s title/tags/description. It is **not** ML ranking and is not hiring advice.

## Responsible use

Obey each site’s terms, robots.txt, and rate expectations. This tool uses server-side `fetch` + HTML parsing.

## Scripts

| Script | Purpose |
|--------|---------|
| `npm run dev` | Development server |
| `npm run build` / `npm start` | Production |
| `npm run lint` | ESLint |
| `npm run test:titles` | Academic title filter smoke tests |

## License

MIT — see [LICENSE](./LICENSE).
