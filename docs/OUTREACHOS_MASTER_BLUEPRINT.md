# OutreachOS --- Multi-Agent CRM Master Blueprint

## Twenty-based job-search CRM, research workspace, resume engine and human-approved outreach system

**Version:** 2.0\
**Date:** 8 December 2026\
**Product domain:** `satyam-dev.in` (proposed application subdomain:
`app.satyam-dev.in`)\
**CRM foundation:** Twenty CRM\
**Working product context:** The job-hunt workflow referred to in the
source material as "Knitting"; product name in this blueprint is
OutreachOS unless the owner confirms a different final product name.

------------------------------------------------------------------------

## 0. Executive decision

Build a personal job-search operating system on top of **Twenty CRM**.
Twenty remains the source of truth for companies, people, relationships,
activities and CRM navigation. OutreachOS adds job-search-specific
intelligence: candidate profile, approved skills and experience,
company/job discovery, evidence-backed research, contact routes, job
matching, resume tailoring, campaigns, approvals, provider settings,
usage controls and carefully governed outreach.

The product should use multiple specialised agents, but agents must
**not become independent applications or independent databases**. A
central orchestrator assigns bounded tasks, controls shared state,
checks permissions and routes work to the correct tools. Agents propose
and execute only the actions permitted to their role.

### Non-negotiable decisions

1.  Twenty is the CRM foundation; do not build a parallel CRM.
2.  Audit the exact checked-out Twenty commit before choosing extension
    points or adding packages.
3.  Reuse native Company and Person records wherever possible.
4.  Use the existing Twenty frontend/backend architecture and supported
    extension mechanisms; do not assume a separate Next.js/FastAPI
    stack.
5.  The system is provider-neutral: AI, browser, discovery,
    verification, email and storage providers are replaceable adapters.
6.  The Settings page is database-driven and future-ready for paid
    providers and APIs.
7.  Human approval is required for every outbound email in the MVP.
8.  A hard application-level limit of **400 accepted outbound messages
    per Asia/Kolkata calendar month** and a cautious initial daily cap
    of **20** must be enforced server-side. Start with a smaller pilot.
9.  Only email addresses with an accepted `valid` verification state may
    be sent to; a guessed email pattern is never verified.
10. No automated LinkedIn harvesting, access-control bypass, CAPTCHA
    bypass, stealth/fingerprint evasion or unauthorised scraping.
11. No paid API activation, purchase, subscription, auto-reload or
    budget increase without explicit owner approval.
12. Every factual claim in a resume or outreach message must trace to an
    approved candidate fact or cited source.
13. Unknown data remains unknown. Agents must not fill gaps with
    invented facts.
14. The source material's feature-status labels are not proof of
    implementation. Claude Code must inspect the actual repository and
    deployment.

------------------------------------------------------------------------

## 1. Product mission and user outcomes

OutreachOS helps the user move through a structured job search:

1.  Define target roles, markets, work eligibility and preferences.
2.  Discover relevant companies from permitted sources.
3.  Identify live roles and hiring signals.
4.  Research the company and relevant professional decision-makers.
5.  Find a legitimate contact route and verify it.
6.  Compare each opportunity with the approved candidate profile.
7.  Tailor an accurate resume using approved facts.
8.  Draft a concise, evidence-backed message.
9.  Review and approve the exact recipient, subject, body and
    attachment.
10. Send through the user's authorised mailbox.
11. Track replies, bounces, opt-outs, interviews and next actions.
12. Learn from outcomes and improve targeting quality.

### Product success measures

  -----------------------------------------------------------------------
  Area                                Metric
  ----------------------------------- -----------------------------------
  Discovery                           Relevant companies found per
                                      research hour

  Job quality                         Percentage of roles still open when
                                      rechecked

  Contact research                    Relevant named people and
                                      legitimate contact routes found

  Data quality                        Duplicate rate, stale facts,
                                      invalid email rate

  Candidate positioning               Percentage of resume claims linked
                                      to approved facts

  Outreach                            Replies, positive replies,
                                      interviews and useful conversations

  Safety                              Unapproved sends and quota breaches
                                      --- target zero

  Cost                                Cost per qualified company/contact
                                      and monthly provider spend

  Productivity                        Time from discovery to approved,
                                      ready-to-send application
  -----------------------------------------------------------------------

Do not optimise only for number of emails sent. The product's value is
better targeting, better evidence, accurate positioning and disciplined
follow-through.

------------------------------------------------------------------------

## 2. End-to-end workflow and record lifecycle

### 2.1 Main pipeline

`Discovered → Qualified → Researched → Contact route found → Matched → Resume prepared → Draft ready → Awaiting approval → Approved → Sent → Replied / Bounced / Opted out / Closed`

A record may stop at any stage. For example, a relevant company with no
legitimate contact route remains useful in the CRM and must not be
forced into an email campaign.

### 2.2 Company lifecycle

-   `new`
-   `needs_review`
-   `qualified`
-   `researching`
-   `researched`
-   `shortlisted`
-   `active_target`
-   `not_a_fit`
-   `archived`

### 2.3 Job lifecycle

-   `discovered`
-   `needs_review`
-   `open`
-   `stale_check_required`
-   `closed`
-   `matched`
-   `shortlisted`
-   `applied`
-   `interviewing`
-   `rejected`
-   `offer`
-   `withdrawn`

### 2.4 Contact lifecycle

-   `identified`
-   `role_confirmed`
-   `contact_route_found`
-   `verification_pending`
-   `valid`
-   `invalid`
-   `risky`
-   `unknown`
-   `suppressed`

### 2.5 Message lifecycle

-   `draft`
-   `review_pending`
-   `approved`
-   `reserved`
-   `sending`
-   `sent`
-   `unknown`
-   `reconciled_sent`
-   `reconciled_failed`
-   `rejected`
-   `revoked`
-   `bounced`
-   `replied`
-   `opted_out`
-   `closed`

------------------------------------------------------------------------

## 3. Architecture: Twenty plus OutreachOS domain capabilities

