# Contracts, licenses & inspections: plan (red-team hardened)

Status: proposal + clickable demo (Demo 3c). Production build follows the roadmap below.
Both hotels have **a prepared breakfast, an elevator and a pool**, so those items are on both starter lists.

## 1. Goal

One place for the owner and managers to see every license, permit, inspection, contract, insurance policy, franchise obligation and staff certification for both hotels, and what has to be done **this month and next month**, with proof kept on file.

Out of scope: work orders, daily pool chemistry logs, parts inventory, payroll/HR files. The tracker records that an obligation was met and keeps the proof; it is not a maintenance system.

## 2. What is tracked (starter list per hotel)

| Category | Items (both hotels) | Typical cycle |
| --- | --- | --- |
| Permits & licenses | Local business license (VA BPOL / local), occupancy-tax registration, lodging/hotel health permit, food-service permit (prepared breakfast), pool operating permit, elevator certificate of operation, sign permit, music/TV performance licenses | Yearly |
| Inspections | Fire marshal, fire alarm (NFPA 72), sprinklers (NFPA 25), extinguishers (NFPA 10), backflow test, elevator state inspection, boiler/water heater (if over threshold), kitchen hood suppression **only if** breakfast cooking makes grease vapour | Quarterly to yearly |
| Inspection readiness (unannounced) | Health department (food), health department (pool) | Last result + open corrections |
| Contracts (AMC / service) | Elevator maintenance, HVAC/PTAC, fire alarm monitoring, pest control, waste hauling, pool service, landscaping/snow, internet & TV, key-card locks, ID scanner subscription, card processing, laundry/linen, breakfast supplier | Yearly, often auto-renew |
| Insurance | Property, general liability, umbrella, workers' comp, cyber, EPLI, equipment breakdown, flood; **vendor certificates of insurance (COI)** | Yearly |
| Franchise | Franchise agreement term, PIP deadlines, brand quality-assurance inspections, PCI self-assessment, brand training | Per agreement |
| Staff certifications | Certified pool operator, food handler (ServSafe), CPR/first aid | 2-5 years |
| Routine checks (dashboard only, never emailed) | Monthly extinguisher visual, monthly emergency-light test, monthly elevator phone test, pool log present | Monthly |

Every starter item says **who to verify it with** and stays *Unverified* until someone confirms it against the real permit or certificate.

## 3. Red-team findings and how the design answers them

| # | Risk | Mitigation |
| --- | --- | --- |
| 1 | Reminder emails silently stop (spam, provider outage, job stopped) | Dashboard is the source of truth. "Last digest sent" banner turns red after 8 days. Daily job heartbeat (`digest_run`) alerts the owner if a run fails. Sending domain with SPF/DKIM. |
| 2 | Starter list is wrong or incomplete for VA/NC | Each item carries `verify_source` and starts **Unverified**; unverified count is a dashboard KPI. Phase 0 walk-through with fire marshal and health department. Not legal advice. |
| 3 | Auto-renew notice sent the wrong way | Contract stores **notice method and address**; "Notice sent" needs a tracking number or proof. Action-by date subtracts a mailing buffer (default 7 days). |
| 4 | Marked done with no proof | Done requires a proof upload (PDF/JPG/PNG, ≤ 20 MB) and the **new expiry date from that document**; next cycle starts from it. |
| 5 | Sensitive documents leak | Private storage, 5-minute signed links, every open audited. Emails carry no costs, documents or document links. Check the franchise agreement's confidentiality clause before uploading it. |
| 6 | Staff certifications turn into an HR file | Only certification name, holder's display name, expiry and certificate upload. No I-9 copies, ID numbers or birth dates. |
| 7 | Nobody does the setup | Guided setup per hotel with progress ("62 of 74 verified"); "Doesn't apply" must be chosen explicitly. |
| 8 | Reminder fatigue | Two tiers: compliance deadlines are emailed; routine monthly checks stay on the dashboard. |
| 9 | Responsible person leaves | Deactivating a staff login moves their items to the owner, with an alert. Every item has a backup (the hotel manager role). |
| 10 | Unannounced inspections don't fit a due date | Separate "inspection readiness" cards: last inspection, result, open corrections with their own deadlines. |
| 11 | Date-math bugs | One pure date module: month-end clamping (Jan 31 + 1 month = Feb 28), leap day, and weekends/holidays always move the action-by date **earlier**. Dates are date-only, Eastern time. Unit-tested. |
| 12 | Two LLCs, shared contracts | A contract links to one or both hotels with a cost share; documents belong to the signing LLC; managers see only their hotel. |
| 13 | Vendor works on site with an expired COI | Red flag when an active contract's vendor COI is expired or missing; warning 30 days ahead. |
| 14 | Malicious or huge uploads | Allow-list PDF/JPG/PNG, 20 MB cap, always downloaded (never rendered inline), served from storage, not the app origin. |
| 15 | Real data in the public demo | Demo data is fictional; a test rejects any phone number that is not 555-01xx, any email not @example.com, and any reference number not prefixed `DEMO-`. |
| 16 | Scope creep into a maintenance system | Stated out of scope (section 1). |
| 17 | Data loss | Soft delete with 30-day restore, daily database backups plus storage backups, yearly "export everything" ZIP for the owner. |
| 18 | Owner is a single point of failure | Owner gets everything; each manager gets their own hotel; optional delegate while the owner is away. |

