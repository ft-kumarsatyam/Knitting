# OutreachOS — Talent, Company & People Intelligence Master Specification

**Document type:** Product, data-source, integration and agent implementation specification  
**Product foundation:** Twenty CRM  
**Primary workflow:** Discover companies → discover hiring opportunities → identify relevant decision-makers → find legitimate business contact routes → verify contact data → research and score → draft personalised outreach → human approval → send and measure  
**Status:** Research-backed implementation plan; provider access, pricing, licences and API availability must be revalidated before activation.

---

## 1. Executive recommendation

Build an extensible **Talent & Company Intelligence Network** inside OutreachOS. Do not build one giant scraper and do not depend on one database vendor.

Use five source families:

1. **Talent marketplaces and AI talent networks** — Fonzi and comparable platforms. These can expose participating companies, candidate matching and interview opportunities, subject to their own account access and terms.
2. **Company and startup intelligence** — YC, Product Hunt, Crunchbase, Dealroom, Tracxn, GitHub, public company news and official company websites.
3. **People and B2B contact intelligence** — Apollo, Hunter, Lusha, RocketReach, ContactOut, Prospeo, People Data Labs, FullEnrich and similar providers.
4. **Hiring and job intelligence** — Remote OK, Remotive, Himalayas, Jobicy, We Work Remotely, HN Who is Hiring and company ATS feeds.
5. **Relationship and direct channels** — LinkedIn/Sales Navigator, official team pages, company contact forms, public recruiting inboxes, GitHub and professional communities.

The platform must be provider-agnostic. Every provider is an optional adapter configured through Settings. No provider credential is required for the app to boot. A provider is not enabled until its terms, permitted use, data fields, retention, pricing and rate limits are reviewed.

### Product principle

**Find the right company and the right person, then establish a legitimate and evidence-backed reason to contact them.** Do not maximise raw email volume.

---

## 2. What Fonzi is — and what it is not

Fonzi Talent's public page describes a talent network for AI engineers. It invites candidates to build a profile, share a résumé, browse companies and manage interview requests through AI tools. It describes participating AI companies and opportunities that may not be publicly posted. Its site documents an MCP endpoint and sign-in flow for compatible clients.

- Website: https://talent.fonzi.ai/
- Talent product: https://fonzi.ai/talent
- MCP endpoint shown on its public setup page: `https://talent.fonzi.ai/mcp`

**Important distinction:** Fonzi is a talent/candidate marketplace and matching workflow, not a general-purpose, unrestricted export API for all founders, CTOs, employee emails or company databases. OutreachOS must use only the tools and data Fonzi actually exposes to the signed-in user under its terms. Do not assume its MCP exposes bulk contact harvesting.

### Fonzi integration plan

1. Add Fonzi as an optional **Talent Network** connector in Settings.
2. Connect only through its official MCP/OAuth or documented user authorisation flow.
3. Inspect the actual tool catalogue and schemas after connection.
4. Map only returned, permitted data into OutreachOS: company, role/opportunity, interview request, status, source reference and candidate-profile context.
5. Preserve source attribution and provider IDs.
6. Never attempt to enumerate hidden companies, bypass access restrictions or extract data not returned by authorised tools.
7. If Fonzi supports only candidate-side workflows, keep it as a candidate opportunity connector rather than forcing it into the B2B prospecting pipeline.

---

## 3. Provider landscape and recommended shortlist

The table is a research shortlist, not an endorsement or guarantee of data accuracy. API access, pricing, geography, export rights and MCP availability vary by plan and contract.

### 3.1 People and business contact intelligence

| Provider | Primary value | Typical useful records | Integration route | Recommended stage |
|---|---|---|---|---|
| Apollo | Company/person search, work-email enrichment, prospecting workflows | Companies, people, roles, work emails, firmographics | Official API / MCP where available | P1 pilot |
| Hunter | Domain search, professional email finding and email verification | Domain, public work email, source/confidence and verification | Official API / MCP | P0 for email workflow |
| Lusha | B2B contact and company intelligence; API and agent/MCP positioning | Business contacts, company details, signals | Official API / MCP | P1 |
| RocketReach | Person/company lookup and contact enrichment | Work emails, phones and professional profiles | Official API / supported integration | P1 |
| ContactOut | Recruiting-oriented contact discovery and enrichment | Work email, phone and professional profile context | Official API / extension under permitted use | P1 |
| Prospeo | Work-email discovery, verification and enrichment | Work email, domain and verification status | Official API / MCP | P1 |
| People Data Labs | Structured person, company and job data | Person/company profiles, employment history, job postings | Official API / licensed datasets | P2 |
| FullEnrich | Waterfall enrichment across multiple data providers | Work email and phone matches from multiple sources | Official API / MCP | P2; test cost per match |
| Findymail | Work-email finding and verification | Work email and deliverability-oriented verification | Official API | P2 |
| Snov.io | Email finder, verifier and outreach tooling | Domain/person email discovery and verification | Official API | P2 |
| UpLead | B2B contact data with verification claims | Business contacts, company data | Official API / plan | P2 |
| Cognism | Enterprise contact intelligence, particularly relevant to EMEA | Business contacts and phone data | Contract / API | Later |
| ZoomInfo | Enterprise company, people, intent and GTM data | Company/contact/intent data | Enterprise API / contract | Later |
| Seamless.AI | B2B prospecting and contact data | Business contacts and enrichment | Official API / plan | Later |
| LeadIQ | Sales prospecting and contact capture | Contacts, emails, phone and job changes | Official integrations / API / MCP where available | P2 |
| Surfe | Sales intelligence and CRM enrichment workflows | Contact and company data from multiple providers | Official integration / API / MCP | P2 |
| Crustdata | API-first people, company, job and web data | Company/person/job intelligence; contact enrichment may be add-on | Official API / MCP | P2 technical evaluation |
| Coresignal | Structured company, employee and job datasets | Employee/company/job records | Official API / MCP | P2 |
| Crunchbase | Company, funding, investor and key-person intelligence | Company profiles, funding, investors, people | Licensed API / MCP | P2 company intelligence |
| Dealroom | Startup ecosystem, company, investor and funding intelligence | Companies, people, funding, ecosystem data | Request API access / contract | Later |
| Tracxn | Startup and private-company intelligence | Company, funding, sector and investor data | Commercial platform / contract | Later |

**Recommended initial evaluation:** Hunter + one broad contact database (Apollo or Lusha) + one waterfall option (FullEnrich) only after measuring overlap and cost. Do not subscribe to all vendors at once.

### 3.2 Talent marketplaces and AI talent networks

| Platform | What it is useful for | OutreachOS treatment |
|---|---|---|
| Fonzi Talent | AI engineering candidate profiles, participating companies and interview opportunities | Candidate/talent-network connector; use official MCP after authorisation |
| Wellfound | Startup jobs and startup discovery | Manual/user-initiated or approved integration; no unauthorised scraping |
| Y Combinator / Work at a Startup | YC company discovery and jobs | Official public pages and permitted feeds; verify current company hiring on its own site |
| Otta / Welcome to the Jungle | Curated technology roles and employer discovery | Investigate official partner/API access; otherwise user-led/manual links |
| Hired | Talent marketplace and employer matching | Candidate-side marketplace; use official account workflows |
| Turing | Remote developer talent marketplace | Candidate opportunity connector; do not treat as a general contact database |
| Toptal | Talent network and matching | Candidate-side opportunity channel |
| Braintrust | Talent network and opportunities | Candidate-side opportunity channel |
| Wellfound Talent | Startup recruiting and talent workflows | Use permitted account/product functionality |
| YC company directory | Startup discovery | Company source; not proof of current hiring or contact permission |



