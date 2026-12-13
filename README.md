# HospitalityHub: Guest Registry Proposal

Static proposal site (HTML / CSS / JS / JSON, installable PWA) for a shared guest registry across a Super 8 and a Quality Inn.

| Tab | Content |
|---|---|
| 01 Solution Approach | Scope, tech stack (Next.js · Supabase · Vercel), architecture, compliance, roadmap, cost |
| 02 Database Design | ERD (generated from `docs/data/schema.json`), table cards, not-stored list, access matrix |
| 03 Demo | 3a Guests: tablet check-in flow · 3b Staff Scheduler: shifts across both hotels + housekeeping forecast |

Demo data is fictional and lives only in the browser (`localStorage`, "Reset demo" restores it).

## Run locally
```
npx serve docs -l 3000        # must be HTTP, not file://
node --test tests/logic.test.mjs tests/data.test.mjs   # unit + integration
```

## Deploy
- **GitHub Pages:** Settings → Pages → `main` branch, `/docs` folder.
- **Vercel (optional, for password protection):** import the repo, set the output directory to `docs`, no build command.

After changing any file in `docs/`, bump `CACHE_NAME` in `docs/sw.js`.

Source documents: `HospitalityHub Guest retention database plan.pdf`, `HospitalityHub Guest and reservation data model.pdf`.
