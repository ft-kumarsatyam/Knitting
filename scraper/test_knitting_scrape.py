import csv, tempfile, unittest
from pathlib import Path
from types import SimpleNamespace

import knitting_scrape as k

CAREERS = """<script type="application/ld+json">{"@type":"JobPosting","title":"Backend Engineer",
"jobLocation":{"address":{"addressLocality":"Pune"}}}</script>
<a href="mailto:careers@acme.test">Apply</a> <a href="mailto:asha@acme.test">Asha Rao</a>
<a href="/contact">Contact</a> privacy@acme.test someone@gmail.com x7@acme.test"""


class Fake:
    def get(self, url, robots=True):
        if url.endswith("/contact"):
            raise k.Refused("not allowed by robots.txt")
        return url, CAREERS


class ScrapeTest(unittest.TestCase):
    def test_collects_only_published_company_addresses_and_exports_once(self):
        jobs, contacts, problems = k.scrape_company(
            Fake(), "Acme", "https://acme.test/careers", "https://acme.test", ["engineer"])
        self.assertEqual({c[0] for c in contacts}, {"careers@acme.test", "asha@acme.test"})
        self.assertEqual(jobs[0][0], "Backend Engineer")
        self.assertTrue(any("robots" in p for p in problems))
        with tempfile.TemporaryDirectory() as tmp:
            db = k.open_db(Path(tmp) / "s.db")
            for _ in range(2):
                k.save(db, "Acme", "https://acme.test", jobs, contacts)
            k.export(db, Path(tmp) / "export")
            k.backup(db, Path(tmp) / "backups")
            files = sorted((Path(tmp) / "export").iterdir())
            self.assertEqual([len(list(csv.reader(f.open()))) for f in files], [3, 2])
            self.assertEqual(len(list((Path(tmp) / "backups").iterdir())), 1)

    def test_refuses_private_and_forbidden_addresses(self):
        for url in ("http://127.0.0.1:2020/", "file:///etc/passwd", "https://www.linkedin.com/in/x"):
            with self.assertRaises(k.Refused):
                k.check_url(url)

    def test_filters_directory_and_rotates(self):
        base = {"status": "Active", "name": "A", "website": "https://a.test", "team_size": 20,
                "regions": ["United States of America", "Remote"], "isHiring": True}
        data = [base, {**base, "website": "https://b.test", "team_size": 200},
                {**base, "website": "https://c.test", "regions": ["India"]},
                {**base, "website": "https://d.test", "isHiring": False}]
        args = SimpleNamespace(size="11-50", country="United States of America", remote_only=True, hiring_only=False)
        found = list(k.yc_companies(data, args))
        self.assertEqual([c["website"] for c in found], ["https://a.test", "https://d.test"])
        with tempfile.TemporaryDirectory() as tmp:
            db = k.open_db(Path(tmp) / "s.db")
            db.execute("INSERT INTO visited VALUES (?,?)", ("https://a.test", k.now().isoformat()))
            self.assertEqual([c["website"] for c in k.next_batch(db, found, 5)], ["https://d.test"])

    def test_reads_hacker_news_posts(self):
        thread = {"children": [
            {"id": 1, "text": 'Acme (YC) | Senior Backend Engineer | REMOTE (US)<p>Mail jo@acme.test or '
                              '<a href="https:&#x2F;&#x2F;acme.test&#x2F;jobs">here</a>. Not bob at acme dot test'},
            {"id": 2, "text": "Bolt | Mechanical Engineer | Onsite<p>CAD work"},
            {"id": 3, "text": "a reply without a header"}]}
        posts = list(k.hn_posts(thread, ["backend"], False))
        self.assertEqual(len(posts), 1)
        company, website, job, contacts = posts[0]
        self.assertEqual((company, website, job[0]), ("Acme", "https://acme.test", "Senior Backend Engineer"))
        self.assertEqual([c[0] for c in contacts], ["jo@acme.test"])

    def test_reads_a_listing_link_without_taking_the_sites_addresses(self):
        pages = {"https://board.test/": '<a href="/jobs/1">x</a> <a href="mailto:careers@board.test">us</a>',
                 "https://board.test/jobs/1": '<script type="application/ld+json">{"@type":"JobPosting",'
                 '"title":"Backend Engineer","hiringOrganization":{"name":"Acme","sameAs":"https://acme.test"}}</script>'}
        fake = SimpleNamespace(get=lambda url, robots=True: (url, pages[url]))
        found, problems = k.scrape_link(fake, "https://board.test/", ["backend"])
        self.assertEqual([(f[0], f[1], len(f[2]), f[3]) for f in found], [("Acme", "https://acme.test", 1, [])])
        self.assertEqual(k.scrape_link(fake, "https://www.ycombinator.com/companies", [])[0], [])

    def test_says_whether_a_role_is_open_from_india(self):
        cases = {"Remote, India": "yes: India", "Anywhere in the US": "no: other country",
                 "Worldwide": "yes: worldwide", "APAC": "maybe: region", "Remote": "not stated"}
        self.assertEqual({c: k.from_india(c) for c in cases}, cases)

    def test_renders_only_pages_that_need_javascript(self):
        self.assertTrue(k.needs_javascript('<div id="root"></div><script>x()</script>'))
        self.assertFalse(k.needs_javascript(CAREERS + "<a href=/a>a</a>" * 5 + " word" * 90))
        self.assertEqual(k.render("/no/such/obscura", "https://acme.test"), "")

    def test_formula_text_is_defused(self):
        self.assertEqual(k.safe("=1+1"), "'=1+1")


if __name__ == "__main__":
    unittest.main()