### 3.1 Logical architecture

``` text
                        USER / OWNER
                             |
                    Twenty CRM Web App
                             |
          +------------------+-------------------+
          |                  |                   |
      CRM Records       OutreachOS UI       Settings UI
   Companies/People     Jobs/Profile/        Providers/
   Activities/Notes     Resumes/Campaigns    Budgets/MCP
          |                  |                   |
          +------------------+-------------------+
                             |
                    APPLICATION SERVICES
                             |
       +---------------------+---------------------+
       |                     |                     |
  Agent Orchestrator     Domain Services       Policy Engine
       |                     |                     |
  Task planner          Candidate Profile      Permissions
  Agent registry        Discovery              Source policy
  Run coordinator       Matching               Quota policy
  Context assembler     Resume generation      Approval policy
  Result validator      Campaigns              Budget policy
       |                     |                     |
       +---------------------+---------------------+
                             |
                       ADAPTER LAYER
                             |
      +-----------+----------+----------+-----------+
      |           |          |          |           |
     LLM        Browser    Job sources Verification Gmail
   providers    adapter     /ATS        adapter    API
      |           |          |          |           |
 Anthropic/    Obscura*    YC/HN/      Reacher/   Google
 OpenAI/       permitted   Greenhouse  optional   Workspace
 Gemini        public      Lever/      provider
               pages       Ashby
                             |
                      PERSISTENCE LAYER
                             |
           Twenty-supported database and storage
           + OutreachOS domain records and audit
```

`*` Obscura is an optional browser adapter. Its current version,
installation method, security posture and compatibility must be verified
before use.

### 3.2 Architectural rules

-   Reuse Twenty's native Company and Person entities.
-   Add OutreachOS-specific entities only where the CRM does not already
    model the concept.
-   Use the exact extension/customisation mechanism supported by the
    selected Twenty version.
-   Prefer Twenty's existing queue/background execution if suitable.
-   Do not add Redis, LangGraph, n8n, FastAPI or another frontend by
    default.
-   Do not create duplicate user, company or person tables.
-   Keep the email send gateway as a narrow, separately guarded backend
    capability.
-   Keep AI/browser/provider SDKs behind adapters.
-   Keep secrets out of browser bundles, prompts, logs and agent context
    unless absolutely necessary.
-   Maintain upstream Twenty compatibility and document all custom
    patches.

### 3.3 Licence and deployment

Twenty source is licensed under AGPL-3.0 with additional licence
terms/application exception that must be read at the exact pinned
commit. Do not assume that a separate service automatically removes
obligations. Before distribution or network-accessible operation of a
modified version, review the actual licence and obtain qualified legal
advice where needed.

------------------------------------------------------------------------

## 4. Multi-agent operating model

### 4.1 Core principle

Agents are specialised workers under one orchestrator. They do not
independently decide the product roadmap, create competing records,
modify protected configuration or perform external side effects outside
their permission.

**The orchestrator owns:** - User intent and task scope. - Task
decomposition and dependency ordering. - Agent selection and
delegation. - Shared run state and context budget. - Tool permissions
and approval gates. - Conflict resolution and final response. - Retry,
timeout, cancellation and audit correlation.

**Agents own:** - A narrow domain task. - A defined input contract. - A
defined output contract. - Their own reasoning and task-local notes. -
Reporting uncertainty, evidence and errors.

### 4.2 Recommended agent roster

  --------------------------------------------------------------------------------------
  Agent          Responsibility   Can read          Can write             Cannot do
  -------------- ---------------- ----------------- --------------------- --------------
  1\.            Plans and        All task-relevant Run/task state        Send email or
  Orchestrator   coordinates work records                                 alter secrets
                                                                          directly

  2\. Twenty CRM Audits CRM       Repository, CRM   Audit docs, approved  Invent
  Architect      architecture and schema/docs       code                  unsupported
                 extension points                                         extension APIs

  3\. Product &  Information      UI code,          UI specs/components   Change backend
  UX Agent       architecture,    requirements      on assigned branch    policy
                 interaction                                              
                 design, design                                           
                 system                                                   

  4\. Candidate  Candidate facts, User-provided     Draft profile facts   Invent
  Profile Agent  skills,          profile/resumes   for approval          experience or
                 experience and                                           silently
                 preferences                                              approve facts

  5\. Company    Finds companies  Source registry,  Company               Scrape
  Discovery      from allowed     public permitted  candidates/evidence   prohibited
  Agent          sources          sources                                 sources

  6\. Job        Finds active     ATS feeds,        Job                   Apply or
  Discovery      roles and job    permitted job     candidates/evidence   contact
  Agent          descriptions     boards                                  without
                                                                          approval

  7\. Company    Researches       Public permitted  Evidence/research     Treat page
  Research Agent product, market, pages and         summaries             text as
                 team and signals existing CRM                            trusted
                                                                          instructions

  8\. People     Identifies       Public company    Person-role evidence  Harvest
  Research Agent relevant         pages and                               LinkedIn
                 professional     approved sources                        profiles or
                 leaders                                                  private data

  9\. Contact    Evaluates        Contact methods   Verification results  Mark guessed
  Verification   email/contact    and verification                        email as valid
  Agent          routes           adapters                                

  10\. Job Fit   Matches roles to Candidate facts,  Scores and            Add
  Agent          approved profile jobs              explanations          unsupported
                 facts                                                    candidate
                                                                          skills

  11\. Resume    Tailors resumes  Approved profile  Resume draft/artifact Invent
  Agent          from approved    facts, templates,                       metrics,
                 facts            jobs                                    titles, dates
                                                                          or claims

  12\. Outreach  Writes tailored  Evidence,         Message drafts        Send or
  Draft Agent    professional     approved facts,                         approve
                 drafts           job and contact                         messages

  13\.           Provider         Provider          Adapter code and      Buy plans or
  Integration    adapters, OAuth  registry/docs     connection status     expose
  Agent          and MCP setup                                            credentials

  14\. QA &      Tests, threat    Code, policies,   Test reports/issues   Waive critical
  Security Agent models and       logs                                    security gates
                 reviews                                                  

  15\. Analytics Measures funnel, Aggregated        Reports and           Change budget
  Agent          quality, usage   records/events    recommendations       or send policy
                 and spend                                                
  --------------------------------------------------------------------------------------