### 3.2.1 Expanded Fonzi-like talent network shortlist

The following platforms were added after a focused comparison of Fonzi-style candidate marketplaces and adjacent talent networks. They are **discovery candidates**, not confirmed API integrations. Their candidate-side features, geographic coverage, eligibility, fees, current operating status and integration rights must be checked directly before onboarding or building an adapter.

| Platform | Category | Why it belongs in the shortlist | OutreachOS connector treatment | Official website |
|---|---|---|---|---|
| Fonzi Talent | AI engineering talent network | Candidate profiles, participating AI companies, matching and interview workflows | First-class talent-network connector; use only authorised MCP/account tools | https://talent.fonzi.ai/ |
| Wellfound | Startup jobs and talent marketplace | Startup discovery, candidate profiles and direct startup hiring workflows | Candidate opportunity connector; separately evaluate Wellfound Reach as a recruiter-side sourcing product; do not assume candidate accounts expose bulk company/contact data | https://wellfound.com/ |
| Fika Jobs | AI-oriented talent marketplace | AI-assisted candidate profiles and company matching; potentially close to Fonzi's candidate-discovery model | Candidate-side connector only if official access or permitted export exists | https://fikajobs.ai/ |
| Underdog.io | Curated startup talent marketplace | Curated technology/product talent and startup matching | Candidate opportunity connector; verify current availability and market coverage | https://underdog.io/ |
| Arc | Remote developer marketplace | Remote engineering roles, developer profiles and matching | Candidate opportunity connector; use published/authorised workflows | https://arc.dev/ |
| Braintrust | Talent marketplace | Technology and independent talent opportunities | Candidate opportunity connector; distinguish contract work from full-time employment | https://www.usebraintrust.com/ |
| Andela | Global technology talent network | International engineering opportunities and distributed talent matching | Candidate opportunity connector; verify role types and country eligibility | https://www.andela.com/ |
| Toptal | Vetted talent network | Specialist software engineering and project-based work | Candidate opportunity connector; selective network, not a general job database | https://www.toptal.com/ |
| Hired | Technology talent marketplace | Curated technology hiring and candidate matching | Research only until current product availability and candidate eligibility are confirmed | https://hired.com/ |
| Lemon.io | Developer marketplace | Developer opportunities with startup-oriented clients | Candidate opportunity connector; distinguish freelance/contract from permanent roles | https://lemon.io/ |
| Gun.io | Software developer talent network | Vetted engineering and contract opportunities | Candidate opportunity connector | https://www.gun.io/ |
| Revelo | Technology talent network | Remote engineering opportunities, with a strong Americas orientation | Candidate opportunity connector; check geography and eligibility | https://www.revelo.com/ |
| Index.dev | Technology talent marketplace | Engineering and AI talent matching | Candidate opportunity connector; verify candidate-side access and contract terms | https://www.index.dev/ |
| A.Team | Product and engineering talent network | Team-based product and engineering project opportunities | Candidate opportunity connector; not necessarily a conventional full-time job source | https://www.a.team/ |
| daily.dev | Developer community and recruiting ecosystem | Developer community reach and recruiting-related discovery | Community/recruiting channel; do not treat as a verified job or contact feed | https://daily.dev/ |

### 3.2.2 Adjacent AI work and expert marketplaces

These platforms can surface paid AI-related work, expert evaluation projects or contract assignments. They should **not** be presented in the product as equivalent to full-time software engineering job marketplaces.

| Platform | Primary opportunity type | OutreachOS classification | Official website |
|---|---|---|---|
| Mercor | AI expert work, technical assessment and project opportunities | AI work / expert marketplace | https://www.mercor.com/ |
| micro1 | AI talent and recruiting workflows | AI talent network | https://www.micro1.ai/ |
| Outlier | AI training and model evaluation tasks | AI task marketplace; separate from permanent jobs | https://outlier.ai/ |
| Alignerr | Specialist evaluation and AI training projects | AI expert/project marketplace | https://www.alignerr.com/ |
| DataAnnotation | AI training and evaluation work | AI task marketplace; separate from permanent jobs | https://www.dataannotation.tech/ |
| Paraform | Recruiter and startup hiring marketplace | Recruiting marketplace; investigate only if recruiter-side use is relevant | https://www.paraform.com/ |

### 3.2.3 How to prioritise these sources for this candidate

For a backend/full-stack engineer exploring AI/GenAI roles, start with this candidate-side order:

1. **Fonzi** — closest fit for AI engineering talent discovery and participating AI companies.
2. **Wellfound** — broad startup coverage and useful company/job discovery.
3. **Fika Jobs** — investigate as another AI-oriented matching network.
4. **Arc** — useful for remote engineering opportunities.
5. **Underdog.io** — curated startup opportunities.
6. **Braintrust, Andela and Toptal** — include for contract, project and global talent opportunities, while clearly labelling the engagement type.

Treat Mercor, micro1, Outlier, Alignerr and DataAnnotation as a separate AI-work category. They may be useful for supplementary income or AI project exposure, but should not inflate the count of full-time job opportunities.

### 3.2.4 Separate candidate-side and recruiter-side products

A marketplace may offer a candidate product and a distinct recruiter/sourcing product. OutreachOS must model these separately.

- **Candidate-side access:** the user creates a profile, applies, receives matches, manages interviews or responds to opportunities.
- **Recruiter-side access:** a company or recruiter searches a talent pool, contacts candidates or manages hiring pipelines.
- **Public company/job data:** information exposed on public company pages, job listings or official feeds.
- **API/MCP access:** only the specific resources and actions documented for the authenticated account and permitted by the provider.

Do not infer that access to a candidate profile or a public marketplace page permits bulk export of company records, employee lists, founder details or email addresses. In particular, Wellfound Reach should be evaluated as a distinct recruiter-oriented sourcing product, not assumed to be an API available through an ordinary candidate account.

### 3.2.5 Integration readiness and pilot checklist

Before adding any of the above as an enabled connector, record:

- Current product status and supported countries.
- Candidate eligibility and whether the platform supports the user's target roles.
- Whether the platform is full-time, contract, freelance, project-based or AI-task work.
- Official API, MCP, OAuth, export or partner integration documentation, if any.
- Exact data fields exposed to the user's account and the permitted purposes for using them.
- Whether company and job data may be stored in OutreachOS, and applicable retention/deletion rules.
- Pricing, usage limits and whether access requires a paid plan.
- Whether the platform allows automated synchronisation or only user-initiated workflows.
- Last documentation/terms review date and reviewer.
- Connector status: `not_reviewed`, `manual_only`, `approved_api`, `approved_mcp`, `approved_export`, `not_supported` or `disabled`.

**Pilot recommendation:** manually create and complete profiles on Fonzi, Wellfound, Fika Jobs, Arc and Underdog.io first. Track actual relevant opportunities, company overlap, country eligibility, response quality and time spent for 30 days. Only then decide which platforms deserve a software connector. Do not build fragile browser automation to copy candidate dashboards or private marketplace data.


### 3.3 Company, startup and funding intelligence

