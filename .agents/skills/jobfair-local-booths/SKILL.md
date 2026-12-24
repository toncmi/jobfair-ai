---
name: jobfair-local-booths
description: Prepare and test the localhost Job Fair AI rehearsal pack for photo scenes, interview questions and presenter examples. Run the offline Booth 03 animated presenter, QR receiver and zero-cost smoke test. Use when refreshing local booth content or checking Skill integration before an event.
---

Run from the jobfair-ai repository root. Use only synthetic, non-personal content.
Keep drafts under claudedocs/staging. Never run the CLI from a visitor request.

1. Check booth-examples.json and interview-question-candidates.json in staging. Preserve pending_staff_review and disabled flags. Use jobfair-content-prep for new interview drafts.
2. Run npm run skills:prepare. Fix invalid inputs before continuing. Do not edit booths.local.json directly.
3. Confirm JOBFAIR_LOCAL_PACK=1 in .env.development.local without displaying secrets. Use local PostgreSQL and Redis only. Start npm run dev and npm run worker:local if absent. Avoid duplicate workers.
4. Run npm run skills:check. Check scene count, 54 interview cases, five topics, presenter availability and one worker. A full staff bank has priority over rehearsal questions. Report the observed local count.
5. Report failures separately from paid provider and hardware checks. This command never tests real generation. Keep drafts out of production. To disable the pack, set JOBFAIR_LOCAL_PACK=0 and restart both local processes.

## Booth 03 offline presenter

- Keep JOBFAIR_LOCAL_PACK=1 and NEXT_PUBLIC_LOCAL_PRESENTER=1 in .env.development.local. Restart both processes after configuration changes. Confirm the web app offers /avatars/local-blue.png before generating. Never substitute an online provider for a failed offline job.
- On Windows use the Thai Pattara speech voice, Node 22, PowerShell and FFmpeg. Run npm run dev and npm run worker:local, using one worker only. The worker publishes its LAN receiver address on TCP 3910 via Redis. Use PRESENTER_INTERFACE if multiple private network adapters are present. Restart after changing Wi-Fi.
- Use a trusted Wi-Fi network. The link is plain HTTP and grants playback, download and deletion to anyone who has it. Test with a separate phone before public use. Never put participant QR codes in docs or exported recordings.
- For an automated synthetic rehearsal use Chrome, Python with OpenCV and playwright-core. Set JOBFAIR_PLAYWRIGHT_PATH to the installed playwright-core directory if it is outside the project. Run npm run presenter:check to generate a blue clip, decode the QR from the kiosk, play and download it, verify zero usage and test erasure. Run npm run presenter:check -- --sample only to leave a synthetic mint sample QR until expiry. Outputs are in claudedocs/film.
- The renderer in scripts/presenter consumes a private temporary script and audio per job. Never run user input as a shell command. It uses a cartoon and amplitude-based mouth movements, one Thai voice and timed text. Local rules are limited keyword checks. Only use fictional, non-personal text for demos.