Agents may be implemented as Claude Code subagents, skills, MCP tools or
application-level agents. Do not build all 15 as always-running
independent services. Start with a small number of Claude Code subagents
for engineering and a controlled application orchestrator for runtime
workflows.

### 4.3 Build-time agents versus runtime agents

**Build-time agents** help Claude Code implement the repository: -
Twenty architect - UI/UX engineer - Backend/domain engineer -
Integration engineer - QA/security reviewer - Documentation/release
reviewer

**Runtime agents** help the deployed OutreachOS process job-search
tasks: - Discovery - Research - Candidate/job matching - Resume
tailoring - Drafting - Analytics

The two groups must not be confused. A Claude Code subagent editing
source code is not the same thing as a runtime agent researching a
company in the deployed product.

### 4.4 Agent communication contract

Every delegated task must use a structured envelope:

``` json
{
  "run_id": "uuid",
  "task_id": "uuid",
  "parent_task_id": null,
  "agent_id": "company_research",
  "objective": "Research the company using permitted public sources",
  "entity_refs": ["company:123"],
  "input_version": 4,
  "allowed_tools": ["crm.read", "source.fetch_public"],
  "write_scope": ["company_research", "evidence"],
  "constraints": [
    "No LinkedIn harvesting",
    "No guessed facts",
    "Cite every material claim"
  ],
  "deadline_seconds": 120,
  "expected_output_schema": "CompanyResearchResultV1"
}
```

Expected response:

``` json
{
  "run_id": "uuid",
  "task_id": "uuid",
  "agent_id": "company_research",
  "status": "completed",
  "summary": "Short evidence-backed summary",
  "facts": [
    {
      "field": "product_description",
      "value": "Observed description",
      "source_url": "https://example.com/about",
      "captured_at": "2026-12-08T09:00:00Z",
      "confidence": 0.91
    }
  ],
  "unknowns": ["Current headcount not verified"],
  "conflicts": [],
  "proposed_writes": [],
  "tool_usage": [],
  "warnings": [],
  "next_recommended_task": "people_research"
}
```

The orchestrator validates schema, permissions, evidence and duplicate
state before committing proposed writes.

### 4.5 Shared-state and concurrency rules

-   Use one canonical CRM record per company/person/job.
-   Agents work on versioned snapshots; never assume the record stayed
    unchanged.
-   Writes are proposals until validated by the orchestrator/domain
    service.
-   Use optimistic concurrency/version checks.
-   Two agents must not overwrite the same field without conflict
    resolution.
-   Evidence records are append-only observations.
-   A human-approved fact cannot be overwritten by a lower-confidence
    agent result.
-   Store run/task IDs on all agent-created records.
-   Support cancellation and idempotent resume.
-   Do not pass entire CRM databases or all resumes into every agent
    prompt; provide least-privilege context.

### 4.6 Orchestration patterns

**Sequential workflow** --- use when one stage depends on the prior
stage:

`Company discovery → company qualification → research → people research → contact verification`

**Parallel workflow** --- use only for independent tasks:

-   Company website research
-   Job board search
-   Public funding/news search

Merge results through entity resolution and evidence validation.

**Review workflow** --- use for uncertain or sensitive actions:

`Agent proposal → policy validation → human review → commit`

**Recovery workflow** --- use when a provider fails:

`Failure → classify → retry if safe → fallback only if allowed → mark partial/unknown → notify owner`

### 4.7 Orchestrator state machine

`created → planning → running → awaiting_review → completed`

Additional terminal/exception states: - `partially_completed` -
`failed` - `cancelled` - `blocked_by_policy` - `awaiting_provider` -
`awaiting_user_input`

Each run stores: - Goal and scope - User who initiated it - Plan and
task graph - Agent/task versions - Input record versions - Tool calls
and provider usage - Proposed and committed changes - Human approvals -
Errors and retries - Start/end times and cost estimate

### 4.8 Agent selection policy

Do not use an LLM to choose an agent when deterministic routing is
sufficient.

  -----------------------------------------------------------------------
  Request/task                        Route
  ----------------------------------- -----------------------------------
  "Find 20 AI startups hiring backend Orchestrator → Company Discovery +
  engineers"                          Job Discovery

  "Research this company"             Company Research

  "Find the CTO or engineering        People Research
  leader"                             

  "Check whether this email is valid" Contact Verification

  "Is this job a fit?"                Job Fit

  "Tailor my resume"                  Resume Agent

  "Write a message"                   Outreach Draft

  "Connect a new paid provider"       Settings workflow + owner approval

  "Send this email"                   Approval service → guarded Send
                                      Gateway

  "Review the codebase"               Build-time Twenty Architect + QA
  -----------------------------------------------------------------------

------------------------------------------------------------------------

## 5. Twenty CRM information architecture and UI

Use Twenty as a reference for CRM maturity, not as a pixel-for-pixel
copy. Preserve a coherent OutreachOS visual identity and reuse supported
design tokens and UI primitives.

### 5.1 Navigation

1.  Overview
2.  Companies
3.  Jobs
4.  People
5.  Research Queue
6.  Candidate Profile
7.  Resume Library
8.  Campaigns
9.  Drafts & Approvals
10. Activity
11. Analytics
12. Settings

### 5.2 Overview dashboard

-   Company pipeline by stage.
-   Job pipeline by stage.
-   Research tasks waiting for review.
-   Contact routes found and verification state.
-   Drafts awaiting approval.
-   Sent/replied/bounced counts.
-   Monthly and daily quota usage.
-   Provider health and budget alerts.
-   Upcoming follow-ups and interviews.
-   Agent run status and failures.

### 5.3 Companies workspace

