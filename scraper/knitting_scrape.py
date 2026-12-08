#!/usr/bin/env python3
"""Hourly collector of job openings and published contact emails. Standard library only.

Reads companies.csv, keeps everything in data/scrape.db, and writes CSV files to data/export/
for review in Knitting (Discover > CSV import). It never writes to the CRM and sends nothing.
"""
import argparse, contextlib, csv, fcntl, gzip, html, io, ipaddress, json, re, shutil, socket, sqlite3, subprocess, sys, time
import urllib.error, urllib.request, urllib.robotparser
from datetime import datetime, timedelta, timezone
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import unquote, urljoin, urlsplit

AGENT = "KnittingDiscovery/1.0"  # generic on purpose: no personal details leave the server
# The same list as NEVER_FETCHED_DOMAINS in app/src/discovery/urls.ts; a test keeps them equal.
NEVER = (
    "linkedin.com", "linkedin.cn", "lnkd.in", "licdn.com", "crunchbase.com", "ycombinator.com", "workatastartup.com",
    "wellfound.com", "dealroom.co", "f6s.com", "indeed.com", "glassdoor.com", "naukri.com", "instahyre.com",
)
MAX_BYTES, DELAY, BACKOFF_HOURS, KEEP_BACKUPS = 5_000_000, 3.0, 24, 14
CONTACT_PATH = re.compile(r"career|jobs|contact|about|team|people|hiring|join", re.I)
EMAIL = re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+")
# A community mirror of Y Combinator's public directory, rebuilt daily. Not run by YC.
YC_LIST = "https://yc-oss.github.io/api/companies/all.json"
MANAGEMENT_INBOXES = {"founder", "founders", "ceo", "hello", "team"}
HN_API = "https://hn.algolia.com/api/v1"  # the public Hacker News search API
ROLES = ("software engineer,backend,back-end,back end,frontend,front-end,front end,full stack,full-stack,fullstack,"
         "ai engineer,genai,gen ai,llm,machine learning,ml engineer,founding engineer,product engineer,"
         "software developer,web developer")
NOT_ROLES = ("sales engineer", "solutions engineer", "support engineer", "mechanical", "electrical", "hardware")
ROLE_INBOXES = {"careers", "career", "jobs", "job", "hiring", "recruiting", "recruitment", "talent", "hr", "people"} | MANAGEMENT_INBOXES
SKIP_INBOXES = {"noreply", "no-reply", "donotreply", "privacy", "legal", "abuse", "security", "dpo", "support",
                "billing", "sales", "press", "media", "info", "help", "unsubscribe", "webmaster"}
NAME = re.compile(r"^[A-Z][a-z'’-]+(?: [A-Z][a-z'’.-]+){1,2}$")
BOARD = re.compile(r"https?://(?:(?:boards|job-boards)\.greenhouse\.io|jobs\.lever\.co|jobs\.ashbyhq\.com)/([A-Za-z0-9_-]+)")


class Refused(Exception):
    pass


# Ported from the owner's Interview-Prep project (modules/jobs/domain/remote-eligibility.ts).
PLACES = {
    "yes: India": "india bengaluru bangalore mumbai delhi hyderabad pune chennai gurgaon gurugram noida kolkata ahmedabad",
    "no: other country": "us usa united+states america north+america canada mexico brazil latam latin+america uk "
        "united+kingdom england ireland europe european+union eu germany france spain portugal netherlands poland sweden "
        "norway denmark finland switzerland italy romania australia new+zealand singapore japan south+korea china "
        "hong+kong uae dubai israel south+africa nigeria kenya egypt",
    "maybe: region": "apac asia+pacific asia emea south+asia",
    "yes: worldwide": "worldwide anywhere global globally any+location all+countries",
}


def from_india(location):
    """What the location line says about applying from India. A bare "Remote" says nothing."""
    words = re.sub(r"[^a-z0-9]+", " ", (location or "").lower().replace("u.s.", "us")).strip()
    for answer, places in PLACES.items():  # order matters: "Anywhere in the US" is not worldwide
        if any(f" {place.replace('+', ' ')} " in f" {words} " for place in places.split()):
            return answer
    return "not stated"


def now():
    return datetime.now(timezone.utc)


def host_of(url):
    return (urlsplit(url).hostname or "").lower().removeprefix("www.")


