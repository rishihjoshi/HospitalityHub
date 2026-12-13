# HospitalityHub: Guest Registry Proposal

Static proposal site (HTML / CSS / JS / JSON, installable PWA) for a shared guest registry across a Super 8 and a Quality Inn.

| Tab | Content |
|---|---|
| 01 Solution Approach | Scope, tech stack (Next.js · Supabase · Vercel), architecture, compliance, roadmap, cost |
| 02 Database Design | ERD (generated from `docs/data/schema.json`), table cards, not-stored list, access matrix |
| 03 Demo | 3a Guest Registry: today's imported arrivals → ID scan via the scanner API (image shown, never stored; prefills name + city/state) → match/link guest → party, pets, consent; guest profiles, flags, manager tools (reviews, merge, accounts, audit log), repeat-guest report · 3b Staff Scheduler: shifts across both hotels + housekeeping forecast |

Demo data is fictional and lives only in the browser (`localStorage`, "Reset demo" restores it).

Brand and design system (Steel Blue · Midnight Navy · Mist · Pale Gold, DM Sans + Inter): see [branding-guide.md](branding-guide.md). Tokens live at the top of `docs/styles.css`.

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
