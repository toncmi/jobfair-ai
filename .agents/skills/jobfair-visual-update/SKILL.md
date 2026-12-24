---
name: jobfair-visual-update
description: Update Job Fair AI visuals and kiosk screens while preserving the event theme, flow, privacy gates, and Next.js 16.4.5 conventions.
---

# Job Fair visual update

Use this skill when changing the landing page, kiosk screens, booth artwork, or motion.

## Before editing

1. Read the relevant sections of `claudedocs/jobfair-ai-experience-roadmap.md` and `AGENTS.md`.
2. Read the matching guide under `node_modules/next/dist/docs/` before using or changing a Next.js API. This repo uses Next.js 16.4.5; do not assume older conventions.
3. Inspect the actual route and component used by the screen. The shared kiosk shell is in `src/components/kiosk/KioskApp.tsx`; booth flows are in `PhotoFlow.tsx`, `InterviewFlow.tsx`, `HumanFlow.tsx`, and `BusinessFlow.tsx`.
4. For design choices, follow the installed `frontend-design` skill if available. Keep the existing midnight navy, cyan, Chiang Mai career imagery, clear Thai typography, and large touch targets.

## Design and implementation

- Make the next action obvious at kiosk distance. Keep consent before any camera, microphone, or external AI processing.
- Use booth-specific visuals to explain the step. Never cover camera previews, generated results, QR codes, warnings, or required consent text.
- Keep motion restrained, intentional, and compatible with `prefers-reduced-motion`.
- Preserve keyboard focus, accessible names, mobile artifact-receive screens, and offline/error/closed states.
- Do not add remote image dependencies when a project asset can be used.
- Never bypass production kiosk authentication or alter consent, retention, or asset-rights checks for visual convenience.
- Do not call paid generation endpoints while visually checking a page. Use local fixtures or stop before the generation action.

## Review

- Review the edited screen at kiosk landscape and a narrow viewport.
- Check that local assets load and that the visible copy and primary button match the actual next action.
- Run `npm run lint` after implementation. Do not claim a full flow works from a welcome-screen check alone.
- Update the roadmap with evidence and remaining steps; distinguish visual inspection from an end-to-end activity run.