def under(host, domain):
    return host == domain or host.endswith("." + domain)


def check_url(url):
    parts = urlsplit(url)
    if parts.scheme not in ("http", "https") or not parts.hostname:
        raise Refused("not a web address")
    if parts.port not in (None, 80, 443):
        raise Refused("unusual port")
    if any(under(host_of(url), d) for d in NEVER):
        raise Refused("this site's terms do not allow fetching")
    for info in socket.getaddrinfo(parts.hostname, parts.port or 443):
        if not ipaddress.ip_address(info[4][0]).is_global:
            raise Refused("address is not public")


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


class Fetcher:
    """Obeys robots.txt, spaces requests per host, and stops when a site refuses."""

    def __init__(self, db):
        self.db, self.last, self.robots = db, {}, {}
        self.renderer, self.render_all = None, False
        self.opener = urllib.request.build_opener(NoRedirect)

    def _raw(self, url, delay, limit=MAX_BYTES):
        check_url(url)
        host = urlsplit(url).hostname
        time.sleep(max(0.0, self.last.get(host, 0) + delay - time.monotonic()))
        self.last[host] = time.monotonic()
        request = urllib.request.Request(url, headers={"User-Agent": AGENT, "Accept-Encoding": "gzip"})
        with self.opener.open(request, timeout=20) as response:
            body = response.read(limit + 1)
            if response.headers.get("Content-Encoding") == "gzip":
                body = gzip.GzipFile(fileobj=io.BytesIO(body)).read(limit + 1)
            if len(body) > limit:
                raise Refused("page is too large")
            return body.decode(response.headers.get_content_charset() or "utf-8", "replace")

    def _rules(self, url):
        parts = urlsplit(url)
        origin = f"{parts.scheme}://{parts.netloc}"
        if origin not in self.robots:
            rules = urllib.robotparser.RobotFileParser()
            try:
                rules.parse(self._raw(origin + "/robots.txt", DELAY).splitlines())
            except urllib.error.HTTPError as error:
                if error.code >= 500 or error.code == 429:
                    raise Refused("robots.txt could not be read")
                rules.parse([])  # no robots.txt, or it moved: nothing is forbidden by it
            self.robots[origin] = rules
        return self.robots[origin]

    def get(self, url, robots=True, limit=MAX_BYTES):
        for _ in range(5):
            host = host_of(url)
            row = self.db.execute("SELECT until FROM backoff WHERE host=?", (host,)).fetchone()
            if row and row[0] > now().isoformat():
                raise Refused(f"waiting until {row[0][:16]} after an earlier refusal")
            check_url(url)
            delay = DELAY
            if robots:
                rules = self._rules(url)
                if not rules.can_fetch(AGENT, url):
                    raise Refused("not allowed by robots.txt")
                delay = max(DELAY, min(float(rules.crawl_delay(AGENT) or 0), 30))
            try:
                text = self._raw(url, delay, limit)
                # Only after the plain request was allowed, so a refusal is never retried in a browser.
                if self.renderer and robots and (self.render_all or needs_javascript(text)):
                    time.sleep(delay)
                    text = render(self.renderer, url) or text
                return url, text
            except urllib.error.HTTPError as error:
                location = error.headers.get("Location")
                if error.code in (301, 302, 303, 307, 308) and location:
                    url = urljoin(url, location)
                    continue
                if error.code in (401, 403, 429):
                    until = (now() + timedelta(hours=BACKOFF_HOURS)).isoformat()
                    self.db.execute("INSERT OR REPLACE INTO backoff VALUES (?,?)", (host, until))
                raise Refused(f"site answered {error.code}")
        raise Refused("too many redirects")


def needs_javascript(text):
    page = Page(text)
    return not page.ld and not BOARD.search(text) and (len(page.links) < 5 or len(" ".join(page.text).split()) < 80)


def render(binary, url):
    """HTML after JavaScript ran, or "" if Obscura could not. Never run with --stealth."""
    try:
        done = subprocess.run([binary, "fetch", url, "--dump", "html", "--wait-until", "networkidle0",
                               "--timeout", "30", "--quiet"], capture_output=True, timeout=60)
    except (OSError, subprocess.TimeoutExpired):
        return ""
    return done.stdout[:MAX_BYTES].decode("utf-8", "replace") if done.returncode == 0 else ""


