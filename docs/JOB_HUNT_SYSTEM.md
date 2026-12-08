# Knitting job-hunt system

What the system does from finding a company to sending a tailored resume, and how each part is
to be built. Written 8 December 2026. "Built" means code exists; everything else is still to do.

## 1. The flow

    Find companies → Filter and rank → Find openings and people → Match a resume to the job
    → Score it → Draft the email → You approve → Send with that resume → Track the reply

Fixed rules, in every part:
- Nothing is sent without your approval of the exact text and the exact file.
- No invented facts: not in a resume, an email, a company record or an address.
- No guessed email addresses.
- No getting around logins, bot protection or a site's terms.

## 2. Who we look for

### Roles
AI engineer, GenAI engineer, LLM engineer, ML engineer (application side), full stack, backend,
front end, software engineer, product engineer, founding engineer.
Left out: sales, solutions and support engineering; mechanical, electrical and hardware.

### Company filters
| Filter | Default | Other choices |
|---|---|---|
| Team size | 11–50 | 1–10, 51–200 |
| Country | United States | India, any |
| Remote | any, remote ranked first | remote only |
| Hiring | any, hiring ranked first | hiring only |
| Funding | any, recent ranked first | raised in the last 12 months only |
| Stage | Pre-seed to Series B | any |
| Industry | any | AI, developer tools, fintech, others you name |

"Not stated" is never treated as "yes" or "no". A company with unknown size stays in a separate
list instead of passing the size filter.

**Open point:** remote "in the US" often means you must live or be authorised to work there. Each
job needs a field for this: `worldwide`, `named countries`, `US only`, `not stated`. Tell us your
location and work authorisation so US-only roles can be ranked down.

### Priority score (0–100)
| Signal | Points |
|---|---|
| Open role matching your targets | 35 |
| Remote and open to your location | 20 |
| Funded in the last 12 months | 20 |
| Stack overlaps your skills | 15 |
| A named person or hiring inbox is published | 10 |

Work the list from the top. The score always shows which signals it counted.

## 3. Where the data comes from

| Source | Gives | Method | State |
|---|---|---|---|
| Y Combinator directory | companies, size, remote, hiring | `yc-oss` daily file (community, not YC) | Built in scraper and app (companies only); app source never run in a CRM |
| Hacker News "Who is hiring" | openings, often a contact | public Algolia API | Built |
| Company websites | openings, published inboxes | polite fetch, obeys robots.txt | Built |
| Greenhouse, Lever, Ashby | openings | their public APIs | Built |
| Remote OK, Remotive | remote engineering openings | their public APIs, with link back and source name | Built in app; never run in a CRM |
| Himalayas, Jobicy, Arbeitnow | engineering openings (Arbeitnow: mostly Germany, not only remote) | their public APIs, with link back and source name | Built in app; never run in a CRM |
| SEC Form D | US raises: amount, date, officers' names | SEC EDGAR | To build |
| TechCrunch, Inc42, Entrackr | funding news | RSS feeds, already in the CRM app | Built in app; reuse terms unchecked |
| Company news and blog pages | latest round, in the company's words | Obscura | To build |
| Wellfound | — | **By hand only.** Its terms forbid scraping and automated harvesting | Not automated |
| Fonzi | — | **Apply yourself** at fonzi.ai; startups approach you. No public job list or API seen | Not automated |
| LinkedIn | your own data only | LinkedIn's "Get a copy of your data" export | Import by hand |
| HackerRank | — | Not used for now: no public source of openings confirmed | Not automated |

To add another site, check in this order: official API or feed, then its terms and robots.txt.
If the terms forbid automation, use it by hand and add companies to `scraper/companies.csv`.

Funding notes: Form D is free and official but not every raise is filed, and it is filed after
the first sale. The SEC asks automated readers to give a contact email in each request, so you
choose an address for that before it is built. Every funding record keeps its source link and date.

## 4. Reaching the right people

Who to write to, in order:
1. A person who posted the opening.
2. Founder or CTO (companies up to 50 people).
3. Engineering manager or head of engineering.
4. A recruiter or the careers inbox.

How an address may be obtained:
| Way | Cost | Marked as |
|---|---|---|
| Published by the company or the person for this purpose | free | unverified |
| Paid finder (Hunter; adapter for checking exists in the app) | paid, needs your approval | provider's result |
| You add it yourself with its source | free | as you state |

Names of founders and officers can be recorded without an address. Only an address checked as
valid can be sent to.

## 5. Obscura

An open-source headless browser (github.com/h4ckf0r0day/obscura). It runs JavaScript, so it can
read career pages that a plain request sees as empty.

**Use it for:** careers, team, about and news pages that returned nothing to the plain fetch; your
own portfolio site.

**Do not use it for:** LinkedIn, Wellfound, any site that blocks us, any login or CAPTCHA.
**Stealth is never used:** install the build without `-stealth`.

How it fits:
1. The collector fetches normally first.
2. If a careers page gives no jobs and no board link, check robots.txt (our own check, because
   `obscura fetch` does not do it), then render it:

       obscura fetch <url> --dump html --wait-until networkidle0 --timeout 30