## 4. Core rules

- **Two dates per item.** *Due* = expiry / inspection due / contract end. *Action-by* = the date to start acting:
  - auto-renewing contract: `end - notice days - mailing buffer`
  - everything else: `due - lead days`
  - then moved earlier off weekends and US federal holidays.
- **Buckets** use the action-by date: Overdue, This month, Next month, Later. A separate "Expired" status shows when the due date itself has passed.
- **Reminders:** weekly digest (Monday 7 AM Eastern) plus an immediate email when something becomes overdue. Owner: both hotels. Each manager: their own hotel. Owner can switch managers off. Contents: item title, hotel, action-by date and a link to the dashboard only.
- **Roles:** Owner sees everything including costs. Manager sees their hotel's items; costs and documents of franchise, loan and insurance items are owner-only. Front desk: no access.

## 5. Database (Supabase)

New tables: `vendor`, `obligation`, `obligation_property`, `obligation_cycle`, `obligation_task`, `document`, `template`, `digest_run` (plus `legal_entity` on `property`). See Tab 2 of the proposal site for columns, relationships and the access matrix. Due-date buckets come from one database view; a nightly pg_cron job flags overdue items and a scheduled function sends the digest and writes `digest_run`.

## 6. Proposal site changes

- **Tab 1:** new section 1.5 "Contracts, licenses & inspections" (what's tracked, two-date rule, dashboard, safeguards, reminders); scope, architecture (email service, private storage), roadmap phase 4, cost (email service), open questions.
- **Tab 2:** eight new tables in `schema.json`, so the ERD, table cards and access matrix update; two new "deliberately not stored" items; "Contracts & compliance" badge.
- **Tab 3:** new demo **3c · Contracts & Compliance**: role switch (owner / each manager / front desk), digest heartbeat, KPI row, overdue / this month / next month lists, inspection-readiness cards, routine checks, item detail with checklist, notice-sent proof and proof-required "Mark done", vendors with COI flags, guided setup with verify + staff deactivation, email digest preview per recipient, owner-only cost forecast.
- **Logic + tests:** `addMonths` clamps month-end; `prevBusinessDay`, `actionBy`, `dueBucket`, `validateDone`, `coiStatus`, `digestFor`, `costShare`, `digestHealthy`, `reassignOwner`. Data tests for referential integrity, bucket coverage and fictional-data rules.

## 7. Roadmap

| Phase | Scope | Exit criteria |
| --- | --- | --- |
| 0 | Verify state/county requirements per hotel; gather current contracts, permits and COIs | Starter list verified or marked "doesn't apply" |
| 4a | Items, documents, dashboard, proof-required done, setup | Every current item entered for both hotels |
| 4b | Digest + heartbeat, vendor COIs, staff deactivation hand-off | No missed action-by date for one quarter |
| 4c | Cost forecast, PIP and brand-inspection tracking, staff certifications | Yearly budget built from the tracker |

## 8. Open questions

1. What cooking equipment does each breakfast use? (decides hood suppression)
2. Is each pool indoor or outdoor? (seasonal open/close dates)
3. Do any current contracts require certified mail for cancellation?
4. Who is each hotel's manager, and should both get reminder emails?