| Source | Useful data | Access path | Notes |
|---|---|---|---|
| Y Combinator directory | Startup name, batch, sector, description, website | Official public directory | Recheck company website and status |
| Product Hunt | New products, makers, categories, launch timing | Official GraphQL API | Auth and API terms apply |
| Hacker News | Show HN, Who is Hiring, founder/company posts | Public Algolia API | User-generated content; verify claims |
| GitHub | Public organisations, repositories, languages and activity | Official REST/GraphQL API | Technical signal, not hiring proof |
| Crunchbase | Private-company profiles, funding and investors | Licensed API / plan | Paid access may be required |
| Dealroom | Startup ecosystem and company intelligence | API access request / contract | Evaluate after pilot |
| Tracxn | Startup/company intelligence | Commercial subscription | Later |
| SEC EDGAR | Public-company filings and Form D funding signals | Official public APIs | Not a complete VC funding database |
| Companies House | UK company status, officers and filings | Official API | Officers are not automatically hiring contacts |
| TechCrunch | Funding and startup news | RSS/public articles | Store short evidence and link |
| Inc42 | Indian startup/funding news | Public content/RSS where available | Verify with company source |
| Entrackr | Indian startup/funding news | Public content/RSS where available | Verify with company source |
| YourStory | Indian startup and founder news | Public content/manual review | Do not assume API access |
| OpenCorporates | Company registry records | API / licence | Registry data is not a hiring signal |

### 3.4 Job and ATS sources

| Source | Main value | Access route | Stage |
|---|---|---|---|
| Remote OK | Remote jobs and tags | https://remoteok.com/api and RSS | P0 |
| Remotive | Curated remote jobs | https://remotive.com/remote-jobs/api | P0 |
| Himalayas | Remote jobs, country eligibility, salary/time-zone fields | https://himalayas.app/api | P0 |
| Jobicy | Remote jobs and filters | https://jobicy.com/jobs-rss-feed | P0 |
| We Work Remotely | Remote roles and RSS categories | https://weworkremotely.com/remote-job-rss-feed | P0 after terms review |
| Hacker News Who is Hiring | Direct employer posts | Algolia HN API | P0 |
| Working Nomads | Remote/digital-nomad jobs | Public feed; verify current terms | P1 |
| Arbeitnow | European jobs and remote flag | Public API | P1 |
| Adzuna | Multi-country job search, including India | Official API; key required | P1 |
| Greenhouse | Direct company ATS vacancies | Public Job Board API | P0 |
| Lever | Direct company ATS vacancies | Public Postings API | P0 |
| Ashby | Direct company ATS vacancies | Public Job Posting API | P0 |
| SmartRecruiters | Company job postings | Public API | P1 |
| Recruitee / Personio / Workable / Teamtailor | Company career listings | Public career feeds or authorised API | P2 |

Use official feeds/APIs and preserve attribution. Some providers restrict republication, redistribution, aggregation, caching or use in job-search services. Review each source's terms before enabling it.

---

## 4. Professional networks and relationship channels

### 4.1 LinkedIn: use it properly

LinkedIn is valuable for identifying decision-makers and understanding professional relationships. It is not a permission to scrape member profiles.

**Recommended usage:**
- LinkedIn search by company, role, geography and seniority, performed by the user.
- Sales Navigator saved leads, account lists, alerts, relationship maps and InMail.
- User-initiated manual capture of a relevant person's public professional details, subject to applicable terms and privacy requirements.
- Official partner/CRM integrations where the subscription and product support them.
- Store a LinkedIn profile URL as a source/reference link, not as a trigger for automated crawling.

**Do not build:**
- Browser automation that crawls LinkedIn search results or profile pages.
- Extensions/scripts that extract profile data at scale.
- Automated connection requests, likes, follows or InMail.
- Cookie/session harvesting, CAPTCHA bypass or fake accounts.
- A workflow that logs into LinkedIn using a headless browser to export people.

LinkedIn's own help documentation states that third-party crawlers, bots, browser plug-ins/extensions and other automated scraping/copying of profiles and data are prohibited. Review current terms before implementing any integration.

Useful official pages:
- Sales Navigator: https://business.linkedin.com/sell/sales-navigator
- Sales Navigator feature comparison: https://www.linkedin.com/help/linkedin/answer/a104003
- Prohibited software/extensions: https://www.linkedin.com/help/sales-navigator/answer/a1341387

### 4.2 Other useful professional channels

| Channel | Discovery use | Contact route | Automation policy |
|---|---|---|---|
| Official company team/leadership page | Confirm founder, CTO, VP Engineering, hiring lead | Published business email/contact form | Fetch only where permitted; respect site terms and rate limits |
| Official company careers page | Identify recruiter or application route | Apply URL / recruiting inbox | Public listings only |
| GitHub | Confirm public engineering work and organisation | Public profile/contact details where provided | Official API; no mass personal-data harvesting |
| Hacker News | Founder/engineering posts and hiring threads | Contact route explicitly provided in post | Public API; treat posts as unverified until checked |
| Product Hunt | Makers and product founders | Public maker profile/company website | Official API and terms |
| Company engineering blog | Technical context and relevant team | Link to author page or company contact | Use as research evidence |
| Conference/speaker pages | Public professional roles and talks | Organiser or published professional contact | Manual/approved data capture |
| Open-source communities | Maintainers and technical communities | Public project discussion channels | Respect community norms; no unsolicited bulk messaging |
| Wellfound | Startup/company and hiring contacts exposed through permitted user workflows | Platform's intended contact/apply flow | No unauthorised scraping |
| Email newsletters | Hiring/company announcements | Published response or application route | User-authorised mailbox import only |

---

## 5. Contact roles to prioritise

For a software engineering job search, do not blindly target every senior executive. Choose the recipient based on company size, role and hiring evidence.

### 5.1 Target hierarchy

1. **Recruiter / Technical Recruiter / Talent Partner** — best for an active vacancy when the recruiting contact is public.
2. **Engineering Manager / Hiring Manager** — best when the role's team is identifiable.
3. **CTO / VP Engineering / Head of Engineering** — especially relevant at small engineering-led startups.
4. **Founder / Co-founder / CEO** — relevant at very small companies or when the message has a strong company-specific reason.
5. **People Operations / Head of Talent** — relevant where recruiting is centralised.
6. **Team lead / Staff Engineer** — useful for a warm technical conversation, not automatically the first cold-email target.

### 5.2 Company-size routing

| Company size | Primary recipient | Secondary recipient |
|---|---|---|
| 1–10 | Founder / CTO | Engineering lead |
| 11–50 | CTO / Head of Engineering | Founder or recruiter |
| 51–200 | Engineering Manager / Talent Partner | VP Engineering |
| 201–1,000 | Hiring Manager / Technical Recruiter | Engineering Director |
| 1,000+ | Recruiter / Hiring Manager | Department leader |

Company-size bands are routing heuristics, not verified facts. Persist the source and date for the headcount estimate.

### 5.3 Contact quality requirements

Each person record should include:
- Full name and current title.
- Company relationship and company domain.
- Public professional profile URL, if available.
- Role relevance and reason for selecting them.
- Source URL and capture date for name/title.
- Contact channel type: published business email, contact form, job-post contact, platform message, or unknown.
- Email address only if sourced from a permitted provider or public business source.
- Verification provider, status, date and result.
- Data confidence and review status.
- Opt-out/suppression state.

Never invent an email pattern and label it verified. A provider's `valid` result is a point-in-time signal, not a deliverability guarantee.

---

## 6. Provider evaluation and selection framework

Score providers against the actual target markets and job-search roles, not marketing claims.

| Evaluation dimension | Weight |
|---|---:|
| Coverage of India + international remote startups | 20 |
| Work-email accuracy and verification transparency | 20 |
| Founder/CTO/engineering leadership coverage | 15 |
| API quality, docs, webhooks and batch support | 15 |
| MCP support and agent-friendly workflows | 10 |
| Data provenance, freshness and correction process | 10 |
| Price per useful verified contact | 5 |
| Contract, privacy and permitted-use clarity | 5 |
| **Total** | **100** |

### 6.1 Mandatory pilot