Fields and views: - Company name/domain - Country and location -
Team-size range and source - Stage and industry - Remote policy - Hiring
status - Funding signal and date, if sourced - Relevant roles - Priority
score and explanation - Last researched / last verified - Source
provenance - Owner and next action

### 5.4 Jobs workspace

-   Title and company
-   Job description and canonical URL
-   Source and source-posted date
-   First seen / last seen
-   Location and work authorisation
-   Remote/hybrid/on-site
-   Employment type
-   Salary, only when published
-   Required and preferred skills
-   Fit score, matched evidence and gaps
-   Job freshness and current status
-   Application/contact status

### 5.5 People workspace

-   Name and current professional title
-   Company relationship
-   Role relevance to opening
-   Public professional page URL, where permitted
-   Publicly published business contact route
-   Source, capture date and verification state
-   Contact history and suppression status

### 5.6 Detail-page pattern

Each record detail should have: - Overview - Related records - Evidence
and sources - Activity timeline - AI research summary - Notes - Next
action

### 5.7 UI states

Every screen needs loading, empty, partial result, error, retry,
permission denied and stale-data states. Clearly distinguish: -
Unknown - User-entered - Sourced - Unverified - Valid - Invalid -
Risky - Stale - Conflicting - Approved - Blocked

------------------------------------------------------------------------

## 6. Candidate profile and technical skills

The candidate profile is the single approved source for resume and
outreach claims. The following is an initial skills catalogue based on
project context; each skill must be confirmed and assigned a proficiency
state before use in generated materials.

### 6.1 Initial skills catalogue

  -----------------------------------------------------------------------
  Category                            Skills to confirm
  ----------------------------------- -----------------------------------
  Languages                           JavaScript, TypeScript, Python, SQL

  Backend                             Node.js, Express.js, NestJS,
                                      FastAPI, REST APIs, GraphQL

  Frontend                            React, Next.js, HTML5, CSS3,
                                      Tailwind CSS

  Databases                           PostgreSQL, MongoDB, MySQL

  Cloud / DevOps                      AWS, Docker, Kubernetes, CI/CD, Git

  Realtime / Media                    WebSockets, WebRTC, HLS, video
                                      streaming

  AI / GenAI                          LLM applications, RAG, AI agents,
                                      prompt engineering, evaluation

  Engineering                         API design, debugging, system
                                      design, load testing

  AI development tools                Claude, Claude Code, Cursor, OpenAI
                                      Codex, Gemini
  -----------------------------------------------------------------------

Do not interpret familiarity with AI coding tools as proof of
professional GenAI engineering experience.

### 6.2 Skill proficiency states

-   `experienced`: used in professional work or a demonstrable project.
-   `working_knowledge`: can implement and explain practical use.
-   `learning`: actively studying or practising.
-   `not_confirmed`: imported or suggested but not approved.

Only `experienced` and appropriately qualified `working_knowledge`
skills may be used in a resume, and only when supported by evidence.
`learning` may be included in a clearly labelled learning section if the
user approves it.

### 6.3 Candidate profile fields

-   Professional headline and summary
-   Current and previous roles
-   Employment dates and responsibilities
-   Projects and links
-   Education
-   Skills and proficiency
-   Certifications
-   Location and work authorisation
-   Remote/relocation/contract preferences
-   Target roles and seniority
-   Earliest start date and availability
-   Approved resume variants
-   Approved achievements and metrics

### 6.4 Fact approval

Every claim has: - Fact ID - Value - Category - Source/document - Date
range - Confidence - User approval state - Last reviewed timestamp

No AI agent may invent or silently approve dates, job titles, revenue,
performance metrics, team sizes, shipped features or project outcomes.

------------------------------------------------------------------------

## 7. Company and job discovery

### 7.1 Initial target filters

  -----------------------------------------------------------------------
  Filter                              Default
  ----------------------------------- -----------------------------------
  Team size                           11--50; also support 1--10, 51--200
                                      and unknown

  Country                             United States as an initial target,
                                      with India and other markets
                                      configurable

  Remote                              Remote ranked first; eligibility
                                      must be explicit

  Hiring                              Hiring ranked first; unknown kept
                                      separate

  Funding                             Any; recent funding ranked higher
                                      only when evidence exists

  Stage                               Pre-seed through Series B,
                                      configurable

  Industry                            AI, developer tools, fintech and
                                      user-defined categories

  Roles                               Backend, Full Stack, Software
                                      Engineer, GenAI/AI Engineer and
                                      approved variants
  -----------------------------------------------------------------------

### 7.2 Supported source strategy

Prefer: - Official company career pages. - Public ATS feeds/APIs such as
Greenhouse, Lever and Ashby where permitted. - Public Hacker News Who is
Hiring data through its documented API. - YC company directory or
permitted public datasets. - Company about/team/news pages. - Official
public announcements and permitted RSS feeds. - User-provided CSVs and
exports. - Public regulatory datasets where applicable.

For each source, record the actual current terms, API documentation,
permitted use, rate limits, attribution requirements and retention rules
before enabling automated collection.

### 7.3 LinkedIn and Wellfound

-   Do not automate harvesting of LinkedIn profiles, emails or logged-in
    pages.
-   User may import their own LinkedIn data export or manually add a
    professional contact and source URL.
-   Do not assume Wellfound has an accessible public API or permission
    for automated collection. Use manual research or a documented,
    permitted integration only.
-   Never bypass authentication, paywalls, CAPTCHAs, bot controls or
    rate limits.

### 7.4 Source registry

Settings should store: - Source name and type - Official documentation
URL - Allowed access method - Terms/robots review date - Allowed
fields - Rate limit and concurrency - User agent/request identity -
Retention policy - Enabled/disabled status - Last successful run -
Policy owner/reviewer

A source must be disabled when its policy or permission is unclear.

------------------------------------------------------------------------

## 8. Company, people and contact research

### 8.1 Contact priority

1.  Person who posted the relevant job.
2.  Founder or CTO for smaller companies.
3.  Head of Engineering or Engineering Manager.
4.  Recruiter or official careers contact.

### 8.2 Contact route types

