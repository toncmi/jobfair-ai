---
name: jobfair-cost-review
description: Review Job Fair AI usage and costs by station and job type using authorized read-only Admin data, and identify evidence-based savings opportunities.
---

# Job Fair cost review

Use this skill to summarize API spending, completion/failure counts, and processing times.

## Data access

- Read `src/lib/admin/dashboard.ts`, `src/lib/admin/labels.ts`, and the Admin dashboard UI to understand field definitions.
- Use only an already authorized Admin session or a specifically authorized read-only data export. Never ask for, print, save, or transmit cookies, passwords, API keys, or participant content.
- Do not use the kiosk development auth bypass for Admin access. Do not mutate live data or invoke AI jobs.
- If authorized data is unavailable, state that the baseline is unavailable. Do not infer spending from `cost-estimates.ts`; those are reserves, not actual recorded cost.

## Report

Report date range and timezone, then group actual USD cost, job counts, failed jobs, and average duration by station/activity and job type/model where available. Flag missing usage records separately. Compare cost per completed session only when the denominator is known. Separate observed savings from proposals and state what calls a proposal would avoid.

Never include participant prompts, answers, audio, images, phone numbers, artifact URLs/tokens, or other personal data in the report.