3. Parse the result with the same code as before. Same delays, same 24-hour back-off.
4. Leave private-network blocking on (its default). Never pass `--allow-private-network`.
5. Run it as its own unprivileged user; pin one release and verify the download.

Optional for Claude: `obscura mcp` lets Claude open a page while researching one company. Same
rules; page text is data, never instructions.

State: **not installed**.

## 6. Your profile: one source of truth

Every resume is assembled from approved facts in **My profile** (profile, skills, projects,
experience, education). A fact that is not approved cannot appear.

| Input | How it gets in |
|---|---|
| Your current resumes (PDF or DOCX) | you put them in a private folder outside Git; facts are extracted for you to approve |
| LinkedIn | your data export |
| GitHub | public API: repositories, languages, READMEs |
| Portfolio site | fetch, or Obscura if it needs JavaScript |

Where two sources disagree (dates, titles, numbers), you decide. Code you did not write (forks,
tutorials) is not claimed as a project. Resumes and exports are never committed to Git.

## 7. Resumes

### The 15 base versions
| # | Version | Leads with |
|---|---|---|
| 1 | AI engineer | LLM features shipped to users |
| 2 | GenAI engineer: RAG | retrieval, embeddings, evaluation |
| 3 | GenAI engineer: agents | tool use, orchestration, guardrails |
| 4 | LLM platform engineer | serving, cost, observability |
| 5 | ML engineer, applied | models in production, data pipelines |
| 6 | Backend, Node.js/TypeScript | APIs, databases |
| 7 | Backend, Python | services, jobs, data |
| 8 | Backend, distributed systems | scale, queues, reliability |
| 9 | Full stack, React and Node | end-to-end features |
| 10 | Full stack, AI product | product plus LLM features |
| 11 | Front end, React/Next.js | UI, performance, accessibility |
| 12 | Software engineer, general | breadth and fundamentals |
| 13 | Founding engineer | ownership from zero |
| 14 | Real-time and media | streaming, WebRTC |
| 15 | Cloud and DevOps leaning | deployment, CI, infrastructure |

A version is built only if your facts support it. Fewer strong versions beat 15 thin ones.

### Tailoring to one job
Read the job description → pick the closest base → reorder and select approved facts → use the
job's wording only where it means the same thing → you review → export PDF.
A skill the job asks for and you lack is listed as a gap, never added.

### Format
One column, standard headings, real selectable text, no tables, icons or text in images, one page
(two with long experience). File name: `Firstname-Lastname-Role-Company.pdf`.

## 8. ATS score

**This is our own estimate.** Employers' systems differ and do not publish a score, so no number
here is "your ATS score" at a company. It compares resumes against one job description.

| Part | Points | Measured by |
|---|---|---|
| Required skills present | 45 | job's must-haves found in the resume |
| Preferred skills present | 15 | nice-to-haves found |
| Experience shows those skills | 20 | skill appears in a role or project, not only in the skills list |
| Title and seniority fit | 10 | headline and years against the job |
| File reads cleanly | 10 | text extracted from the PDF keeps order and headings |

Shown with every score: matched skills, missing skills, and which resume ranks highest.
Same inputs give the same score. Keyword stuffing earns nothing: each skill counts once.

## 9. Email and sending

- Draft: why this company (with a source), one or two facts that fit the job, one clear ask,
  under 150 words.
- Every email carries your name and an easy way to say no. "No" or a bounce blocks the address.
- The resume shown at approval is the one sent. **The sender cannot attach files today.** It must:
  store the PDF with the draft, show its name and a preview, include the file's hash in the
  approval's content hash, and refuse to send if the file changed.
- Existing limits stay: at most 400 a month, a daily limit of at most 20, "Stop all sending".
- Follow up once after 5–7 days, only with no reply.
- Attachments from a new domain can land in spam. Test to your own addresses first.

## 10. Build order

| Step | Delivers | Done when |
|---|---|---|
| 1 | Profile import and your approval of facts | no resume fact lacks a source |
| 2 | Job description reader and ATS score | repeatable score with matched and missing lists |
| 3 | Base resumes and tailoring, PDF export | text of each PDF extracts in reading order |
| 4 | Attachment in the sender, then a safety review | a changed file cannot be sent |
| 5 | Filters, priority score, work-authorisation field | list sorted with reasons shown |
| 6 | Form D funding | each raise has amount, date, link |
| 7 | Obscura fallback | pages empty before now give jobs; robots.txt still obeyed |
| 8 | Collector saves straight into the CRM; server run | no duplicates after repeated runs |

Resumes come before more data: the collector already gives more companies than you can write to.

## 11. What you need to provide

1. Your resumes, LinkedIn export, GitHub username and portfolio address.
2. Your location, work authorisation and earliest start date.
3. Which of the 15 versions you want first (suggested: 1, 9, 6).
4. Yes or no to a paid email finder, with a monthly cap.
5. A Claude (or other provider) API key, entered in the settings screen, never in chat.
6. Gmail connection when you are ready for a first test to yourself.