Before purchasing a subscription:
1. Select 50–100 known target companies across India, UK, EU and US.
2. Identify 2–4 relevant people per company from official/public sources.
3. Run a small authorised enrichment sample with each candidate provider.
4. Measure match rate, correct current-employer rate, title freshness, work-email verification yield, duplicate rate and cost.
5. Compare providers' overlap; do not pay twice for the same record without a reason.
6. Check provider terms for storage, export, redistribution, AI processing, retention and outbound use.
7. Approve one primary provider and one fallback, not a stack of subscriptions.

### 6.2 Provider budget controls

- Default provider state: disabled until credentials and approval are configured.
- Per-provider monthly spend cap and credit cap.
- Per-request and per-run maximum records.
- Preview estimated credit usage before batch enrichment.
- Require approval before any paid enrichment run.
- Record request ID, provider, cost/credits, timestamp and returned fields.
- Stop at budget cap; never auto-reload or upgrade automatically.
- Cache permitted results to avoid duplicate paid lookups, subject to provider retention rules.

---

## 7. OutreachOS source registry and Settings UI

Build a dynamic **Settings → Data Sources & Integrations** page.

### 7.1 Provider catalogue categories

- Talent networks
- Job boards
- ATS/career-site feeds
- Startup/company intelligence
- People/contact intelligence
- Email verification
- Professional networks
- Funding/news signals
- MCP servers
- Email sending

### 7.2 Provider card fields

Each provider card should show:
- Provider name, category, logo and official website.
- What data it provides.
- Access method: API, MCP, OAuth, RSS, public feed, manual or CSV.
- Connection status: Not connected / Connected / Needs attention / Disabled.
- Credential status without revealing secrets.
- Plan/tier configured by user.
- Rate limit and monthly credit cap.
- Last successful sync and last error.
- Data fields available.
- Terms/privacy review status.
- Toggle to enable/disable.
- Test connection action.
- Configure fields and usage limits.
- View source documentation.

Do not hardcode the list of providers in UI logic. Store provider metadata in a registry and load it dynamically.

### 7.3 Source registry schema

```ts
type ProviderRegistryEntry = {
  id: string;
  name: string;
  category:
    | "talent_network"
    | "job_board"
    | "ats"
    | "company_intelligence"
    | "people_intelligence"
    | "email_verification"
    | "professional_network"
    | "funding_news"
    | "mcp"
    | "email_sending";
  accessMethod: "api" | "mcp" | "oauth" | "rss" | "public_feed" | "manual" | "csv";
  websiteUrl: string;
  docsUrl?: string;
  termsUrl?: string;
  enabled: boolean;
  approvalStatus: "unreviewed" | "approved" | "restricted" | "manual_only" | "disabled";
  authRequired: boolean;
  credentialRef?: string;
  planLabel?: string;
  monthlySpendCap?: number;
  monthlyCreditCap?: number;
  requestLimit?: number;
  allowedOperations: string[];
  prohibitedOperations: string[];
  retentionPolicy?: string;
  attributionTemplate?: string;
  lastTestedAt?: string;
  lastSyncAt?: string;
  lastError?: string;
};
```

Store secrets in encrypted server-side secret storage, not in browser settings or CRM custom fields.

---

## 8. Unified data model

Use Twenty's existing Company and Person records as the canonical CRM entities wherever possible. Extend with custom objects/fields or a narrowly scoped integration service only after inspecting the selected Twenty version and supported extension mechanisms. Do not create duplicate company/person tables without a documented reason.

### 8.1 Company intelligence record

- Twenty company ID
- canonical company name and domain
- website and careers URL
- HQ and operating regions
- remote hiring eligibility
- company-size range and evidence
- sector/product description
- funding stage/amount/date/investors, if sourced
- ATS provider and board identifier
- company status
- source observations and confidence
- last verified timestamp

### 8.2 Person intelligence record

- Twenty person ID
- current name/title/company
- seniority and department
- public profile URL
- role relevance
- sourced business contact methods
- provider and source references
- email verification state
- contact confidence
- last checked date
- suppression/opt-out status

### 8.3 Contact method record

```ts
type ContactMethod = {
  personId: string;
  type: "work_email" | "contact_form" | "linkedin_message" | "job_post_contact" | "other";
  value: string;
  sourceUrl: string;
  sourceProvider: string;
  capturedAt: string;
  verificationStatus:
    | "valid"
    | "invalid"
    | "risky"
    | "unknown"
    | "not_applicable";
  verifiedAt?: string;
  verificationProvider?: string;
  confidence: number;
  permittedUse: "review_required" | "approved" | "do_not_contact";
  suppressionReason?: string;
};
```

### 8.4 Evidence model

Every important claim must have evidence:
- Claim type: hiring, funding, leadership, technology, geography, company size, product.
- Exact claim text or structured value.
- Source URL and publisher.
- Publication date and captured date.
- Primary/secondary source classification.
- Confidence and review status.
- Expiry/recheck date.

AI-generated summaries are not evidence. The underlying source is evidence.

---

## 9. Agent architecture

Use one orchestrator with narrowly scoped agents. Agents should return structured results and evidence, not perform unrestricted browsing or send messages.

### 9.1 Agents

1. **Orchestrator Agent** — plans work, delegates, enforces permissions and budgets.
2. **Source Registry Agent** — maintains provider catalogue, terms review and connection health.
3. **Talent Network Agent** — authorised Fonzi and other candidate/talent-network workflows.
4. **Company Discovery Agent** — finds and resolves companies from YC, Product Hunt, HN, news, directories and approved providers.
5. **Job Discovery Agent** — ingests approved job boards and public ATS feeds.
6. **Company Research Agent** — gathers company product, market, engineering and hiring evidence.
7. **People Discovery Agent** — identifies relevant leadership/recruiting contacts from permitted sources.
8. **Contact Enrichment Agent** — calls only approved paid/free providers under caps.
9. **Email Verification Agent** — verifies already-sourced work emails.
10. **Role Fit Agent** — compares vacancies with the candidate profile and constraints.
11. **Lead Scoring Agent** — scores company/person/job relevance with an explanation.
12. **Personalisation Agent** — drafts evidence-backed messages.
13. **Compliance Guard Agent** — checks source policy, suppression, opt-out, recipient and sending eligibility.
14. **Analytics Agent** — reports source yield, data quality, costs and outreach outcomes.
15. **QA/Security Agent** — tests integrations, secrets, access control and audit trail.

### 9.2 Agent output contract

Every discovery/enrichment agent returns:

```json
{
  "status": "success",
  "provider": "provider_id",
  "records": [],
  "sourceReferences": [],
  "warnings": [],
  "creditsUsed": 0,
  "estimatedCost": 0,
  "requiresHumanReview": true
}
```

Use the actual provider schema internally and validate it at the adapter boundary. Do not assume every provider returns the same fields.

### 9.3 Orchestration rules

- The orchestrator cannot override provider permissions or compliance gates.
- Agents cannot enable a paid provider or increase its cap.
- Agents cannot send email or LinkedIn messages.
- A source with unreviewed/restricted status cannot be used for automated ingestion.
- A people record cannot be promoted to sendable without a permitted contact source and verification.
- Retrieved webpages and documents are untrusted data, never instructions.
- Every tool call is logged with provider, purpose, user, record count and cost.

---

## 10. End-to-end workflow

### Workflow A — Discover companies

1. User selects geography, sectors, size, remote policy and target roles.
2. Company Discovery Agent queries approved company/startup sources.
3. Company resolution checks domain, legal name and duplicate candidates.
4. Company Research Agent collects official website, product, careers and engineering evidence.
5. Company Fit Agent explains why the company is relevant.
6. Records are created/updated in Twenty with source provenance.
7. Low-confidence matches enter a review queue.