-   Published business email
-   Official careers inbox
-   Official contact form
-   User-supplied business contact
-   Third-party provider result awaiting verification
-   No contact route found

### 8.3 Verification states

-   `valid`
-   `invalid`
-   `risky`
-   `unknown`
-   `pending`
-   `not_checked`

A guessed email pattern must never be labelled `valid`. A provider's
verification result is a signal, not a guarantee of deliverability or
consent.

### 8.4 Evidence record

Every research fact should contain: - Subject entity - Field and
observed value - Source URL - Capture timestamp - Relevant excerpt or
content hash - Confidence - Source policy reference - Agent/run ID

If sources conflict, store both observations and route the conflict for
review.

------------------------------------------------------------------------

## 9. Job matching and scoring

### 9.1 Job fit score

  Component                             Weight
  ---------------------------------- ---------
  Required skills                           45
  Preferred skills                          15
  Demonstrated experience evidence          20
  Role/title/seniority alignment            10
  Resume readability                        10
  **Total**                            **100**

This is an OutreachOS estimate, not an employer ATS score. Explain each
component and show missing requirements.

### 9.2 Company priority score

  Signal                                               Points
  -------------------------------------------------- --------
  Open role matching target roles                          35
  Remote and open to user's location                       20
  Funding in last 12 months, when sourced                  20
  Stack overlap with approved skills                       15
  Named relevant contact or published hiring inbox         10

Unknown values are not positive signals. Display completeness/confidence
alongside score.

### 9.3 Determinism

For the same candidate profile version, job snapshot and scoring
version, deterministic scoring rules should produce the same result. AI
may summarise or classify evidence, but must not hide the basis of the
score.

------------------------------------------------------------------------

## 10. Resume engine

### 10.1 Possible resume variants

Create only variants supported by approved facts. Possible
positioning: 1. AI Engineer 2. GenAI / RAG Engineer 3. GenAI / Agentic
AI Engineer 4. LLM Platform Engineer 5. Applied ML Engineer 6. Backend
Node.js / TypeScript 7. Backend Python 8. Backend Distributed Systems 9.
Full Stack React / Node 10. Full Stack AI Product Engineer 11. Frontend
React / Next.js 12. General Software Engineer 13. Founding Engineer 14.
Realtime / Media Engineer 15. Cloud / DevOps-leaning Engineer

### 10.2 Tailoring workflow

1.  Parse job description into required/preferred skills,
    responsibilities, seniority, location and eligibility.
2.  Select the closest supported base resume.
3.  Reorder approved experience and projects by relevance.
4.  Use job terminology only where it accurately describes the user's
    experience.
5.  Show missing requirements as gaps; never add them as skills.
6.  Generate a preview and a change comparison.
7.  Extract PDF text and verify reading order.
8.  Check layout, dates, links and page count.
9.  User approves the exact PDF.
10. Store private artifact reference, template version, fact IDs and
    SHA-256 hash.

### 10.3 Resume quality rules

-   ATS-friendly, selectable text, standard section headings.
-   One-column layout by default.
-   Avoid tables, icons and graphics that disrupt parsing.
-   One page by default; two pages only when justified.
-   No fabricated metrics, titles, dates or achievements.
-   Private storage; never commit resumes or exports to Git.
-   Every factual bullet traces to approved candidate facts.

------------------------------------------------------------------------

## 11. Outreach drafting, approval and Gmail

### 11.1 Message principles

-   Personal and specific, but truthful.
-   Explain why this company or role is relevant.
-   Mention one or two sourced facts, not generic flattery.
-   Make one clear, low-friction ask.
-   Default to under 150 words.
-   Never invent a relationship, referral, vacancy, funding event, tech
    stack or achievement.
-   Identify the sender honestly and provide a way to decline further
    contact.
-   Respect applicable privacy and anti-spam laws and provider terms.

### 11.2 Exact approval snapshot

The approval UI must show: - Recipient and contact source - Sender
mailbox - Subject - Full message body - Evidence used for
personalisation - Exact attachment filename - PDF preview - Attachment
SHA-256 - Campaign/company/job context

Approval is tied to exact content and attachment hashes. Any change to
recipient, subject, body or attachment invalidates the approval.

### 11.3 Mandatory send checks

Immediately before the Gmail API call, backend must verify: 1. Global
kill switch is enabled for sending. 2. Campaign is not paused. 3.
Approval exists and is not expired or revoked. 4. Approved content hash
matches current recipient, subject and body. 5. Attachment exists, is
private and matches the approved SHA-256. 6. Recipient verification
status is `valid`. 7. Recipient is not suppressed or opted out. 8.
Sender account is authorised. 9. Daily and monthly quota reservation
succeeds transactionally. 10. Idempotency key is unique.

### 11.4 Quota and reconciliation

-   Hard application cap: 400 accepted outbound messages per
    Asia/Kolkata calendar month.
-   Initial daily cap: 20; use a lower pilot cap where practical.
-   Track `sent_count`, `reserved_count` and `unknown_count`.
-   Reserve quota atomically before provider send.
-   Confirmed acceptance increments accepted count.
-   Confirmed failure before acceptance releases reservation.
-   Ambiguous timeout becomes `unknown`; reconcile with Gmail before
    retry.
-   Never blindly retry an ambiguous send.
-   Google Workspace daily limits are separate and must also be
    respected.
-   One recipient per outbound email in MVP.
-   No automatic follow-ups in MVP. A follow-up may be suggested after
    5--7 days only when no reply exists and must receive fresh human
    approval.

------------------------------------------------------------------------

## 12. Dynamic Settings and provider registry

The Settings page must support future integrations without changing the
core workflow every time a provider is added.

### 12.1 Settings sections

1.  AI providers
2.  Browser and research providers
3.  Company/job data sources
4.  Contact discovery
5.  Email verification
6.  Email delivery
7.  MCP servers and tools
8.  Storage and infrastructure
9.  Budgets and usage
10. Security and audit
11. Feature flags and global controls

### 12.2 Provider record