class Page(HTMLParser):
    def __init__(self, text):
        super().__init__()
        self.links, self.ld, self.text = [], [], []
        self._link = self._script = None
        self.feed(text)

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == "a" and attrs.get("href"):
            self._link = [attrs["href"], ""]
            self.links.append(self._link)
        if tag in ("script", "style"):
            self._script = "ld" if attrs.get("type") == "application/ld+json" else "skip"
            if self._script == "ld":
                self.ld.append("")

    def handle_endtag(self, tag):
        if tag == "a":
            self._link = None
        if tag in ("script", "style"):
            self._script = None

    def handle_data(self, data):
        if self._script == "ld":
            self.ld[-1] += data
        elif not self._script:
            self.text.append(data)
            if self._link:
                self._link[1] += data


def clean(value, limit=300):
    return " ".join(str(value or "").split())[:limit]


def contacts_on(page, domain):
    """Addresses printed on the page, on the company's own domain. Never guessed."""
    found = {}
    for href, label in page.links:
        if href.lower().startswith("mailto:"):
            found[unquote(href[7:].split("?")[0]).strip().lower()] = clean(label, 80)
    for address in EMAIL.findall(" ".join(page.text)):
        found.setdefault(address.rstrip(".").lower(), "")
    result = []
    for address, label in found.items():
        if not EMAIL.fullmatch(address):
            continue
        local, host = address.split("@")
        if not under(host, domain) or local in SKIP_INBOXES:
            continue
        if local in ROLE_INBOXES:
            result.append((address, f"{local.title()} inbox", "Shared inbox"))
        elif NAME.match(label) and label.split()[0].lower() in local:
            result.append((address, label, "Named on page"))
        # any other address is left out: we cannot tell whose it is or why to write to it
    return result


def ld_jobs(page, base, orgs=None):
    def walk(node, depth=0):
        if depth > 6:
            return
        if isinstance(node, dict):
            kinds = node.get("@type")
            if "JobPosting" in (kinds if isinstance(kinds, list) else [kinds]):
                yield node
                return
            node = list(node.values())
        if isinstance(node, list):
            for item in node:
                yield from walk(item, depth + 1)

    for block in page.ld:
        try:
            data = json.loads(block)
        except ValueError:
            continue
        for job in walk(data):
            title = clean(html.unescape(str(job.get("title") or "")))
            if not title or str(job.get("validThrough") or "9999")[:10] < now().date().isoformat():
                continue
            places = job.get("jobLocation") or []
            names = []
            for place in places if isinstance(places, list) else [places]:
                address = place.get("address") if isinstance(place, dict) else None
                if isinstance(address, dict):
                    address = ", ".join(v for k in ("addressLocality", "addressRegion", "addressCountry")
                                        if isinstance(v := address.get(k), str))
                if isinstance(address, str):
                    names.append(address)
            url = job.get("url") if isinstance(job.get("url"), str) else ""
            found = title, urljoin(base, url) if url else "", clean("; ".join(names))
            org = job.get("hiringOrganization")
            if orgs is not None and isinstance(org, dict) and org.get("name"):
                site = org.get("sameAs") or org.get("url")
                orgs[found] = (clean(html.unescape(str(org["name"])), 80),
                               site if isinstance(site, str) and site.startswith("http") else "")
            yield found


def board_jobs(fetcher, link):
    """Public job-board APIs for Greenhouse, Lever and Ashby."""
    host, handle = host_of(link), BOARD.match(link).group(1)
    if host.endswith("greenhouse.io"):
        data = json.loads(fetcher.get(f"https://boards-api.greenhouse.io/v1/boards/{handle}/jobs", robots=False, limit=50_000_000)[1])
        rows = [(j.get("title"), j.get("absolute_url"), (j.get("location") or {}).get("name")) for j in data["jobs"]]
    elif host == "jobs.lever.co":
        data = json.loads(fetcher.get(f"https://api.lever.co/v0/postings/{handle}?mode=json", robots=False, limit=50_000_000)[1])
        rows = [(j.get("text"), j.get("hostedUrl"), (j.get("categories") or {}).get("location")) for j in data]
    else:
        data = json.loads(fetcher.get(f"https://api.ashbyhq.com/posting-api/job-board/{handle}", robots=False, limit=50_000_000)[1])
        rows = [(j.get("title"), j.get("jobUrl"), j.get("location")) for j in data["jobs"] if j.get("isListed", True)]
    return [(clean(t), u, clean(p)) for t, u, p in rows if t and u]