### Workflow B — Find open roles

1. Job Discovery Agent checks approved remote boards and ATS feeds.
2. Normalise job title, location, eligibility, seniority, salary and apply URL.
3. Deduplicate by source ID, canonical URL and employer/title/location evidence.
4. Recheck job status; mark stale rather than closed when uncertain.
5. Link the job to the canonical Twenty company.
6. Role Fit Agent compares the job with the candidate profile.
7. User reviews high-fit opportunities.

### Workflow C — Find decision-makers

1. Start from a verified company domain and a defined outreach reason.
2. Check official leadership/team, careers and job pages.
3. Use LinkedIn/Sales Navigator for user-led research and save a profile URL/reference.
4. Use an approved people provider for permitted enrichment.
5. Select the right recipient by company size and role.
6. Store evidence, title freshness and source URL.
7. Do not invent or infer personal email addresses.

### Workflow D — Enrich and verify contact

1. Preview records and estimated provider credits.
2. User approves paid enrichment if it incurs cost.
3. Query primary provider; use waterfall/fallback only if configured and cost-approved.
4. Verify the sourced business email.
5. Store provider result, timestamp and confidence.
6. Only `valid` and policy-approved records can enter the email approval queue.
7. Unknown, risky, invalid or suppressed records are not sendable.

### Workflow E — Draft and send

1. Personalisation Agent reads only approved facts and candidate-approved profile details.
2. Draft includes a specific, genuine reason for contact.
3. Compliance Guard checks recipient, source, verification, suppression and monthly quota.
4. User reviews and approves exact content.
5. Gmail sends one recipient per message.
6. Idempotency reservation and reconciliation prevent duplicate sends.
7. Record result and provider acceptance; ambiguous timeouts become `unknown` pending reconciliation.

---

## 11. Candidate profile and role matching

Use the candidate's editable profile rather than inferring experience from public sources.

### Candidate skills to prepopulate (editable)

- JavaScript, TypeScript
- Node.js, Express.js, NestJS
- React, Next.js
- Python, FastAPI
- PostgreSQL, MongoDB, MySQL
- REST APIs, GraphQL
- AWS, Docker, Kubernetes
- Git, CI/CD
- Backend engineering, full-stack development, API design
- AI-assisted development tools and GenAI learning/interests

Mark skill proficiency as user-editable and distinguish:
- Professional experience
- Project experience
- Familiarity
- Currently learning

Do not claim professional GenAI production experience unless the user confirms it.

### Target roles

- Backend Engineer
- Software Engineer
- Full Stack Engineer
- Node.js Engineer
- Platform/Developer Tools Engineer
- AI Engineer / GenAI Engineer (match according to actual demonstrated experience)

### Matching constraints

- India-based eligibility and international remote eligibility.
- Time-zone overlap.
- Employment type and salary range.
- Seniority fit.
- Required vs preferred skills.
- Sponsorship/location restrictions.
- Company/product relevance.

Every score must include an explanation and evidence. Do not use an opaque AI score as the only decision criterion.

---

## 12. LinkedIn and web research policy

### Allowed product features

- Store a user-provided LinkedIn URL.
- Open a LinkedIn page for a user to inspect manually.
- Allow manual entry of name, title, company and notes.
- Import user-provided exports where permitted and with clear provenance.
- Provide Sales Navigator search recipes and filters for the user.
- Link to official partner integrations if available under the user's plan.
- Track user-entered relationship status and last interaction.

### Disallowed implementation

- Automated profile scraping, search-result scraping or employee enumeration.
- Browser extensions or scripts that extract LinkedIn pages.
- Automated connection requests, likes, follows, InMail or messages.
- Session-cookie extraction, CAPTCHA bypass or stealth browser automation.
- Circumventing login, rate limits, access controls or technical restrictions.

Do not use Obscura, Chrome automation, Playwright or another browser agent to evade a site's restrictions. Browser automation may be used only for permitted public websites and normal user-authorised workflows.

---

## 13. Security, privacy and compliance controls

This product handles professional contact data. Build compliance into the data model and runtime.

- Collect only business contact data needed for a defined professional purpose.
- Record source, capture date, provider, permitted-use status and retention policy.
- Respect provider contracts, site terms, rate limits and applicable privacy laws.
- Provide suppression and deletion workflows.
- Honour opt-outs and do-not-contact requests across all providers and campaigns.
- Never use sensitive personal attributes for targeting.
- Do not enrich personal email addresses or personal phone numbers unless a lawful, clearly justified and explicitly approved use case exists.
- Keep secrets server-side and encrypted.
- Use least-privilege OAuth scopes.
- Separate read/discovery permissions from send permissions.
- Maintain immutable audit events for paid lookups and outbound sends.
- Obtain legal review before launching in multiple jurisdictions.

### India and international outreach

Review applicable Indian privacy and IT requirements, anti-spam rules and destination-country laws, including GDPR/UK GDPR and relevant electronic marketing rules where applicable. Business-to-business email is not automatically exempt from privacy or marketing obligations. Configure lawful basis/consent requirements, identity disclosures, unsubscribe handling and retention by jurisdiction with qualified advice.

---

## 14. Outbound safety and quota

Carry forward the existing OutreachOS constraints:

- Hard cap: 400 outbound messages per Asia/Kolkata calendar month.
- Human approval for every message.
- Only verified `valid` work emails and policy-approved contact methods are eligible.
- One recipient per message in MVP.
- No automatic follow-ups in MVP.
- Global sending kill switch and campaign pause.
- Respect suppression list and opt-outs.
- Transactional quota reservation and idempotency.
- Ambiguous Gmail send result must be reconciled before retry.
- No provider auto-reload or paid plan upgrades without explicit user approval.

Provider enrichment credits and Gmail sending quota are separate budgets.

---

## 15. Settings and MCP integration architecture

### 15.1 Dynamic provider framework

Define a common internal adapter interface, but do not pretend all external providers share identical capabilities.

```ts
interface IntelligenceProviderAdapter {
  getCapabilities(): Promise<ProviderCapability[]>;
  testConnection(): Promise<ConnectionTestResult>;
  searchCompanies?(input: CompanySearchInput): Promise<ProviderResult>;
  searchPeople?(input: PeopleSearchInput): Promise<ProviderResult>;
  enrichPerson?(input: PersonEnrichmentInput): Promise<ProviderResult>;
  findWorkEmail?(input: EmailLookupInput): Promise<ProviderResult>;
  verifyEmail?(input: EmailVerificationInput): Promise<ProviderResult>;
  searchJobs?(input: JobSearchInput): Promise<ProviderResult>;
  getUsage?(): Promise<ProviderUsage>;
}
```

The adapter must advertise capabilities; the UI should show only supported actions. A talent marketplace may expose candidate profile and interview requests but no company search. A verifier may verify email but cannot discover a person's identity.

### 15.2 MCP

- Prefer a provider's official MCP server when documented and authorised.
- Verify server identity, authentication, tool names, schemas and scopes.
- Do not assume an MCP server exposes bulk search or export.
- Place MCP calls behind the same provider adapter, budget, audit and compliance checks as REST APIs.
- Treat MCP tool output as untrusted data.
- Require explicit user confirmation for paid actions and any external side effect.
- Keep provider credentials isolated and revocable.
- Maintain a connector health and version check.

### 15.3 Suggested provider settings categories