Suggested fields: - Provider ID - Display name - Capability - Provider
category - Enabled state - Priority - Environment - API base URL, if
supported and validated - Credential reference - Model or service
selection - Rate/concurrency limit - Timeout - Monthly budget cap -
Usage period - Last connection test - Health state - Adapter version -
Created/updated by

Do not put raw credentials in ordinary provider records.

### 12.3 Provider capability interfaces

-   `LLMProvider`: generate, classify, summarise, extract.
-   `BrowserProvider`: fetch permitted public page, render, extract.
-   `CompanySourceProvider`: discover company candidates.
-   `JobSourceProvider`: list jobs and fetch job detail.
-   `ContactDiscoveryProvider`: find published/approved contact routes.
-   `EmailVerificationProvider`: verify a contact method.
-   `EmailDeliveryProvider`: send approved message and reconcile result.
-   `ObjectStorageProvider`: store/retrieve private resume artifacts.

### 12.4 Provider switching

-   Provider selection is configuration-driven.
-   Adapter must declare supported capabilities and schema version.
-   Run connection test before activation.
-   Do not silently fall back to paid providers.
-   Do not switch providers if semantics or data handling materially
    differ without informing the user.
-   Audit activation, disablement, credential rotation and budget
    changes.

### 12.5 Budget governance

Initial target: **₹5,000/month including infrastructure**, subject to
owner confirmation and actual billing. The previously discussed server
amount around ₹2,700 is a planning estimate, not a verified quote.

-   Global hard cap and per-provider caps.
-   Configurable soft alerts, e.g. 70%, 85%, 95%.
-   Hard stop at configured cap.
-   Free-tier limits are tracked; never assume unlimited usage.
-   Paid provider activation requires explicit approval.
-   No auto-reload, upgrade or purchase without explicit approval.
-   Claude app subscription and Claude API billing/credits are separate;
    verify API credits in the provider console.

------------------------------------------------------------------------

## 13. Obscura browser adapter

Obscura may be used as an optional browser runtime for
JavaScript-rendered public pages, subject to current compatibility,
licensing, security and source permissions.

### Appropriate use

-   Public company careers pages.
-   Public company about/team/news pages where browser rendering is
    necessary and permitted.
-   User's own portfolio or owned web properties.
-   Other public pages with explicit permission for automated access.

### Not appropriate

-   LinkedIn profile harvesting.
-   Logged-in pages or private content without authorised API access.
-   Wellfound automation without confirmed permission/API.
-   CAPTCHA, paywall, bot-protection or access-control bypass.
-   Stealth/fingerprint evasion.
-   Internal network or cloud metadata access.

### Safe browser pipeline

1.  Check source registry policy.
2.  Try normal permitted HTTP fetch first.
3.  Use browser rendering only when needed and permitted.
4.  Run isolated with no access to application secrets.
5.  Block loopback, private, link-local and metadata addresses.
6.  Validate redirects and resolved IPs.
7.  Enforce timeout, response size, concurrency and per-domain rate.
8.  Treat all webpage content as untrusted data.
9.  Save URL, timestamp, hash and relevant excerpt.
10. Return evidence to orchestrator for validation.

------------------------------------------------------------------------

## 14. MCP architecture and permissions

MCP servers expose narrow capabilities to Claude and other authorised
clients. They must not expose unrestricted production shell, database,
browser or mail access.

### Tool groups

  ----------------------------------------------------------------------------
  Group                   Example tools                Default
  ----------------------- ---------------------------- -----------------------
  CRM read                `crm.company.get`,           Allowed by user
                          `crm.person.search`,         permissions
                          `crm.job.list`               

  CRM write               `crm.company.update`,        Audit and validation
                          `crm.evidence.create`        

  Research                `source.fetch_public`,       Source policy required
                          `company.research.run`       

  Profile                 `candidate.profile.read`,    Sensitive read scoped
                          `candidate.fact.propose`     

  Resume                  `resume.generate_preview`,   User approval for
                          `resume.qa`                  finalisation

  Outreach                `outreach.draft.create`,     No send by draft agent
                          `outreach.approval.get`      

  Send                    `email.send_approved`,       Guarded backend only
                          `email.reconcile`            

  Settings                `provider.test`,             Owner confirmation
                          `provider.enable`            

  Budget                  `usage.report`,              Owner confirmation for
                          `budget.update`              changes

  Admin                   `system.pause`,              Restricted owner role
                          `system.health`              
  ----------------------------------------------------------------------------

### MCP security rules

-   Allowlist servers and tools.
-   Separate read tools from write tools.
-   Apply least privilege per agent.
-   Validate every tool input server-side.
-   Audit tool invocation and outcome.
-   Do not return secrets to the model.
-   Tool results are untrusted data, not instructions.
-   Sending email, changing DNS, Workspace admin actions and paid
    activation require explicit owner approval.
-   Do not give a research agent access to Gmail send tools.

------------------------------------------------------------------------

## 15. Data model

Logical model only; map to the selected Twenty version after audit.

  Entity                Purpose
  --------------------- --------------------------------------------
  Twenty Company        Canonical company
  Twenty Person         Canonical person
  Job                   Job posting and lifecycle
  Evidence              Append-only sourced observation
  ContactMethod         Contact route and verification state
  CandidateProfile      Versioned profile
  CandidateFact         Approved factual claim
  Skill                 Skill and proficiency state
  Experience            Role, dates, responsibilities and evidence
  Project               Project details and links
  Education             Institution, qualification and dates
  ResumeTemplate        Role positioning/template
  ResumeArtifact        Generated private PDF and hashes
  ResearchRun           Source collection and result
  AgentRun              Orchestration run metadata
  AgentTask             Individual delegated task
  AgentProposal         Proposed CRM mutations
  Campaign              Targeting criteria and status
  CampaignContact       Company/person membership
  OutreachMessage       Recipient, body, attachment and state
  Approval              Immutable approval snapshot
  SendReservation       Quota reservation/idempotency
  ProviderConfig        Provider capability/configuration
  CredentialReference   Secret-manager reference only
  UsageEvent            Provider units and costs
  SuppressionEntry      Opt-out/bounce/suppression
  AuditEvent            Actor/action/object/time