def wanted(text, roles):
    text = text.lower()
    return not roles or (any(r in text for r in roles) and not any(n in text for n in NOT_ROLES))


def hn_posts(thread, roles, remote_only):
    """One top-level comment per company, usually headed "Company | Role | Place | ..."."""
    for comment in thread.get("children") or []:
        raw = comment.get("text") or ""
        parts = raw.split("<p>")
        header = [clean(x, 120) for x in html.unescape(re.sub(r"<[^>]+>", " ", parts[0])).split("|")]
        body = html.unescape(re.sub(r"<[^>]+>", " ", raw))
        if len(header) < 2 or not wanted(body, roles) or (remote_only and "remote" not in parts[0].lower()):
            continue
        company = clean(re.split(r"\(|https?://", header[0])[0], 80)
        if not company:
            continue
        url = f"https://news.ycombinator.com/item?id={comment['id']}"
        link = re.search(r'href="([^"]+)"', raw)
        website = html.unescape(link.group(1)) if link else ""
        website = "" if "@" in website or not website.startswith("http") else f"https://{host_of(website)}"
        titles = [h for h in header[1:] if any(r in h.lower() for r in roles)]
        title = titles[0] if titles else clean(" | ".join(header[1:]), 120)
        place = ", ".join(h for h in header[1:] if re.search(r"remote|onsite|on-site|hybrid", h, re.I))
        # Only addresses written plainly. One spelled out to avoid robots is left in the post.
        emails = {e.rstrip(".").lower() for e in EMAIL.findall(body)}
        yield (company, website, (title, url, clean(place, 120), url),
               [(e, f"{company} hiring contact", "Posted in HN Who is hiring", url)
                for e in emails if e.split("@")[0] not in SKIP_INBOXES])


def hn_thread(fetcher):
    found = json.loads(fetcher._raw(f"{HN_API}/search_by_date?tags=story,author_whoishiring&hitsPerPage=10", 0))
    story = next(h for h in found["hits"] if "who is hiring" in h["title"].lower())
    return json.loads(fetcher._raw(f"{HN_API}/items/{int(story['objectID'])}", 0, 50_000_000))


# Public feeds. Both ask that each job keeps a link back to them, which "job url" does.
REMOTE_BOARDS = {"RemoteOK": "https://remoteok.com/api",
                 "Remotive": "https://remotive.com/api/remote-jobs?category=software-dev"}


def remote_board_posts(name, data, roles):
    rows = data["jobs"] if name == "Remotive" else [r for r in data if r.get("position")]
    for row in rows:
        title = clean(html.unescape(row.get("title") or row.get("position") or ""))
        company = clean(html.unescape(row.get("company_name") or row.get("company") or ""), 80)
        url = row.get("url") or ""
        if company and url.startswith("https://") and wanted(title, roles):
            place = clean(row.get("candidate_required_location") or row.get("location"), 120)
            yield company, (title, url, place, REMOTE_BOARDS[name])


def scrape_company(fetcher, company, careers_url, website, roles):
    """Returns (jobs, contacts, problems). One failing page does not lose the others."""
    jobs, contacts, problems = [], [], []
    domain = host_of(website or careers_url)
    board = careers_url if BOARD.match(careers_url) else None
    queue, seen = [] if board else [careers_url], set()
    if website:
        queue.append(website)
    while queue and len(seen) < 8:
        url = queue.pop(0)
        if url in seen:
            continue
        seen.add(url)
        try:
            final, text = fetcher.get(url)
            page = Page(text)
        except Exception as error:
            problems.append(f"{url}: {error}")
            continue
        jobs += [(*job, final) for job in ld_jobs(page, final)]
        if under(host_of(final), domain):
            contacts += [(*c, final) for c in contacts_on(page, domain)]
        if not board and under(host_of(final), domain) and (match := BOARD.search(text)):
            board = match.group(0)
        for href, _ in page.links:
            link = urljoin(final, href).split("#")[0]
            if under(host_of(link), domain) and CONTACT_PATH.search(urlsplit(link).path):
                queue.append(link)
    if board:
        try:
            jobs += [(*job, board) for job in board_jobs(fetcher, board)]
        except Exception as error:
            problems.append(f"{board}: {error}")
    jobs = [j for j in jobs if wanted(j[0], roles)]
    return jobs, contacts, problems


