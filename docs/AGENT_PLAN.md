# Agent plan: in-app agent loop and MCP server, production grade

Status: plan v2 (after critique). Executes in order: Part A, gate, Part B, gate. Binding rules stay in `docs/AGENT_CONTRACT.md`; this file is the work plan.

## 1. Plan v1 (first draft)
A1 loop, A2 tests, B1 MCP server, B2 forward `create_draft` and `run_fact_check` from MCP to the app AI route, B3 test, review.

## 2. What is wrong with v1 (critique)
| # | Problem | Why it matters |
|---|---|---|
| 1 | B2 cannot work. `handleAiRequest` refuses every API key by design (no `userWorkspaceId`), so an MCP key can never call the AI route. | Opening the route to keys would let any key spend AI credit, which the app deliberately forbids. |
| 2 | A run is one HTTP request, 150 s, inside a 200 s function. | A crash or timeout leaves a `RUNNING` run forever; nothing resumes, cancels or limits concurrency. Not production behaviour. |
| 3 | No agent kill switch. The sender has one; agents do not. | An enterprise system needs one control that stops all agent activity at once. |
| 4 | Dollar cap can be overshot by the inner fact check. | A hard cap that can be exceeded is not a hard cap. |
| 5 | Audit steps are only "append-only by convention". | Cannot show after the fact that a run was not edited. Needs tamper evidence. |
| 6 | Nothing ran against a real CRM or the real Anthropic API; `mcp/src/main.ts` never ran. | Everything so far is proven only against fakes. |
| 7 | No screen. The owner can start a run only with a raw POST. | Not usable by the owner. |
| 8 | Prompt injection is tested only with a few hand-written strings. | Needs a standing adversarial suite that runs in CI. |
| 9 | MCP has no CI job, no lockfile, no pinned or script-free install; SDK v1 is maintenance-only. | Supply-chain and drift risk. |
| 10 | Two copies of the tool schemas, held equal by a test. | Works, but a build-time copy step is safer than a hand copy. |
| 11 | `agentStep` is append-only only by convention in the CRM. | Mirrored by hash chain (see 3, A1); the CRM cannot enforce it. |
| 12 | The unscored research note shows "0 of 30". | Misleading to the owner. |
| 13 | An Admin API key is needed to create the agent role and to run live checks. Only the owner can create it. | Must be raised now, not at the end. |

## 3. Plan v2 (what we execute)

### Part A: in-app agent loop (execute first)
- **A1 Durable runs** (knitting-ai). States `QUEUED, RUNNING, DONE, STOPPED, CANCELLED, FAILED`. Lease and heartbeat on a run; a stale `RUNNING` run is closed as `FAILED` by the next request or a scheduled function. Resume is not offered: a failed run is restarted by the owner. One active run per company. Global concurrency limit. Owner-triggered cancel. A global "Stop all agents" setting that every loop and tool reads before each step (fail closed if unreadable). Pre-reserve worst-case cost of the inner fact check inside the run's own cap. Hash-chain every `agentStep` (each stores the SHA-256 of the previous step's hash plus its own content) and verify the chain when a run is read. Fix the "0 of 30" display. Add structured logs with run id and step number.
- **A2 Screens** (knitting-frontend). Agent runs list, run detail with the step timeline and chain check result, Start research run button on a company, Stop button, Stop all agents control. Uses `docs/DESIGN_SPEC.md` and the knitting-ui-design skill.
- **A3 Evidence** (knitting-tester). Adversarial injection suite (at least 25 cases: instruction override, fake tool results, tool-name smuggling, oversized output, unicode tricks, nested delimiters), run in CI. A live-gated contract test of the Anthropic tool-use client (skipped without a key, runs when `KNITTING_LIVE_AI=1`). Concurrency tests: two runs on one company, cancel during a tool call, crash then stale-run cleanup.
- **A4 Review gate** (knitting-reviewer, read-only). Findings fixed before Part B starts.
- **Gate A:** typecheck and all unit tests green in `app/`, reviewer has no open high findings, docs and `OWNER_TASKS.md` updated, no commit without the owner.

### Part B: MCP server (execute second)
- **B1 Proposal queue instead of forwarding** (knitting-backend + knitting-ai). Replace the MCP `create_draft` write with a new CRM object `agentProposal` (person, company, subject, body, evidence ids, source `MCP`, state `PENDING_CHECK`). An app logic function triggered by a new `agentProposal` runs Part A's exact fact gate with the app's own Claude key and budget, then either creates the ordinary draft (`PROMOTED`) or records the reasons (`REJECTED`). MCP never holds a Claude key, never sees an address, never spends money. One implementation of the gate. The agent role may create `agentProposal` and read its state, nothing else new.
- **B2 Hardening**. Move to the current stable MCP SDK (v2) after checking its docs; commit a lockfile; install with `npm ci --ignore-scripts`; build step that generates `mcp/src/tool-definitions.ts` from `app/src/ai/agent/tool-definitions.ts` (no hand copy); add an `mcp` job to `.github/workflows/ci.yml`; typecheck `main.ts`; run `test:stdio`; add a version and a startup banner on stderr (never stdout).
- **B3 Live checks** (needs the owner, see section 5). Create the agent role and key on a throwaway or the local CRM, run `check:role` (every line PASS), run one end-to-end session: Claude Code connects, searches, saves a note, proposes a draft, the draft is promoted or rejected.
- **B4 Review gate** (knitting-tester, then knitting-reviewer). Includes: key redaction, forbidden-field reads, Admin-key refusal, role cannot read contact-method verification, proposal cannot bypass the gate, tool list has no approve/send/delete.
- **Gate B:** same standard as Gate A, plus the live checks in B3 recorded in `docs/ACCEPTANCE.md`.

### Out of scope, and why
- Remote (HTTP) MCP transport with OAuth: one owner, one machine, stdio is the smaller attack surface. Revisit only if a second user needs it.
- Web browsing tools for the agent: external text is the main injection source. Add only after Gate A and B, behind their own allow-list.
- Any agent path to approve, send, or change suppression: never.

### Gate A: passed (app 0.18.0)
Typecheck clean, 1597 tests pass (3 live tests skipped), A4 review had no high findings, M1 to M4 and the low findings fixed with failing-first tests. Still unproven: anything against a real CRM or the real Claude API (needs the owner's Admin key and Claude key, section 5). The `mcp/` code still sends `researchedAt` and must drop it in B1.

## 4. Order of work
1. A1 -> A2 -> A3 -> A4 -> Gate A
2. B1 -> B2 -> B3 -> B4 -> Gate B
One builder at a time per step. Each builder reports files, test results and gaps; the lead checks the claim before the next step starts.

## 5. Owner-only blockers (raise now)
- Install app 0.15.0 and later versions into the local CRM (needs an Admin API key from Settings > Developers; only the owner can create it).
- Create the "Knitting agent" role and its API key (`node app/src/roles/agent-role.ts`, key through `read -rs`, never pasted in chat).
- An Anthropic API key in the app settings, for the one live test, with a low spend stop.
Everything else can proceed without these; the live checks wait for them.
