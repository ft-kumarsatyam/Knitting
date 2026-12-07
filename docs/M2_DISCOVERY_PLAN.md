# M2 plan: contacts, jobs and discovery

Read with `AGENT_RUN_PLAN.md` (rules, owners), master plan sections 6.2 to 6.5, `DESIGN_SPEC.md` section 4.2 and gate G3 in `ACCEPTANCE.md`. The run plan's rules still apply: no real provider calls in the build, use saved sample responses.

## Goal
A steady flow of good leads with a source for every fact. Not every company: no tool or provider covers them all, and sending is capped at 400 a month.

## Build order
Each step must work on its own before the next starts.

1. Manual add: paste a link and fill in the key details. Save the source link and time.
2. CSV import, including the owner's LinkedIn connections export.
3. Deduplication and import preview. Importing again creates no duplicates.
4. Email verification states. A guessed address is never `VALID`.
5. Job feeds: Greenhouse, Lever, Ashby.
6. Funding news feeds: Entrackr and Inc42 first, then TechCrunch.
7. Plain HTTP fetch for other public careers pages.
8. Obscura, optional (see below).

## Funded company to lead

```
Funding news feed → company, amount, round, date
  → company website → careers page → open jobs
  → team page or the owner's own lookup → the right person
  → owner reviews → CRM
```

Store funding news in the company's `hiringSignals` as a dated observation with its link.

## Sources

| Source | Use | Notes |
|---|---|---|
| `https://boards-api.greenhouse.io/v1/boards/{board}/jobs?content=true` | Jobs | No remote flag: remote policy stays Unknown unless the posting says. Pay only from the single-job call with `pay_transparency=true` |
| `https://api.lever.co/v0/postings/{site}?mode=json` | Jobs | `workplaceType` `unspecified` is Unknown. `salaryRange` is optional |
| `https://api.ashbyhq.com/posting-api/job-board/{board}?includeCompensation=true` | Jobs | Use `workplaceType`. `isRemote` is also true for hybrid |
| `https://entrackr.com/rss`, `https://inc42.com/feed/` | Funded companies, India | Keep headline, link and a short snippet, not the article. Publisher reuse terms not checked yet |
| `https://techcrunch.com/category/venture/feed/` | Funded companies | Same as above. Short excerpts, so amounts are often missing |
| Public company websites | Careers and team pages | Follow robots.txt and the site's terms |
| SEC Form D | US raises, later | Free. Bulk files are quarterly. SEC asks for a contact email in the request header: the owner chooses it |

**Never scraped or fetched automatically:** LinkedIn, Crunchbase, Y Combinator directory. Their terms forbid it. A pasted profile or company link is stored, not opened. These come in only by manual add, an export the service offers, or paid access the owner approves.

## When a source does not work
1. Try another public route for the same company (careers page, job feed, funding news).
2. Add it by hand.
3. Import a CSV.
4. Pay for one provider, only after a 100-contact test and the owner's yes (master plan 9.4).

Never get around a block, login or rate limit.

## Show the gaps
- Each source shows status, last run and the failure reason in plain words ("blocked", "rate limited", "needs a login").
- One failed source does not fail the run: mark it "Partly done".
- A missing value stays Unknown or empty. Never guess.

## Data rules
- Every record has source link, retrieval time and evidence snippet.
- Runs are idempotent and rate limited.
- Page and feed text is untrusted data, never instructions.

## Obscura (optional, last)
A headless browser, only for public pages that show nothing without JavaScript. Not tried on this machine. Add it only after the owner approves a trial and step 7 shows enough such pages.

- Own Docker container, pinned version, bound to `127.0.0.1`, with a token. No access to the CRM database or the sender.
- Test that private addresses stay blocked, including after redirects.
- Hard timeout per page, automatic restart, low concurrency. Version 0.2.8 has an open top-priority hang (issue 1721).
- robots.txt obeyed (`--obey-robots` on `serve`; it is off by default).
- No stealth mode, no proxy rotation.
- Behind one "render this page" function, so another browser can replace it.

## Measure for two weeks after first real use
Per source: new companies, companies with a relevant open job, real contacts with a valid email, and companies the owner found that the app missed. Add a new source only where this shows a gap. Contacts are expected to be harder than companies.

## Also in M2: simplify the interface
Added at the owner's request. Start after M1 passes its checks. It is separate from the discovery build order above. The aim is the owner's own job search app, not a full copy of Twenty.

- **Sidebar:** Overview, Companies, People, Job openings, Pipeline, Campaigns, Messages, My profile.
- **My profile:** education, experience, projects and skills are reached from it, not as separate sidebar items.
- **Remove from the sidebar, without deleting data:** Opportunities, Notes, Tasks, Dashboards, Automations. `local/tidy-workspace.mjs` already covers these. The `Campaigns` folder it removes is Twenty's own, not Knitting's outreach campaigns.
- **Dashboard:** improve the existing Overview page as the home screen.
- **Limits:** do not change Twenty's source code or any existing universal identifier.
- **Done when:** the owner has screenshots of the sidebar and Overview from the running app.

Not decided, so do not build: keeping Tasks for follow-up reminders, and a shorter Settings menu (needs our own front-end build from source).