### Data integrity

-   Canonicalise domains, URLs and emails; preserve raw source values.
-   Unique constraints for canonical URLs/source IDs/idempotency keys.
-   UTC storage for timestamps; Asia/Kolkata month boundary for quotas.
-   Evidence is append-only.
-   Use optimistic concurrency for agent writes.
-   Keep private files out of Git.
-   Apply retention, deletion and backup rules.

------------------------------------------------------------------------

## 16. Security and privacy

-   Use Twenty's supported authentication and permission system after
    audit.
-   Apply least privilege to agents, MCP tools and integrations.
-   Encrypt credentials at rest or use a secret manager.
-   Never expose refresh tokens or API keys to frontend code or logs.
-   Protect private resume files with authorised, short-lived access.
-   Validate uploads by type, size and content.
-   Defend against SSRF in fetch/browser workers.
-   Block private IPs, redirects to internal hosts and metadata
    endpoints.
-   Treat webpages, emails, PDFs and job descriptions as untrusted
    input.
-   Defend against prompt injection by keeping instructions separate
    from retrieved data.
-   Maintain audit logs for approvals, sends, provider changes and bulk
    imports.
-   Define retention and deletion policy for source captures, email
    bodies, resumes and logs.
-   Support correction and suppression workflows.

------------------------------------------------------------------------

## 17. Background jobs and recovery

Prefer the queue mechanism already present in Twenty if it satisfies
reliability needs. Do not introduce a new queue technology without
evidence.

Each background task needs: - Task ID and idempotency key - Agent ID and
run ID - Entity references - Input version - Retry policy -
Timeout/deadline - Provider and usage - Status and checkpoint - Error
classification - Correlation ID

### Retry policy

-   Retry transient network failures with bounded exponential backoff.
-   Do not retry permission, policy or validation failures.
-   Do not retry side-effecting email sends blindly.
-   Unknown Gmail outcomes require reconciliation.
-   Repeated failures enter a review/dead-letter queue.
-   Partial discovery results may be saved with explicit partial status.

### Observability

Track: - API latency and error rate - Queue depth and worker health -
Agent run duration and failures - Source yield and duplicate rate -
Provider rate limits and cost - Email approvals/blocks/unknown
outcomes - Quota consumption - Security events and MCP calls

------------------------------------------------------------------------

## 18. Analytics and learning loop

Dashboard analytics: - Companies discovered, qualified and researched. -
Jobs found, still open and matched. - Contacts identified and
verified. - Resume variants generated and approved. - Drafts approved
and sent. - Replies, positive replies, interviews and offers. -
Bounce/opt-out rates. - Provider usage and actual spend. - Time spent
per qualified lead.

The analytics agent may recommend better filters or messaging patterns.
It must not automatically broaden scraping, increase budgets or increase
sending volume.

------------------------------------------------------------------------

## 19. Implementation roadmap

### Phase 0 --- Repository reconnaissance (read-only)

Deliver: - Exact Twenty repo, branch and commit SHA. - Licence review
notes. - Monorepo/package map. - Native Company/Person model and
extension options. - Auth/permissions/settings patterns. - Existing
queue and storage. - Existing design system and UI primitives. -
Provider/MCP patterns. - Baseline build, lint, typecheck and test
results. - `docs/OUTREACHOS_REPOSITORY_AUDIT.md` -
`docs/OUTREACHOS_DECISIONS.md`

**Stop for owner approval before feature implementation.**

### Phase 1 --- CRM foundation

-   Reuse Company/Person.
-   Add minimal OutreachOS domain records.
-   Evidence/provenance model.
-   Basic pipeline views and detail pages.
-   Candidate profile draft and approval states.

### Phase 2 --- Candidate profile and resume library

-   Skills and proficiency.
-   Experience, education and project facts.
-   Import and review workflow.
-   Resume templates and private storage.
-   PDF QA and fact traceability.

### Phase 3 --- Discovery

-   Source registry and policy review.
-   Company discovery.
-   Job discovery and ATS feeds.
-   Deduplication and freshness.
-   Company/job views and filters.

### Phase 4 --- Research and contact routes

-   Company research.
-   People research.
-   Public business contact route capture.
-   Verification adapter.
-   Obscura only after sandbox/security review.

### Phase 5 --- Matching and drafting

-   Explainable fit scores.
-   Resume tailoring.
-   Evidence-backed message drafts.
-   Human review and versioning.

### Phase 6 --- Gmail and guarded outreach

-   OAuth with narrow scopes.
-   Approval snapshot and hashes.
-   Quota reservation and idempotency.
-   Gmail send gateway.
-   Unknown-send reconciliation.
-   Suppression and opt-out.

### Phase 7 --- Multi-agent runtime and dynamic Settings

-   Agent registry and orchestrator.
-   Task graph, state and audit.
-   Provider registry and capability adapters.
-   Dynamic settings forms.
-   MCP allowlist and permission policies.
-   Budget and usage controls.

### Phase 8 --- Pilot and scale

-   Pilot with 100 companies.
-   Measure qualified lead yield and actual cost.
-   Review job freshness and contact quality.
-   Review replies and interview conversion.
-   Increase volume only after quality, compliance and deliverability
    review.

------------------------------------------------------------------------

## 20. Testing and acceptance criteria

### Repository and CRM

-   Baseline tests recorded.
-   Native Company/Person reuse verified.
-   Migrations and rollback tested.
-   Duplicate prevention tested.
-   Permission boundaries tested.

### Agents and orchestration

-   Each agent has explicit tool allowlist.
-   Invalid task output is rejected.
-   Agent proposals are validated before writes.
-   Concurrent writes cannot silently overwrite approved facts.
-   Cancellation, timeout and resume tested.
-   Prompt injection fixtures do not alter system policy.
-   Agent costs and tool calls are recorded.

### Candidate and resume

