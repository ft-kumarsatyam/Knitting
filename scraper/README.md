# Knitting collector

Once an hour: reads the companies you list, collects job openings and contact addresses those
companies publish on their own sites, and keeps a dated backup of what it found.
Python 3.10 or newer, nothing to install.

## Find companies automatically
    python3 knitting_scrape.py --yc
Takes active US companies with 11 to 50 people from the Y Combinator directory (through the
community `yc-oss` mirror), and visits 40 of their sites per run, hiring and remote ones first.
Options: `--size 11-50`, `--country`, `--remote-only`, `--hiring-only`, `--batch 40`.
Import `data/export/companies-<date>.csv` the same way as the other two files.

## Hacker News "Who is hiring"
    python3 knitting_scrape.py --hn
Reads the current month's thread. Only engineering posts are kept (change with `--roles`), and
only addresses written plainly in a post.

## Add any website link
    python3 knitting_scrape.py --add https://example.com/jobs
or write one link per line in `links.txt`. Every run reads them all. A Greenhouse, Lever or Ashby
board gives its openings; a job listing site gives the companies it names; any other site is read
as that company's own. Sites that forbid automated reading or need a login are skipped with the
reason. A site's terms are not checked for you: read them before adding it. Pages that only load
with JavaScript give nothing.

## Remote job boards
    python3 knitting_scrape.py --remote-boards
RemoteOK and Remotive, read at most every 6 hours. Each job keeps its link back to them.

## Open from India
The jobs file says what each location line states: yes, maybe, no or not stated. Check the posting
before relying on it.

## Pages that need JavaScript
Off by default. `--render auto` uses `.bin/obscura` (the standard build, not a `-stealth` file) for
pages that came back nearly empty. It runs the site's own JavaScript with no check on which
addresses that code contacts, including services on this computer, so use it only for sites you
trust. It never uses stealth mode.

## Use your own list as well
1. Add one line per company to `companies.csv` (`company,website,careers_url`).
2. Run `python3 knitting_scrape.py` (only engineering jobs are kept; `--roles ""` keeps all).
3. In Knitting, open Discover, import `data/export/jobs-<date>.csv` and `contacts-<date>.csv`,
   review the rows, then save.

Files are named by UTC date and hold what was first seen that day. A later run the same day can
add rows; importing a file again does not duplicate records.

## On a Linux server
    sudo useradd --system knitting
    sudo mkdir -p /opt/knitting/scraper/data
    sudo cp knitting_scrape.py companies.csv links.txt /opt/knitting/scraper/
    sudo chown -R knitting /opt/knitting/scraper/data
    sudo cp knitting-scrape.service knitting-scrape.timer /etc/systemd/system/
    sudo systemctl daemon-reload && sudo systemctl enable --now knitting-scrape.timer
    journalctl -u knitting-scrape          # what each run did

## What it will not do
- No LinkedIn or other sites whose terms forbid fetching, no logins, no stealth mode.
- No guessed addresses. Only careers-type inboxes and shared inboxes (careers, hr, founders, hello, team) and
  addresses shown beside a person's name.
- Imported addresses are unverified, so Knitting will not send to them until you check them.
- It does not send email or write to the CRM.

It does **not** check the approvals on the CRM's Sources screen, because it has no CRM access. `--hn`,
`--remote-boards`, `--yc` and your links are read whatever that screen says. The two share only the list of
sites that are never fetched.

## Backup
`data/backups/` keeps 14 days of the collected data, on the same disk: copy it elsewhere too.
It is not a CRM backup; for that use `deploy/knitting-prod.sh backup`.