def yc_companies(data, args):
    """The companies matching the filters. Size and hiring are what the directory states."""
    low, high = (int(n) for n in args.size.split("-"))
    for c in data:
        regions = c.get("regions") or []
        remote = next((r for r in ("Fully Remote", "Partly Remote", "Remote") if r in regions), "")
        if (c.get("status") == "Active" and c.get("website") and c.get("name")
                and low <= (c.get("team_size") or 0) <= high
                and (not args.country or args.country in regions)
                and (remote or not args.remote_only)
                and (c.get("isHiring") or not args.hiring_only)):
            note = [f"YC {c.get('batch')}", f"{c['team_size']} people", clean(c.get("all_locations"), 80),
                    remote or "remote not stated", "hiring" if c.get("isHiring") else "not marked as hiring",
                    clean(c.get("one_liner"), 150)]
            yield {"company": clean(c["name"]), "website": c["website"], "careers_url": c["website"],
                   "note": ", ".join(filter(None, note)), "source": c.get("url") or YC_LIST,
                   "priority": (not c.get("isHiring"), not remote)}


def next_batch(db, companies, count):
    """Never visited first (hiring and remote ahead), then the longest ago."""
    seen = dict(db.execute("SELECT website, at FROM visited"))
    due = (now() - timedelta(hours=BACKOFF_HOURS)).isoformat()
    waiting = [c for c in companies if seen.get(c["website"], "") < due]
    return sorted(waiting, key=lambda c: (seen.get(c["website"], ""), c["priority"]))[:count]


def save_found(db, companies):
    stamp = now().isoformat(timespec="seconds")
    for c in companies:
        db.execute("INSERT INTO companies VALUES (?,?,?,?,?) ON CONFLICT(website) DO UPDATE SET note=excluded.note",
                   (c["company"], c["website"], c["note"], c["source"], stamp))


JOB_PATH = re.compile(r"/(jobs?|careers?|positions?|openings?|roles?)(/|$)", re.I)


def scrape_link(fetcher, link, roles, limit=25):
    """One link you added. Returns ([(company, website, jobs, contacts)], problems).

    A job board gives its openings. A page that names the hiring company in its job data is read as
    a listing of many companies. Anything else is read as one company's own site.
    """
    if under(host_of(link), "ycombinator.com") and "/companies" in urlsplit(link).path:
        return [], [f"{link}: the Y Combinator company list is read with --yc, not from this page"]
    if BOARD.match(link):
        name = BOARD.match(link).group(1)
        jobs, _, problems = scrape_company(fetcher, name, link, "", roles)
        return [(name, "", jobs, [])], problems
    try:
        final, text = fetcher.get(link)
    except Exception as error:
        return [], [f"{link}: {error}"]
    listed, problems, queue, seen = {}, [], [(final, text)], {final}
    links = [urljoin(final, href).split("#")[0] for href, _ in Page(text).links]
    links = [u for u in dict.fromkeys(links) if host_of(u) == host_of(final) and JOB_PATH.search(urlsplit(u).path)]
    while queue:
        url, body = queue.pop(0)
        orgs = {}
        for job in ld_jobs(Page(body), url, orgs):
            if job in orgs and wanted(job[0], roles):
                title, job_url, place = job
                listed.setdefault(orgs[job], set()).add((title, job_url or url, place, url))
        while not queue and links and len(seen) <= limit:
            nxt = links.pop(0)
            if nxt in seen:
                continue
            seen.add(nxt)
            try:
                queue.append(fetcher.get(nxt))
            except Exception as error:
                problems.append(f"{nxt}: {error}")
    if listed:
        # No addresses from a listing site: those on it belong to the site, not to the companies.
        return [(name, website, sorted(jobs), []) for (name, website), jobs in listed.items()], problems
    name = host_of(final).split(".")[0].title()
    jobs, contacts, more = scrape_company(fetcher, name, final, f"https://{urlsplit(final).netloc}", roles)
    return [(name, f"https://{urlsplit(final).netloc}", jobs, contacts)], problems + more