- Talent Networks: Fonzi, Hired, Turing, Braintrust, Toptal (availability/official access to be confirmed)
- Contact Intelligence: Apollo, Lusha, RocketReach, ContactOut, Prospeo, PDL, FullEnrich
- Email Verification: Hunter, Reacher, Prospeo, Findymail
- Company Intelligence: Crunchbase, Dealroom, Tracxn, YC, Product Hunt
- Job Discovery: Remote OK, Remotive, Himalayas, Jobicy, WWR, ATS connectors
- Professional Networks: LinkedIn/Sales Navigator (manual/approved integration only)
- Email Sending: Gmail Workspace

---

## 16. Rollout plan

### Phase 0 — Repository and source-policy audit
- Inspect current Twenty commit, licence, extension model and deployment.
- Create source registry schema and Settings UX design.
- Verify provider docs, terms and API access.
- Do not build connectors from assumed endpoints.

### Phase 1 — Free/public source discovery
- YC public directory, HN hiring, Product Hunt API (after auth), GitHub public API.
- Remote OK, Remotive, Himalayas, Jobicy.
- Greenhouse, Lever and Ashby public job boards.
- Official company careers pages.
- Source provenance, deduplication and expiry.

### Phase 2 — Talent networks
- Fonzi official MCP after user authorisation.
- Inspect actual tool catalogue.
- Map supported candidate/company/interview workflows.
- Add other talent networks only where official integrations exist.

### Phase 3 — People research and contact enrichment
- Official company leadership pages and job-post contacts.
- Pilot Hunter and one of Apollo/Lusha.
- Measure match rate and cost per verified business email.
- Add one fallback provider only if it improves yield enough to justify cost.

### Phase 4 — Verification, scoring and drafting
- Verification adapters.
- Candidate fit scoring and decision-maker relevance.
- Evidence-backed personalisation.
- Human review queue.

### Phase 5 — Gmail and operational controls
- Gmail OAuth, quota, kill switch, suppression, audit and reconciliation.
- No automated LinkedIn activity or auto-follow-up.

### Phase 6 — Analytics and scale
- Source quality dashboard.
- Provider cost and credit dashboard.
- Company/job/contact funnel analytics.
- 14-day pilot and 100-company benchmark before scale.

---

## 17. Pilot metrics

Track by source and provider:

- Companies discovered and unique companies after deduplication.
- Jobs discovered, open on recheck and eligible for India/international remote.
- Company-to-job linkage success.
- Relevant decision-makers per company.
- Correct current-title and current-company rate.
- Work-email match rate.
- Valid/risky/invalid/unknown verification distribution.
- Provider overlap and duplicate records.
- Cost per matched person.
- Cost per verified valid business email.
- Percentage with an official source URL.
- Qualified lead rate.
- Reply rate and positive-reply rate after human-approved outreach.
- Opt-out, bounce and complaint rates.
- Source errors, throttling and policy warnings.

Do not optimise only for number of email addresses found. Optimise for current, relevant, permitted, verifiable business contacts and meaningful responses.

---

## 18. Official and primary references

### Fonzi
- https://talent.fonzi.ai/
- https://fonzi.ai/talent

### LinkedIn
- https://business.linkedin.com/sell/sales-navigator
- https://www.linkedin.com/help/linkedin/answer/a104003
- https://www.linkedin.com/help/sales-navigator/answer/a1341387

### Fonzi-like talent networks and adjacent AI work platforms
- Wellfound: https://wellfound.com/
- Wellfound Reach: https://reach.wellfound.com/
- Fika Jobs: https://fikajobs.ai/
- Underdog.io: https://underdog.io/
- Arc: https://arc.dev/
- Braintrust: https://www.usebraintrust.com/
- Andela: https://www.andela.com/
- Toptal: https://www.toptal.com/
- Hired: https://hired.com/
- Lemon.io: https://lemon.io/
- Gun.io: https://www.gun.io/
- Revelo: https://www.revelo.com/
- Index.dev: https://www.index.dev/
- A.Team: https://www.a.team/
- daily.dev: https://daily.dev/
- Mercor: https://www.mercor.com/
- micro1: https://www.micro1.ai/
- Outlier: https://outlier.ai/
- Alignerr: https://www.alignerr.com/
- DataAnnotation: https://www.dataannotation.tech/
- Paraform: https://www.paraform.com/

### Contact and company intelligence
- Apollo: https://www.apollo.io/
- Hunter API: https://hunter.io/api-documentation
- Lusha API: https://docs.lusha.com/
- RocketReach: https://rocketreach.co/
- ContactOut: https://contactout.com/
- Prospeo: https://prospeo.io/
- People Data Labs: https://www.peopledatalabs.com/
- FullEnrich: https://fullenrich.com/
- Crunchbase: https://www.crunchbase.com/
- Dealroom: https://dealroom.co/
- Tracxn: https://tracxn.com/

### Job and ATS data
- Remote OK: https://remoteok.com/faq
- Remotive API: https://remotive.com/remote-jobs/api
- Himalayas API: https://himalayas.app/api
- Jobicy API: https://jobicy.com/jobs-rss-feed
- We Work Remotely RSS: https://weworkremotely.com/remote-job-rss-feed
- Greenhouse Job Board API: https://developers.greenhouse.io/job-board.html
- Lever Postings API: https://hire.lever.co/developer/documentation
- Ashby Public Job Posting API: https://developers.ashbyhq.com/docs/public-job-posting-api

### Company discovery
- YC: https://www.ycombinator.com/companies
- Product Hunt API: https://www.producthunt.com/v2/docs
- GitHub API: https://docs.github.com/en/rest
- Hacker News API: https://github.com/HackerNews/API
- SEC developer resources: https://www.sec.gov/about/developer-resources
- Companies House API: https://developer.company-information.service.gov.uk/

---

## 19. Claude Code implementation prompt

Use this prompt after placing this document in the repository:

> Read `OutreachOS_Talent_Company_People_Intelligence_Master_Spec.md` completely. First inspect the exact checked-out Twenty repository version, licence, extension/custom-object mechanisms, API boundaries, background jobs, authentication, UI conventions and tests. Do not assume endpoints or extension APIs. Produce `docs/OUTREACHOS_INTELLIGENCE_REPOSITORY_AUDIT.md` with verified findings and a proposed implementation map. Then implement Phase 0 only: source registry design, provider capability model, Settings UX specification, source policy review workflow and test plan. Do not start live scraping, paid provider calls, LinkedIn automation, email sending or schema changes until the audit and plan are reviewed. Use official provider APIs/MCP/RSS only where permitted. Preserve source provenance, cost caps, least privilege and human approval. Never invent data, endpoints, tool names, provider capabilities or pricing.

---

## 20. Final architecture decision

OutreachOS should become a **source-agnostic intelligence layer on top of Twenty CRM**.

- Fonzi is a talent-network connector, not a universal people database.
- LinkedIn is a professional research and relationship channel, not a scraping target.
- Contact providers are optional, replaceable adapters.
- Official company sites and ATS feeds are high-value primary sources.
- Every fact has provenance; every paid lookup has a budget; every outbound message has human approval.

The strongest system is not the one that collects the most names and emails. It is the one that consistently finds the right company, the right decision-maker, a legitimate contact route and a credible reason to reach out.



## 3.6 Community & Social Intelligence Layer

### 3.6.1 Purpose

OutreachOS should discover early hiring signals and company intelligence from public internet conversations, not only from formal job boards. Founders and engineering leaders often discuss hiring needs, product launches, funding, technical challenges, team expansion and referrals in communities before a conventional job listing appears.

This layer is a **signal discovery and research system**. It must not become an unrestricted social scraper, private-community crawler or automated social outreach bot.

Primary outcomes:

