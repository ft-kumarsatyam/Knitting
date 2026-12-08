# Where to find jobs and companies

Researched 8 December 2026. Written for the project owner. This is a reading of public pages, not legal advice.

## How to read this

| Verdict | Meaning |
|---|---|
| **OK to automate** | The provider or licence plainly allows it. |
| **OK with conditions** | Allowed if you follow the stated conditions. |
| **Manual only** | Open it yourself in a browser. Do not let the app fetch it. |
| **Not allowed** | The terms forbid automated collection. |
| **Terms not read** | I could not open or find the terms. No verdict. Treat as manual until you read them. |

"Responded" means the address returned content on 8 December 2026. "Search only" means I saw it in search results and did not open it. Page text was read through a summarising tool, so check the exact wording of anything important on the page itself.

## Fix these first (things the app or scraper already use)

| Source in use | Problem found |
|---|---|
| Inc42 feed (`app`) | [Terms](https://inc42.com/terms-and-conditions/) forbid any "scraper, robot, bot, spider, automated device..." without "prior express written consent". They also forbid using the material to train AI models. Turn it off, or ask Inc42 in writing. |
| Entrackr feed (`app`) | [Terms](https://entrackr.com/page/terms-of-use) require written consent for "systematic or automated data collection activities", and say collected data may not be used to contact people or organisations. That is the use we have for it. Turn it off, or ask. |
| TechCrunch feed (`app`) | [RSS terms](https://techcrunch.com/rss-terms-of-use/) allow only to "display the content that is provided in the feed, with attribution" and a link. The [site terms](https://techcrunch.com/terms-of-service/) ban robots and scrapers. Use the feed text only; never fetch the article pages. |
| YC company list through `yc-oss` (`scraper`) | The list is built from Y Combinator's own search index and shows no licence. [YC's terms](https://www.ycombinator.com/legal) forbid "data mining, robots, scraping or similar". Our own `M2_DISCOVERY_PLAN.md` says the YC directory is never fetched automatically. Stop using it. |
| Remote OK and Remotive (`scraper`) | Allowed, with conditions: link back, name the source. Remotive: about 4 requests a day at most. |

Note beside Inc42, Entrackr and the YC list (the findings above are as read from the public terms and are unchanged). **Unverified owner confirmation** (stated by the owner in chat, 2026-12-08): they hold written permission from Y Combinator, Inc42 and Entrackr (for YC: automated collection of the company directory; Inc42: automated reading; Entrackr: automated collection and use to contact companies). Claude has not seen the replies. On that basis the app (0.12.0) lets Inc42 and Entrackr be checked automatically and reads the YC list from `yc-oss`; all are off until the owner ticks them.

## Top 10 to add first

| # | Add | Why | Condition |
|---|---|---|---|
| 1 | [ATS job board directory](https://github.com/storesignalhq/ats-job-boards) | 31,647 company board addresses on 12 hiring systems. It feeds the readers you already have, and reaches small companies. | CC BY 4.0: credit it and link to it. A third-party snapshot; expect some dead rows. |
| 2 | [UK sponsor register](https://www.gov.uk/government/publications/register-of-licensed-sponsors-workers) | Marks which companies hold a UK sponsor licence. Updated often (7 December 2026). | Open Government Licence: credit the source. |
| 3 | Workable, Recruitee, SmartRecruiters, Personio readers | Four more public job endpoints with official documentation. | One company at a time, slowly. Platform terms not fully read. |
| 4 | [Himalayas API](https://himalayas.app/api) | Remote jobs, no key needed. | Keep its apply link, link back, drop expired jobs. |
| 5 | [Jobicy API](https://jobicy.com/jobs-rss-feed) | Remote jobs, no key. | Credit Jobicy with a link. Feed covers 7 days only. |
| 6 | [Arbeitnow API](https://www.arbeitnow.com/blog/job-board-api) | Europe, with a visa sponsorship filter. | Link back. Personal, non-commercial use. |
| 7 | [Adzuna API](https://developer.adzuna.com/docs/terms_of_service) | Large general search. Terms name "personal job search" as permitted. | Free key. Label and credit Adzuna. |
| 8 | [US LCA files](https://www.dol.gov/agencies/eta/foreign-labor/performance) | Which US employers filed for H-1B, with job titles. | Large Excel files, quarterly. |
| 9 | [Netherlands sponsor register](https://ind.nl/en/public-register-recognised-sponsors/public-register-regular-labour-and-highly-skilled-migrants) | Companies that can hire highly skilled migrants. Monthly. | Name the source. |
| 10 | [SEC Form D data sets](https://www.sec.gov/data-research/sec-markets-data/form-d-data-sets) | Free record of US private raises. Finds recently funded companies. | Quarterly, so up to months old. SEC asks for a contact email in the request: you choose which. |

Next in line: [Canada LMIA list](https://open.canada.ca/data/en/dataset/90fed587-1364-4f33-a9ee-208181dc0b97), Ireland permit statistics, Denmark certified companies.

### Two limits to know

- **Company size (11-50):** none of the job sources I checked gives a dependable headcount for filtering. Plan to enter size by hand for shortlisted companies, or treat "few open jobs on the board" as a rough hint only.
- **Sponsor lists are history, not promises.** A licence or past filing does not mean a company will sponsor this role. Confirm on the job post or by asking.

## Hiring systems (company job boards, all regions)

No key is needed to read any of these.

| System and docs | Read address | What the docs or terms say | Verdict | Check |
|---|---|---|---|---|
| [Greenhouse](https://docs.greenhouse.io/job-board.html) (already built) | `boards-api.greenhouse.io/v1/boards/{name}/jobs` | Only applications need a key. "Requests may be rate limited". | OK with conditions: go slowly | Responded |
| [Lever](https://github.com/lever/postings-api) (already built) | `api.lever.co/v0/postings/{name}?mode=json` (EU: `api.eu.lever.co`) | Warns employers that published jobs "may be scraped by third parties". | OK with conditions: published jobs only, go slowly | Responded |
| [Ashby](https://developers.ashbyhq.com/docs/public-job-posting-api) (already built) | `api.ashbyhq.com/posting-api/job-board/{name}` | Public endpoint; no limits or terms stated. | OK with conditions: show only listed jobs | Responded |
| [Workable](https://help.workable.com/hc/en-us/articles/115012771647) | `www.workable.com/api/accounts/{name}?details=true` (redirects to `apply.workable.com`) | Documented public endpoint. [Terms](https://www.workable.com/terms) do not mention bots; they forbid harming the service or getting around limits. | OK with conditions: go slowly | Responded (`huggingface` sample) |
| [SmartRecruiters](https://developers.smartrecruiters.com/reference/v1listpostings) | `api.smartrecruiters.com/v1/companies/{name}/postings` | Public postings need no authentication; 100 per page. General terms not read. | OK with conditions: public postings only | Responded |
| [Recruitee](https://docs.recruitee.com/reference/offers) | `{name}.recruitee.com/api/offers/` | "Returns a collection of published company jobs"; no authentication. General terms not read. | OK with conditions: go slowly | Docs responded; my sample company gave 404 |
| [Personio XML](https://developer.personio.de/docs/integration-of-open-positions) | `{name}.jobs.personio.de/xml?language=en` | Public feed the employer switches on. No limits stated. General terms not read. | OK with conditions: go slowly | Responded |
| Teamtailor RSS | `{name}.teamtailor.com/jobs.rss` | No official page found for the feed. Their documented API needs the employer's key. | Terms not read | Feed responded |
| Breezy, BambooHR, Rippling, Pinpoint | see [directory](https://github.com/storesignalhq/ats-job-boards) | Third parties describe these as mostly undocumented. | Terms not read | Search only |

## Job boards and APIs

### Remote, worldwide

| Source | Access, key, fee | What the terms say | Verdict | Check |
|---|---|---|---|---|
| [Himalayas](https://himalayas.app/api) | JSON; free, optional key (60/min) | May show jobs on your own apps; keep the apply link, link back, do not pass to other job boards. | OK with conditions | Responded |
| [Jobicy](https://jobicy.com/jobs-rss-feed) | JSON and RSS; free | "Clearly credit Jobicy". The API now recommends the newer `jobicy.com/api/jobs` address (not tested). | OK with conditions | Responded |
| [Remotive](https://github.com/remotive-io/remote-jobs-api) | JSON; free; jobs delayed 24 hours | "link back... AND mention Remotive". About 4 requests a day; over 2 a minute is blocked. No reposting to other boards or collecting signups. | OK with conditions | Responded |
| [Remote OK](https://remoteok.com/api) | JSON; free | "link back (with follow...)" and name Remote OK. No logo use. | OK with conditions | Responded |
| [Hacker News API](https://github.com/HackerNews/API) | Official JSON; free | "There is currently no rate limit." | OK with conditions: use the official API, not the web pages | Docs responded |
| [HN Search (Algolia)](https://hn.algolia.com/api) (already built) | JSON; free | The terms section did not load. | Terms not read | Responded |
| [We Work Remotely](https://weworkremotely.com/remote-job-rss-feed) | [RSS](https://weworkremotely.com/remote-jobs.rss) | Their pages refused my reader (403). Search excerpts conflict: the RSS page allows use with attribution; the API terms forbid "saving, or storing our data". | Terms not read. Manual until you read both | Feed responded |
| [Working Nomads](https://www.workingnomads.com/api/exposed_jobs/) | JSON; free | No terms page found. | Terms not read | Responded |
| [The Muse](https://www.themuse.com/developers/api/v2/terms) | API | Terms page refused (403). | Terms not read | 403 |
| [Jooble](https://jooble.org/api/about) | Key via a form with personal details | API terms not shown. | Terms not read | Responded |
| [Careerjet](https://careerjet.com/partners/api) | Publisher account and key | Built for publisher websites; each call must send the visitor's IP. Linked terms not read. | Terms not read (poor fit) | Responded |

### Europe and UK

| Source | Access, key, fee | What the terms say | Verdict | Check |
|---|---|---|---|---|
| [Arbeitnow](https://www.arbeitnow.com/terms) | JSON; free | "providing a link back"; access can be revoked; site material is for personal, non-commercial use. | OK with conditions | Responded |
| [Adzuna](https://developer.adzuna.com/docs/terms_of_service) (several countries; list not confirmed) | JSON; free key; paid tiers | Permits "personal job search". Needs an Adzuna label and credit. Free tier is described as for evaluation. | OK with conditions | Responded |
| [Reed](https://www.reed.co.uk/developers/jobseeker) (UK) | JSON; free key | Docs have no terms. | Terms not read | Responded |
| [Sweden, Arbetsförmedlingen](https://data.arbetsformedlingen.se/) | JSON API | Open data "free... for everyone to use and share". Exact licence and key rule not confirmed. | OK with conditions: check the licence in their catalogue first | Responded |
| France Travail, Germany Bundesagentur, EURES | APIs or portals | Not read. | Terms not read | France page had no content; others search only |

### Canada, Australia, Singapore, Middle East, India

| Source | Access | What the terms say | Verdict | Check |
|---|---|---|---|---|
| [Canada Job Bank open data](https://open.canada.ca/data/en/dataset/ea639e28-c0fc-48bf-b5dd-b8899bd43072) | Monthly CSV | Open Government Licence - Canada. Monthly, so better for finding employers than for applying. | OK with conditions: credit | Responded |
| [MyCareersFuture](https://www.mycareersfuture.gov.sg/terms-of-use) (Singapore) | Website | Terms page showed no text to my reader. | Terms not read | No content |
| [SEEK](https://au.seek.com/terms) (Australia) | Website | Refused (403). | Terms not read. Manual | 403 |
| [Bayt](https://www.bayt.com/en/pages/terms/) (Middle East) | Website | Refused (403). | Terms not read. Manual | 403 |
| [Naukri](https://www.naukri.com/termsconditions) (India) | Website | Refused (403). | Terms not read. Manual | 403 |
| [LinkedIn](https://www.linkedin.com/legal/user-agreement) | Website | No "bots or other unauthorized automated methods". | Not allowed | Responded |
| [Wellfound](https://wellfound.com/terms) | Website | Bans scraping or harvesting unless expressly permitted. | Not allowed | Responded |

I found no official, openly licensed job feed for Australia, the Middle East or India. For those, rely on company job boards, the remote APIs and your own manual searches.

## Government data about companies

| Source | What you get | Access | Licence or terms | Verdict | Check |
|---|---|---|---|---|---|
| [UK licensed sponsors](https://www.gov.uk/government/publications/register-of-licensed-sponsors-workers) | Sponsor names, routes, rating | CSV, about 10 MB | [GOV.UK](https://www.gov.uk/help/reuse-govuk-content): automated access allowed if robots.txt is respected; Open Government Licence | OK with conditions: credit | Responded |
| [US DOL LCA disclosure](https://www.dol.gov/agencies/eta/foreign-labor/performance) | H-1B filings by employer and job | Excel, quarterly; FY2026 available | [DOL](https://www.dol.gov/general/aboutdol/copyright): "generally part of the public domain"; do not imply endorsement | OK with conditions | Responded |
| [USCIS H-1B Employer Data Hub](https://www.uscis.gov/tools/reports-and-studies/h-1b-employer-data-hub) | Petition decisions by employer, FY2009-2026 | Download button on an interactive table | [Site policies](https://www.uscis.gov/website-policies) say nothing on data reuse or bots | Manual only (download by hand) | Responded |
| [Canada positive LMIA employers](https://open.canada.ca/data/en/dataset/90fed587-1364-4f33-a9ee-208181dc0b97) | Employer, location, stream, occupation; to Q2 2026 | CSV/Excel, quarterly | [Open Government Licence - Canada](https://open.canada.ca/en/open-government-licence-canada) | OK with conditions: credit | Responded |
| [Netherlands recognised sponsors](https://ind.nl/en/public-register-recognised-sponsors/public-register-regular-labour-and-highly-skilled-migrants) | Name and company number, monthly | Web table (no file seen) | [IND](https://ind.nl/en/disclaimer): "Reuse of content is allowed, if you mention the source." Nothing on bots | OK with conditions: credit, fetch monthly at most | Responded |
| [Denmark certified companies](https://www.nyidanmark.dk/en-GB/Words-and-concepts/SIRI/Certified-companies) | Fast-track employers, updated 21 October 2026 | Web table | No reuse terms on the page | Terms not read. Manual | Responded |
| [Ireland permits by company](https://enterprise.gov.ie/en/publications/employment-permit-statistics-2026.html) | Permits issued per company | Excel | Re-use page not opened successfully (404 on the address I tried) | Terms not read. Manual download | Responded |
| Australia accredited sponsors ([2024 release](https://www.homeaffairs.gov.au/foi/files/2024/fa-240100298-document-released.PDF)) | Old list released on request | PDF | Not read; likely out of date | Terms not read. Manual | Search only |
| [SEC Form D](https://www.sec.gov/data-research/sec-markets-data/form-d-data-sets) | US private raises, 2008 to September 2026 | Quarterly ZIP | [Public information](https://www.sec.gov/privacy), "may be copied or further distributed". [Access rules](https://www.sec.gov/os/accessing-edgar-data): declare who you are, max 10 requests a second, no crawling | OK with conditions | Responded |
| [UK Companies House](https://developer.company-information.service.gov.uk/developer-guidelines) | UK company records | API; key | 600 requests per 5 minutes. Reuse terms not read | OK with conditions: stay in limits; check reuse terms | Responded |
| [Singapore open data](https://data.gov.sg/open-data-licence) | Government datasets (I did not check a company dataset) | Download/API | Open Data Licence: use freely, show credit | OK with conditions | Responded |
| [US SBIR awards](https://www.sbir.gov/api) | Small firms with research grants | API | "undergoing maintenance"; terms not shown | Terms not read | Responded, API down |
| [India data.gov.in](https://www.data.gov.in/government-open-data-license-india) | Government datasets | Download/API | Refused (403) | Terms not read | 403 |

I found no UAE or other Gulf sponsor register.

## Company lists

| Source | What | Licence | Verdict | Check |
|---|---|---|---|---|
| [ATS job boards](https://github.com/storesignalhq/ats-job-boards) | Board addresses | CC BY 4.0 | OK with conditions: credit | Responded |
| [remoteintech/remote-jobs](https://github.com/remoteintech/remote-jobs) | Remote-friendly tech companies | ISC | OK with conditions: keep the licence notice | Responded |
| [hiring-without-whiteboards](https://github.com/poteto/hiring-without-whiteboards) | Companies and their interview style | MIT | OK with conditions: keep the licence notice | Responded |
| [Wikidata](https://www.wikidata.org/wiki/Wikidata:Licensing) | General company facts; patchy for small firms | CC0 | OK to automate (query service usage rules not read) | Responded |
| [visa-sponsorship-companies](https://github.com/SiaExplains/visa-sponsorship-companies) | Sponsor list | No licence seen | Manual only | Responded |
| [awesome-ai-startups-hiring](https://github.com/vinitshahdeo/awesome-ai-startups-hiring) | About 340 AI startups, many Indian | No licence seen; funding data "mined using AI, not independently re-verified" | Manual only | Responded |
| [yc-oss](https://github.com/yc-oss/api) | YC companies | No licence; source is YC | Not allowed (see above) | Responded |

## Funding news feeds

Publishers own their articles. Even where a feed is allowed, keep only the headline, link, company, amount and date.

| Feed | Region | What the terms say | Verdict | Check |
|---|---|---|---|---|
| [TechCrunch venture](https://techcrunch.com/category/venture/feed/) | Mostly US | Display feed content with attribution and link | OK with conditions | Responded |
| [Inc42](https://inc42.com/feed/) | India | Bots need written consent | Not allowed | Responded |
| [Entrackr](https://entrackr.com/rss) | India | Automated collection needs written consent | Not allowed | Responded |
| [BetaKit](https://betakit.com/feed/) | Canada | [Terms](https://betakit.com/terms-of-use/) exclude "robots, or similar data gathering and extraction tools"; feeds not mentioned | Manual only (subscribe in a feed reader) | Responded |
| [EU-Startups](https://www.eu-startups.com/feed/) | Europe | Terms page refused (403) | Terms not read | Responded |
| [Tech.eu](https://tech.eu/feed/) | Europe | Terms page not found | Terms not read | Responded |
| [UKTN](https://www.uktech.news/feed) | UK | Only purchase terms found: personal use, no "building databases from site material" | Manual only | Responded |
| [Wamda](https://www.wamda.com/feed) | Middle East | Terms page not found | Terms not read | Responded |
| [Startup Daily](https://www.startupdaily.net/feed/) | Australia | Terms page not found | Terms not read | Responded |
| [FinSMEs](https://www.finsmes.com/feed), [e27](https://e27.co/feed/) | Global, South-east Asia | Both refused my reader (403) | Terms not read | 403 |

## What I would do

1. Decide about Inc42, Entrackr and the YC list.
2. Load the directory (item 1) and match its companies against the sponsor registers. That gives "has open engineering jobs and has sponsored before".
3. Add the four new board readers, then the remote APIs.
4. Record each source's terms-review date in the app yourself after reading the linked page. The app leaves that date empty for you.

Never work around a refusal (403), a login or a rate limit.

## Second pass: more sources

Checked 8 December 2026, same verdicts as above. "Not found" means the address I tried gave 404, so another terms page may exist.

### Worth adding

| Source | Why | Condition |
|---|---|---|
| [4 Day Week API](https://4dayweek.io/developers) | Free, no key, documented, with a licence for API results. | Credit and link. Not for a competing job board. |
| [People Data Labs free company dataset](https://docs.peopledatalabs.com/docs/free-company-dataset) | Has a company **size** field and website, which helps with the 11-50 limit noted above. | CC BY 4.0. Download by hand; read their data use policy first. |
| [Norway company register](https://data.brreg.no/enhetsregisteret/api/dokumentasjon/en/index.html) | Employee count and website, open API. | Norwegian open licence (NLOD 2.0): credit. |
| [USAJOBS](https://developer.usajobs.gov/guides/terms-of-service) | Official and clearly reusable. | Low value here: US federal jobs only. Check each post's citizenship rule. |
| [AI Dev Jobs API](https://aidevboard.com/terms) | AI/ML niche, reads without a key. | Do not resell the data. Small third-party board; check job quality first. |

### Job boards and APIs

| Source | Region | Access, key, fee | What the terms say | Verdict | Check |
|---|---|---|---|---|---|
| [4 Day Week](https://4dayweek.io/terms) | Worldwide | JSON `4dayweek.io/api/v2/jobs`; free, no key; 60/min | Scraping needs written permission, but "does not apply to our documented public API". Must credit and link; no filling a competing job board; delete stored results within 30 days if the licence is revoked. | OK with conditions | Responded |
| [AI Dev Jobs](https://aidevboard.com/docs) | AI/ML; region not stated | JSON `aidevboard.com/api/v1/jobs`; free; key optional (needs name and email); hourly limit | Data "may not be resold as a standalone dataset". No scraping beyond API limits. | OK with conditions | Responded |
| [USAJOBS](https://developer.usajobs.gov/guides/authentication) | US federal | JSON `data.usajobs.gov/api/Search`; key by application; no fee mentioned. Each request must send your email as `User-Agent` | Public data "may be copied, stored, reformatted, adapted, analyzed". Do not get around limits. | OK with conditions: you choose the email | Docs responded; API not called (no key) |
| [NAV job feed](https://navikt.github.io/pam-stilling-feed) | Norway | Free; private token by emailing NAV your name, phone and acceptance of terms. A rotating public token is for experiments | [Terms](https://arbeidsplassen.nav.no/vilkar-api) (Norwegian) allow republishing and analysis of ads received. Remove inactive ads and their contact details. | OK with conditions: register first | Responded |
| [Python.org jobs](https://www.python.org/jobs/feed/rss/) | Worldwide, Python | RSS; free | Terms not found. | Terms not read | Responded |
| [Django jobs](https://www.djangoproject.com/rss/community/jobs/) | Worldwide, Django | RSS; free | Not read. | Terms not read | Responded |
| [jobs.ac.uk](https://www.jobs.ac.uk/terms-and-conditions) | UK, academic and research | RSS (search only) | Refused (403). | Terms not read. Manual | 403 |
| [TokyoDev](https://www.tokyodev.com/) | Japan | Website; no API or feed found | Not read. | Terms not read. Manual | Responded (`llms.txt`) |
| DevITjobs UK, SwissDevJobs | UK, Switzerland | Old feed addresses now redirect to another company's signup page | Not read. | Do not use | Redirected |
| LaraJobs | Worldwide, Laravel | `larajobs.com/feed` | Not read. | Terms not read | 404 |

### The leads you named

| Source | Region | What the terms say | Verdict | Check |
|---|---|---|---|---|
| [Product Hunt API](https://api.producthunt.com/v2/docs) | Worldwide; token needed | "must not be used for commercial purposes"; ask them for business use. General terms not found. | OK with conditions: personal use only. Ask first if unsure | Docs responded |
| [GitHub API](https://docs.github.com/en/site-policy/github-terms/github-terms-of-service) | Worldwide | API is allowed within limits. No use "for spamming purposes", which the [use policy](https://docs.github.com/en/site-policy/acceptable-use-policies/github-acceptable-use-policies) says includes unsolicited email to users; no selling personal data to recruiters or job boards. | OK with conditions: company and repository facts only, never to collect people to email | Responded |
| [Show HN](https://news.ycombinator.com/showhn.html) | Worldwide | Use the official API (`/v0/showstories.json`), as for Hacker News above. These are product launches, not job posts. | OK with conditions | API responded |
| [Remote.co](https://remote.co/terms-and-conditions/) | Mostly US | Page did not answer. | Terms not read. Manual | Timed out |
| [FlexJobs](https://www.flexjobs.com/terms) | Mostly US; paid membership (fee not checked) | Page did not answer. | Terms not read. Manual | Timed out |
| [Dynamite Jobs](https://dynamitejobs.com/terms) | Worldwide remote | Terms say nothing on bots, API or feeds. | Manual only | Responded |
| [JustRemote](https://justremote.co/terms) | Worldwide remote | Grants a "limited-purpose right to access"; nothing on bots, API or feeds. | Manual only | Responded |
| [Foundit](https://www.foundit.in/info/terms-of-use) | India, Gulf, South-east Asia | Refused (403). Search excerpts say crawling is restricted. | Terms not read. Manual | 403 |
| [Cutshort](https://cutshort.io/) | India | Terms not found. | Terms not read. Manual | 404 on two terms addresses |
| [OpenCorporates](https://opencorporates.com/terms-of-use-2/) | Worldwide | No scraping. API needs a key: free only under share-alike for permitted users, otherwise paid. | Manual only (unless you get a key) | Responded |
| [Crunchbase](https://www.crunchbase.com/terms-of-service) | Worldwide | Refused (403). | Terms not read. Manual | 403 |
| [Dealroom](https://dealroom.co/terms-and-conditions) | Worldwide, strong in Europe | No data extraction "by any automated means"; API needs a signed order. | Not allowed (without a contract) | Responded |
| [F6S](https://www.f6s.com/terms) | Worldwide | No scraping "except through the interfaces that we support". | Not allowed | Responded |
| [YourStory](https://yourstory.com/feed) | India, funding news | RSS works; the terms page refused (403). | Terms not read | Feed responded; terms 403 |

### Company datasets and registers

| Source | What you get | Licence or terms | Verdict | Check |
|---|---|---|---|---|
| [People Data Labs free companies](https://docs.peopledatalabs.com/docs/free-company-dataset) | 22 million+ companies: name, website, size, industry, country, founded; quarterly | CC BY 4.0, "use this data for any purpose". The [download form](https://www.peopledatalabs.com/company-dataset) also asks you to accept a data use policy (not read) | OK with conditions: credit; download by hand | Both pages responded; file not downloaded |
| [BigPicture free companies](https://docs.bigpicture.io/docs/free-datasets/companies) | Name, domain, size, industry, city. Dated May 2024 | ODC-By; free account needed | OK with conditions: credit; old data | Responded |
| [Norway Enhetsregisteret](https://data.brreg.no/enhetsregisteret/api/enheter) | Employee count (blank for 0-4), website; no key seen | NLOD 2.0 (named in docs; licence text not read) | OK with conditions: credit | Responded |
| [GLEIF LEI data](https://www.gleif.org/en/meta/lei-data-terms-of-use) | Legal entities with an LEI; no size. Few small startups likely | CC0; no implied endorsement | OK with conditions | Responded |
| [Finland PRH open data](https://avoindata.prh.fi/en) | Company register | "Mention the original source"; full licence not read | OK with conditions: credit | Responded |
| [UK Companies House bulk file](https://download.companieshouse.gov.uk/en_output.html) | All live companies, monthly CSV | No licence named on the page | Terms not read. Manual download | Responded |

Still no usable official job feed found for the Middle East, India or most of Asia-Pacific. Swiss, French and Hong Kong government job APIs were not properly checked.