def read_links(path):
    if not path.exists():
        return []
    lines = (line.strip() for line in path.read_text(encoding="utf-8-sig").splitlines())
    return list(dict.fromkeys(line for line in lines if line and not line.startswith("#")))


def open_db(path):
    db = sqlite3.connect(path, isolation_level=None)
    db.executescript("""
      CREATE TABLE IF NOT EXISTS jobs(company, website, title, url, location, source, first_seen, last_seen,
        UNIQUE(company, title, url, location));
      CREATE TABLE IF NOT EXISTS contacts(company, website, email, name, kind, source, first_seen, last_seen,
        UNIQUE(company, email));
      CREATE TABLE IF NOT EXISTS backoff(host PRIMARY KEY, until);
      CREATE TABLE IF NOT EXISTS companies(company, website PRIMARY KEY, note, source, first_seen);
      CREATE TABLE IF NOT EXISTS visited(website PRIMARY KEY, at);
    """)
    return db


def save(db, company, website, jobs, contacts):
    stamp = now().isoformat(timespec="seconds")
    for title, url, location, source in jobs:
        db.execute("INSERT INTO jobs VALUES (?,?,?,?,?,?,?,?) ON CONFLICT DO UPDATE SET last_seen=excluded.last_seen",
                   (company, website, title, url, location, source, stamp, stamp))
    for email, name, kind, source in contacts:
        db.execute("INSERT INTO contacts VALUES (?,?,?,?,?,?,?,?) ON CONFLICT DO UPDATE SET last_seen=excluded.last_seen",
                   (company, website, email, name, kind, source, stamp, stamp))


def safe(value):
    """Stops a spreadsheet from running scraped text as a formula."""
    value = value or ""
    return "'" + value if value[:1] in ("=", "+", "-", "@", "\t") else value


def export(db, folder):
    """One pair of files per day, holding what was first seen that day (UTC)."""
    folder.mkdir(parents=True, exist_ok=True)
    day = now().date().isoformat()
    # Two files: Knitting reads "job title" beside a person's name as that person's position.
    db.create_function("from_india", 1, from_india)
    for name, header, query in (
        ("companies", ["company", "website", "note", "source url"],
         "SELECT company, website, note, source FROM companies"),
        ("jobs", ["company", "website", "job title", "job url", "location", "source url", "open from india"],
         "SELECT company, website, title, url, location, source, from_india(location) AS india FROM jobs"),
        ("contacts", ["company", "website", "full name", "email", "note", "source url"],
         "SELECT company, website, name, email, kind || ', published by the company', source FROM contacts"),
    ):
        order = "substr(india,1,1)='y' DESC, substr(india,1,2)='no', company" if name == "jobs" else "company"
        rows = db.execute(f"{query} WHERE substr(first_seen,1,10)=? ORDER BY {order}", (day,)).fetchall()
        if rows:
            with open(folder / f"{name}-{day}.csv", "w", newline="", encoding="utf-8") as file:
                writer = csv.writer(file)
                writer.writerow(header)
                writer.writerows([safe(v) for v in row] for row in rows)


def backup(db, folder):
    """A daily copy of the collected data. The CRM itself has its own backup."""
    folder.mkdir(parents=True, exist_ok=True)
    target = folder / f"scrape-{now().date().isoformat()}.db"
    with contextlib.closing(sqlite3.connect(target)) as copy:
        db.backup(copy)
    for old in sorted(folder.glob("scrape-*.db"))[:-KEEP_BACKUPS]:
        old.unlink()