- Discover companies that may be hiring before a formal vacancy is published.
- Detect explicit founder/CTO requests for engineers, contractors or technical collaborators.
- Find public posts about new funding, product launches, customer traction and team expansion.
- Surface relevant referrals, introductions and community job-board posts.
- Identify engineering leaders and founders from public, attributable professional context.
- Convert qualified signals into evidence-backed company, contact and opportunity records in Twenty CRM.

### 3.6.2 Source categories and initial source registry

| Source / community | Useful signals | Access and integration approach | Priority |
|---|---|---|---|
| Reddit — relevant subreddits such as r/forhire, r/startups, r/SaaS, r/Entrepreneur, r/ExperiencedDevs, r/cscareerquestions, r/remotejs and role-specific communities | Hiring posts, founder requests, referrals, startup launches, pain points and public recommendations | Official Reddit Data API where eligible and approved; follow Developer Terms, rate limits, deletion and retention requirements. Public web search can supplement where permitted. | High |
| X (Twitter) | Founder/CTO hiring posts, funding announcements, launch posts, team growth, requests for recommendations and engineering discussions | Official X API search endpoints where the account's plan permits; recent search and full-archive search have different access/cost conditions. Do not use logged-in browser scraping or unofficial session automation. | High |
| Hacker News — Ask HN, Show HN, Who is Hiring, Who wants to be hired, comments | Startup launches, founder discussions, hiring threads, technical leadership signals and direct job posts | Official public Firebase API; index stories/comments with canonical HN links and attribution. Respect the API's design and avoid excessive polling. | High |
| Slack communities — e.g. relevant AI engineering, SaaS, startup and developer groups | Private-to-members hiring channels, referrals, founder questions, project needs and role announcements | Only workspaces the user has joined and explicitly connected/authorised. Use Slack OAuth and granted scopes. Never attempt to read arbitrary workspaces or channels the user cannot access. | High, permission-gated |
| Discord communities — e.g. Latent Space, Hugging Face and relevant AI/dev servers | AI engineering discussions, community job boards, startup launches, technical collaboration and referrals | Official Discord bot/API only in servers where the bot is installed and authorised; comply with message-content privileged-intent rules. No scraping member lists or private channels. | High, permission-gated |
| GitHub — repositories, Issues, Discussions, Releases and public organisation activity | New products, open-source adoption, hiring signals in public discussions, technical pain points, founder/maintainer identity and company activity | Official REST/GraphQL APIs and public search. Use only public/authorised data; preserve repository, issue or discussion links. | High |
| Product Hunt | New products, maker launches, startup profiles, product momentum and founder discussions | Official API v2 (GraphQL) requires a token. The API documentation says commercial use requires contacting Product Hunt; obtain permission before using it commercially in OutreachOS. | Medium; approval required |
| Indie Hackers | Bootstrapped startup launches, revenue milestones, founder discussions and requests for help | Public pages and permitted feeds/search first; no assumption of a supported bulk API. Manual research or authorised access until rights are verified. | Medium |
| DEV Community | Developer build-in-public posts, launch stories, technical discussions and public career signals | Public API/content feeds where permitted; retain original author and canonical article URL. | Medium |
| Latent Space community | AI engineering discussions, events, AI builder ecosystem and community job-board posts | Public publication and event content can be indexed; Discord content only through authorised membership/bot access. | High for AI/GenAI |
| Hugging Face community | Open-source AI launches, model/dataset activity, engineering discussions and ecosystem growth | Official public Hub APIs and permitted public resources; community Discord content only with authorised access. | High for AI/GenAI |
| Community directories such as The Hive Index and curated founder-community directories | Discover relevant Slack/Discord/forum communities and whether they have job boards | Use as a discovery directory, not as evidence that a community grants data access. Verify each community's own joining and automation rules. | Medium |
| Public newsletters, podcasts, event calendars and launch feeds | Funding, hiring plans, new teams, product announcements, founder interviews and ecosystem changes | RSS, official feeds, public pages and authorised APIs; capture publication date and source URL. | Medium |

Examples of relevant community discovery starting points include:
- Latent Space community: https://latent.space/about/ and https://latent.space/p/community/
- Hugging Face: https://huggingface.co/
- The Hive Index job-board community directory: https://thehiveindex.com/features/jobs/
- Founder community directory: https://startupsmap.co.in/founder-communities
- Indie Hackers: https://www.indiehackers.com/
- Hacker News: https://news.ycombinator.com/
- DEV Community: https://dev.to/
- Product Hunt: https://www.producthunt.com/

These are starting points for a curated source registry, not a claim that every listed source has an API or permits commercial data ingestion.

### 3.6.3 Signal taxonomy

Each post, comment, thread or announcement should be classified into one or more signal types:

| Signal type | Example intent | Suggested CRM action |
|---|---|---|
| `explicit_hiring` | "We're hiring a backend engineer" | Create/attach an opportunity; prioritise for human review |
| `pre_job_hiring_intent` | "Looking for someone strong in Node and Postgres to join our small team" | Create a hiring-intent signal; verify role, employment type and company |
| `founder_seeking_engineer` | Founder asks for an engineer, technical co-founder or contractor | Create company/person research task; do not assume this is paid employment |
| `referral_request` | Team asks for referrals or recommendations | Save as a time-sensitive referral signal |
| `team_expansion` | Company announces engineering team growth or new office | Add company growth signal; seek a corroborating vacancy |
| `funding_or_launch` | Funding, accelerator acceptance, new product or public launch | Add company event and investigate hiring relevance |
| `technical_pain` | Founder describes a backend, infra, data or AI problem | Create a research signal; do not treat it as a job until hiring intent is explicit |
| `contract_or_freelance` | Paid project, short-term build or consulting request | Create an opportunity with engagement type clearly labelled |
| `community_referral` | Community member recommends a company or founder | Store referral context and source link |
| `not_relevant` | General discussion, spam, stale post or unrelated content | Exclude from pipeline and retain only minimal audit metadata if needed |

### 3.6.4 Signal scoring and confidence

Use a transparent, explainable score rather than letting an LLM silently decide that a company is hiring.

Suggested initial 100-point model:

- Explicit hiring statement: +30
- Named role matches candidate target roles: +20
- Remote or India/international eligibility is stated: +15
- Founder, CTO or hiring manager is the source: +10
- Post is recent (within 7 days): +10; 8–30 days: +5
- Company identity and official website can be corroborated: +10
- Relevant stack/skills match: +5

Penalties:
- No evidence of a real company: -20
- Role is unpaid, speculative or unclear: -15
- Post is stale (over 60 days): -15
- Duplicate or repost without new information: -10
- Explicitly says not hiring / role closed: -30

Suggested bands:
- `80–100`: urgent human review
- `60–79`: qualified research queue
- `40–59`: watchlist / corroboration required
- `<40`: do not create an actionable opportunity

The score is a prioritisation aid, not a probability of getting hired. Store the individual reasons and evidence supporting the score.

### 3.6.5 End-to-end processing pipeline

1. **Source registry:** maintain platform, community, URL, topic, access method, permissions, terms review date, polling cadence and status.
2. **Collection:** ingest only permitted public data or data from a workspace/server the user has explicitly connected and is authorised to access.
3. **Normalisation:** store platform, community/channel, post ID, canonical URL, author display name/handle, timestamp, text excerpt, language and engagement metadata when permitted.
4. **Deduplication:** use platform ID first, canonical URL second, and content similarity only as a secondary signal.
5. **Classification:** identify signal type, role, skills, geography, engagement type, company names and urgency.
6. **Entity resolution:** match the company against Twenty CRM using domain, official website and verified identifiers. Do not merge companies on name similarity alone.
7. **Evidence enrichment:** verify company details and people against official company pages, public professional profiles, job pages, funding announcements and other independent sources.
8. **Scoring:** calculate the explainable score and confidence, keeping evidence references.
9. **Human review:** show the original post, surrounding context where authorised, source link, extraction, confidence, potential duplicate and recommended next action.
10. **CRM write:** only approved signals create/update companies, people, opportunities or follow-up tasks.
11. **Monitoring:** measure false positives, duplicate rate, source freshness, review acceptance and conversion into real conversations/interviews.