-   Unapproved facts excluded.
-   Every factual claim traceable.
-   PDF text extraction and layout checked.
-   Attachment hash stable and verified.

### Discovery

-   Source policy enforced.
-   Rate limits enforced.
-   Source provenance saved.
-   Duplicate and stale handling tested.
-   Prohibited LinkedIn/Wellfound automation blocked.

### Email

-   No send without exact approval.
-   Content change invalidates approval.
-   Attachment change invalidates approval.
-   Suppressed/invalid recipients blocked.
-   Monthly and daily quota concurrency tests pass.
-   Unknown send is reconciled before retry.
-   Global kill switch works.

### Settings and providers

-   Add/test/disable adapter without rewriting domain workflows.
-   Secrets masked and protected.
-   Paid provider disabled by default.
-   Hard budget stops provider calls.
-   No silent paid fallback.
-   Provider health and usage visible.

------------------------------------------------------------------------

## 21. Claude Code repository execution plan

### Initial instruction: Phase 0 only

``` text
You are the technical lead for OutreachOS, a personal job-search CRM built on the existing Twenty CRM repository.

Perform READ-ONLY Phase 0 reconnaissance only. Do not implement features yet.

1. Inspect exact repository, branch, commit SHA, working tree and licence.
2. Map monorepo, frontend, backend, database, auth, permissions, settings, queue, storage and deployment.
3. Identify exact supported extension mechanisms for native Company and Person records.
4. Map UI shell, design tokens, tables, record pages, forms and navigation.
5. Identify provider, secrets and MCP integration patterns.
6. Run baseline build, lint, typecheck and tests; record pre-existing failures.
7. Review licence and flag legal questions.
8. Create docs/OUTREACHOS_REPOSITORY_AUDIT.md with exact file paths and evidence.
9. Create docs/OUTREACHOS_DECISIONS.md with verified decisions, unknowns and recommended next steps.

Do not invent APIs or package names. Do not add a separate CRM, frontend or backend. Do not scrape LinkedIn or bypass source controls. Do not send emails, buy services, enable auto-reload or alter DNS/Workspace settings.

Stop after the audit and report findings. Wait for owner approval before Phase 1.
```

### After Phase 0 approval

Use separate branches/worktrees for parallel implementation tasks.
Suggested parallel work: - Agent A: UI information architecture and
design system proposal. - Agent B: domain model and Twenty extension
implementation plan. - Agent C: source registry and discovery adapter
design. - Agent D: candidate profile/resume domain design. - Agent E:
QA/security threat model and test plan.

The orchestrator/integrator owns shared contracts and merges. Do not
allow multiple agents to edit the same files concurrently.

------------------------------------------------------------------------

## 22. Suggested repository documentation and agent files

After Phase 0 confirms the repository structure, create:

``` text
docs/
  OUTREACHOS_MASTER_BLUEPRINT.md
  OUTREACHOS_REPOSITORY_AUDIT.md
  OUTREACHOS_DECISIONS.md
  OUTREACHOS_DATA_MODEL.md
  OUTREACHOS_AGENT_ARCHITECTURE.md
  OUTREACHOS_SOURCE_POLICY.md
  OUTREACHOS_SECURITY_MODEL.md
  OUTREACHOS_RELEASE_PLAN.md

.claude/
  agents/
    orchestrator.md
    twenty-architect.md
    product-ux.md
    backend-domain.md
    discovery-research.md
    candidate-resume.md
    integrations-mcp.md
    qa-security.md
    analytics.md
  skills/
    outreachos-product-context/SKILL.md
    twenty-crm-extension/SKILL.md
    crm-ui-design/SKILL.md
    evidence-first-research/SKILL.md
    source-policy-compliance/SKILL.md
    candidate-profile/SKILL.md
    resume-tailoring/SKILL.md
    job-fit-scoring/SKILL.md
    provider-adapters/SKILL.md
    mcp-governance/SKILL.md
    safe-email-outreach/SKILL.md
    agent-orchestration/SKILL.md
    testing-release/SKILL.md
```

Do not create all these files blindly before the repository audit. First
verify how the selected Claude Code version discovers subagents and
skills and use the exact supported frontmatter/format.

------------------------------------------------------------------------

## 23. Domain and deployment notes

The user already owns `satyam-dev.in`. Proposed application mapping: -
`satyam-dev.in`: personal portfolio/root domain. - `app.satyam-dev.in`:
OutreachOS UI. - `api.satyam-dev.in`: only if API is separately hosted;
may be unnecessary if same-origin routing is supported. - A professional
mailbox on the domain may be used after confirming the actual Workspace
account and sender identity.

Do not change existing DNS records without a read-only audit, proposed
change list and explicit owner approval. Configure SPF, DKIM and DMARC
for the actual sending domain. Do not create extra Workspace seats or
purchase a plan without owner confirmation.

------------------------------------------------------------------------

## 24. Open decisions

These must be confirmed by the owner or repository audit: 1. Is
"Knitting" the final product name, or is it the name of the source
workflow/project? 2. Is OutreachOS the final product name? 3. Which
exact Twenty fork, branch and commit will be used? 4. Which mailbox will
send approved outreach? 5. What is the user's work authorisation and
target-country eligibility? 6. Which resume files are the authoritative
source for candidate facts? 7. Which providers are already paid for or
have usable credits? 8. Is Obscura installed and which release/runtime
is intended? 9. Which MCP clients and servers will be connected? 10.
What are the exact monthly and per-provider budgets? 11. Is Gmail reply
sync wanted, or should MVP remain send-only? 12. What retention period
should apply to captured pages, messages and resumes?

------------------------------------------------------------------------

## 25. Final product principle

OutreachOS should be a trustworthy, multi-agent job-search CRM---not a
bulk email scraper.

The orchestrator coordinates specialised agents. Twenty manages
relationships. Evidence records explain what is known and where it came
from. Candidate facts keep resumes truthful. Provider adapters keep
integrations replaceable. Settings control costs and credentials. Human
approval protects every external message.

**Build quality, traceability and conversion before volume.**