def main(argv=None):
    here = Path(__file__).resolve().parent
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--companies", type=Path, default=here / "companies.csv")
    parser.add_argument("--data", type=Path, default=here / "data")
    parser.add_argument("--roles", default=ROLES, help='words a job must contain, any of them; "" keeps every job')
    parser.add_argument("--hn", action="store_true", help='read this month\'s Hacker News "Who is hiring"')
    parser.add_argument("--yc", action="store_true", help="find companies in the Y Combinator directory")
    parser.add_argument("--size", default="11-50", help="employees, as low-high")
    parser.add_argument("--country", default="United States of America")
    parser.add_argument("--remote-only", action="store_true")
    parser.add_argument("--hiring-only", action="store_true")
    parser.add_argument("--batch", type=int, default=40, help="directory companies to visit per run")
    parser.add_argument("--links", type=Path, default=here / "links.txt", help="one web link per line")
    parser.add_argument("--add", action="append", default=[], metavar="URL", help="add a link to the list")
    parser.add_argument("--remote-boards", action="store_true", help="read RemoteOK and Remotive")
    parser.add_argument("--obscura", default=shutil.which("obscura") or str(here / ".bin" / "obscura"),
                        help="path to the Obscura browser, used for pages that need JavaScript")
    parser.add_argument("--render", choices=("auto", "always", "never"), default="never")
    args = parser.parse_args(argv)
    for url in args.add:
        if not url.startswith(("http://", "https://")):
            parser.error(f"not a web link: {url}")
        if url not in read_links(args.links):
            existing = args.links.read_text() if args.links.exists() else ""
            args.links.write_text(existing + ("" if existing.endswith("\n") or not existing else "\n") + url + "\n")
    args.data.mkdir(parents=True, exist_ok=True, mode=0o700)
    lock = open(args.data / "lock", "w")
    try:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except BlockingIOError:
        print("The previous run is still going; skipping this one.")
        return 0
    roles = [r.strip().lower() for r in args.roles.split(",") if r.strip()]
    with open(args.companies, newline="", encoding="utf-8-sig") as file:
        companies = [r for r in csv.DictReader(file) if r.get("company") and r.get("careers_url")]
    db = open_db(args.data / "scrape.db")
    fetcher = Fetcher(db)
    if args.render != "never":
        if Path(args.obscura).is_file():
            fetcher.renderer, fetcher.render_all = args.obscura, args.render == "always"
        else:
            print("Obscura is not installed: pages that need JavaScript will give nothing.")
    if args.yc:
        try:
            found = list(yc_companies(json.loads(fetcher._raw(YC_LIST, 0, 50_000_000)), args))
            save_found(db, found)
            companies += next_batch(db, found, args.batch)
            print(f"Y Combinator: {len(found)} companies match")
        except Exception as error:
            print(f"Y Combinator list not read: {error}")
    if args.remote_boards:
        for name, url in REMOTE_BOARDS.items():
            # Their feeds change slowly and ask for few requests: at most every 6 hours.
            last = db.execute("SELECT at FROM visited WHERE website=?", (url,)).fetchone()
            if last and last[0] > (now() - timedelta(hours=6)).isoformat():
                continue
            try:
                posts = list(remote_board_posts(name, json.loads(fetcher._raw(url, 0, 20_000_000)), roles))
                for company, job in posts:
                    save(db, company, "", [job], [])
                db.execute("INSERT OR REPLACE INTO visited VALUES (?,?)", (url, now().isoformat()))
                print(f"{name}: {len(posts)} engineering jobs")
            except Exception as error:
                print(f"{name} not read: {error}")
    if args.hn:
        try:
            posts = list(hn_posts(hn_thread(fetcher), roles, args.remote_only))
            for name, website, job, contacts in posts:
                save(db, name, website, [job], contacts)
            print(f"Hacker News: {len(posts)} engineering posts, {sum(len(p[3]) for p in posts)} addresses")
        except Exception as error:
            print(f"Hacker News not read: {error}")
    failed = 0
    for row in companies:
        name, careers, website = (clean(row.get(k), 500) for k in ("company", "careers_url", "website"))
        jobs, contacts, problems = scrape_company(fetcher, name, careers, website, roles)
        save(db, name, website, jobs, contacts)
        db.execute("INSERT OR REPLACE INTO visited VALUES (?,?)", (website, now().isoformat()))
        failed += bool(problems and not jobs and not contacts)
        print(f"{name}: {len(jobs)} jobs, {len(contacts)} contacts" + "".join(f"\n  skipped {p}" for p in problems))
    for link in read_links(args.links):
        found, problems = scrape_link(fetcher, link, roles)
        for name, website, jobs, contacts in found:
            save(db, name, website, jobs, contacts)
        print(f"{link}: {len(found)} companies, {sum(len(f[2]) for f in found)} jobs, "
              f"{sum(len(f[3]) for f in found)} contacts" + "".join(f"\n  skipped {x}" for x in problems[:5]))
    export(db, args.data / "export")
    backup(db, args.data / "backups")
    return 1 if companies and failed == len(companies) else 0


if __name__ == "__main__":
    sys.exit(main())