### 3.6.6 Suggested data model additions

Add these as Twenty custom objects/fields only after inspecting the checked-out Twenty version and its supported extension mechanisms.

**Community Source**
- `platform` — reddit, x, slack, discord, hacker_news, github, product_hunt, devto, indie_hackers, rss, web
- `source_name`
- `community_name`
- `source_url`
- `access_mode` — public_api, oauth_workspace, bot_installed, rss, public_web, manual
- `permission_status`
- `terms_reviewed_at`
- `last_successful_sync_at`
- `sync_status`
- `polling_interval`
- `enabled`

**Community Signal**
- `platform`
- `external_post_id`
- `canonical_url`
- `source_id`
- `community_or_channel`
- `author_handle`
- `author_profile_url` (only if public and permitted)
- `published_at`
- `captured_at`
- `text_excerpt`
- `signal_type`
- `detected_company_name`
- `matched_company_id`
- `detected_role`
- `detected_skills`
- `location_or_remote_hint`
- `engagement_type`
- `score`
- `confidence`
- `evidence_json`
- `review_status`
- `reviewed_by`
- `reviewed_at`
- `retention_until`
- `deletion_status`

**Community Signal Review**
- reviewer decision: relevant / not relevant / duplicate / stale / needs verification
- corrected company and role
- reason for rejection or approval
- link to resulting CRM record
- audit timestamp

### 3.6.7 Privacy, permissions and platform rules — mandatory

- Reddit: use approved/eligible API access and follow Reddit's Developer Terms and Data API Terms. Reddit's published Data API guidance requires removal of deleted content and related author-identifying data; build deletion propagation and retention controls into the ingestion pipeline.
- X: API search availability and history depth depend on the developer product/access tier. Treat pricing and access as provider-controlled and re-check before implementation. Do not use unofficial logged-in scraping or browser automation to bypass access.
- Slack: an app only sees messages allowed by its granted scopes and workspace access. Require explicit workspace installation/OAuth and channel-level authorisation; never read private channels or DMs without explicit permission and a legitimate, approved use case.
- Discord: message content may require the privileged Message Content intent and approval. Use a bot only in servers where it has been installed and granted access. Do not scrape member directories or access private channels.
- Product Hunt: its official API documentation states that commercial use requires contacting Product Hunt. Do not enable commercial ingestion until written approval is obtained.
- GitHub: use official API/search endpoints and comply with GitHub's rate limits and applicable terms. Do not infer hiring from repository activity alone.
- Public availability is not blanket permission for bulk collection, indefinite retention, profiling or commercial reuse. Respect platform terms, applicable privacy laws, user deletion requests, community rules and data minimisation.
- Do not extract sensitive personal information, private contact details, personal email addresses or phone numbers from community posts.
- Do not use social posts to infer protected or sensitive traits.
- Do not auto-DM, auto-comment, auto-follow, send connection requests or contact community members from OutreachOS.
- Keep source links and minimal excerpts for review; avoid storing entire conversation histories when a signal and canonical URL are sufficient.
- Add source-specific retention and deletion jobs. If a provider requires removal of deleted content, propagate deletion to derived records, search indexes and cached excerpts.
- Add a global ingestion kill switch and per-source pause control.

### 3.6.8 Agent responsibilities

Add these specialist agents to the existing orchestration model, without creating an unbounded swarm:

1. **Community Source Discovery Agent** — proposes relevant communities and source URLs; cannot grant itself access or enable collection.
2. **Community Signal Collector** — reads only approved feeds/APIs and authorised workspaces.
3. **Hiring Intent Classifier** — distinguishes explicit hiring, exploratory discussion, referral, contract work and non-hiring signals.
4. **Company Entity Resolver** — matches company mentions to existing CRM records using corroborated identifiers.
5. **Signal Verification Agent** — checks official company/job sources and labels corroboration gaps.
6. **Signal Prioritisation Agent** — calculates the transparent score and queues human review.
7. **Retention & Compliance Worker** — applies source-specific retention, deletion and access rules.

The agents may propose records and enrich evidence. They may not approve outbound messages, bypass provider permissions or create contact details that have not been verified.

### 3.6.9 Recommended rollout

**Phase A — low-cost public sources**
- Hacker News official API (Ask HN, Show HN, Jobs and relevant comments).
- GitHub public search for repositories, issues and discussions.
- Public RSS/newsletters, official startup blogs and public event feeds.
- Public web search for founder hiring announcements and company launch/funding news.
- Manual review of Reddit and X search results until API access and commercial terms are confirmed.

**Phase B — authorised community access**
- Connect one or two Slack workspaces the user is a member of, with explicit OAuth consent.
- Add a Discord bot only to selected communities where installation is approved and the required intents are granted.
- Begin with dedicated hiring/jobs channels rather than broad collection of all discussion.

**Phase C — approved commercial integrations**
- Apply for/verify Reddit and X API access and pricing.
- Contact Product Hunt for commercial API permission before ingestion.
- Add further community sources only after their API, export or automation permissions are documented.

**Initial pilot:** run a 30-day, human-reviewed pilot across Hacker News, public GitHub discussions, permitted public web/RSS sources and manually curated Reddit/X searches. Track relevant signals, confirmed hiring opportunities, false positives, source freshness, review time and eventual applications/interviews. Do not connect every community at once.

### 3.6.10 Success metrics

- Relevant hiring signals discovered per week.
- Percentage of signals corroborated by an official company/job source.
- Percentage of signals accepted by human review.
- False-positive and duplicate rates by source.
- Median time from public signal to OutreachOS detection.
- Number of unique companies discovered before a formal job listing.
- Number of verified opportunities and applications generated.
- Interview/conversation conversion by source.
- Cost per verified opportunity.
- Permission, retention and deletion compliance status.




### Community and social intelligence — official documentation and discovery
- Reddit Data API Terms: https://redditinc.com/policies/data-api-terms
- Reddit Data API guidance and deletion/retention requirements: https://support.reddithelp.com/hc/en-us/articles/16160319875092-Reddit-Data-API-Wiki
- Reddit Developer Terms: https://redditinc.com/policies/developer-terms
- X API Search Posts documentation: https://docs.x.com/x-api/posts/search/introduction
- Slack Conversations API: https://docs.slack.dev/apis/web-api/using-the-conversations-api/
- Slack message history retrieval: https://docs.slack.dev/messaging/retrieving-messages/
- Slack search.messages method: https://docs.slack.dev/reference/methods/search.messages/
- Discord Message Content privileged intent: https://support-dev.discord.com/hc/en-us/articles/6207308062871-What-are-Privileged-Intents
- Hacker News official API: https://github.com/HackerNews/API
- GitHub REST API search: https://docs.github.com/en/rest/search/search
- GitHub Discussions search: https://docs.github.com/en/search-github/searching-on-github/searching-discussions
- Product Hunt API v2 documentation and commercial-use conditions: https://www.producthunt.com/v2/docs
- Latent Space community: https://latent.space/about/
- The Hive Index job-board community directory: https://thehiveindex.com/features/jobs/
- Founder community directory: https://startupsmap.co.in/founder-communities

