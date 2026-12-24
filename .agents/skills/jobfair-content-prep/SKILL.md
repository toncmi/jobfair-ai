---
name: jobfair-content-prep
description: Draft and quality-check Job Fair interview questions and presenter scripts in staging files for staff review, without publishing to the live content store.
---

# Job Fair content preparation

Use this skill for reusable interview-question banks, presenter examples, and booth copy.

## Rules

- Read the roadmap and the relevant activity definitions in `src/lib/activities.ts` plus the content schema/validation before drafting.
- Write candidates only under `claudedocs/staging/`. Never write directly to the database, call admin content APIs, or publish content.
- Keep examples suitable for a public career event in Chiang Mai. Use plain Thai, inclusive language, realistic entry-level contexts, and no request for sensitive personal data.
- Interview prompts must be answerable by the named job position and experience level. Avoid duplicates in intent, leading questions, discriminatory criteria, and claims that imply a guaranteed hiring outcome.
- Presenter samples must be clearly labeled as examples, avoid impersonating real people, and not claim endorsement or official statements.
- Keep participant-specific photos, audio, transcripts, answers, phone numbers, QR tokens, credentials, and secrets out of prompts and staging files.

## Review checklist

For each candidate include the booth, job/level or script topic, prompt, expected skill being practiced, and a short reviewer note. Check Thai spelling, clarity, duplicate meaning, privacy, fairness, and schema compatibility. Add `status: pending_staff_review`; never label a draft approved.

Do not report projected API savings as actual savings. Explain which existing model call a reusable item could avoid and what participant-specific work still needs the API.
