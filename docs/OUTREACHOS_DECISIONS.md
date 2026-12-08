# Decisions and next steps

8 December 2026. Basis: `OUTREACHOS_REPOSITORY_AUDIT.md`.

## Already settled, keep
- Twenty app plus a separate sender service (approved by the owner, 7 December). No fork, no new CRM.
- Product name **Knitting** (owner, 7 December). The blueprint says OutreachOS "unless the owner
  confirms a different name", so Knitting stays unless you now say otherwise.
- Existing `knitting-*` agents and skills; the blueprint's list is not created beside them.

## Recommended, awaiting your yes
1. **Next work is Phase 2, candidate profile and resumes.** Phases 1 and 3 are largely there;
   resumes are what blocks sending a real application.
2. Order: facts import and approval → job fit score → resume PDF → attachment in the sender with a
   safety review.
3. Keep `scraper/` as a stop-gap on your Mac. Do not put it on a server. Later, move Hacker News
   into the app's discovery and retire the rest.
4. Build no orchestrator until resumes and one real send work (§4.2 warns against many services).
5. Narrow the AWS access to read-only, or remove it, until a deployment is planned.

## Questions only you can answer
| # | Question | Why it matters |
|---|---|---|
| 1 | Keep the name Knitting? | |
| 2 | Keep the Y Combinator source after its terms are checked, or drop it? | audit §5.1 |
| 3 | Which resume files are authoritative? | source of every fact |
| 4 | Your location and work authorisation? | which "remote" roles are open to you |
| 5 | Which mailbox sends? | Gmail setup |
| 6 | Which providers do you already pay for? Monthly cap? | blueprint suggests ₹5,000 including server |
| 7 | Reply sync, or send-only? | reading replies needs a wider Gmail permission |
| 8 | How long to keep captured pages, messages, resumes? | privacy |
