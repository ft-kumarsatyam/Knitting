import hashlib, io, json, tempfile, unittest
from contextlib import redirect_stderr, redirect_stdout
from pathlib import Path

import pypdf

import build as b

HERE = Path(__file__).resolve().parent


def fixture():
    """Made-up facts only."""
    texts = {
        "name": "Test Person", "head": "Pretend Engineer", "mail": "test@example.com", "city": "Nowhere City",
        "sum": "Invented summary with (parentheses), a back\\slash, café and an en – dash.",
        "job": "Widget Tester, Imaginary Co, 1901 – 1902",
        "one": "Counted imaginary widgets " * 8, "two": "Painted a fictional fence.",
        "skill": "Skills: Basket weaving, Juggling",
    }
    return {
        "facts": [{"id": k, "text": v, "approved": True} for k, v in texts.items()],
        "variants": {"demo": {"name": "name", "headline": "head", "contact": ["mail", "city"], "sections": [
            {"heading": "Summary", "style": "line", "items": ["sum"]},
            {"heading": "Experience", "items": [{"entry": "job", "bullets": ["one", "two"]}]},
            {"heading": "Skills", "style": "line", "items": ["skill"]}]}},
    }


class BuildTest(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.dir = Path(folder.name)
        self.facts, self.out = self.dir / "facts.json", self.dir / "out"

    def run_build(self, data, *names):
        self.facts.write_text(json.dumps(data), encoding="utf-8")
        return b.build(self.facts, self.out, names)

    def refused(self, data, message, *names):
        with self.assertRaisesRegex(b.Refused, message):
            self.run_build(data, *names)
        self.assertFalse(self.out.exists())

    def test_reading_order_manifest_and_hash(self):
        manifest, = self.run_build(fixture())
        pdf = (self.out / "resume-demo.pdf").read_bytes()
        self.assertEqual(manifest["sha256"], hashlib.sha256(pdf).hexdigest())
        self.assertEqual(manifest, json.loads((self.out / "resume-demo.manifest.json").read_text()))
        self.assertEqual(manifest["fact_ids"],
                         ["name", "head", "mail", "city", "sum", "job", "one", "two", "skill"])
        self.assertEqual(manifest["pages"], 1)
        text = " ".join(pypdf.PdfReader(io.BytesIO(pdf)).pages[0].extract_text().split())
        order = ["Test Person", "Pretend Engineer", "test@example.com | Nowhere City", "Summary",
                 "(parentheses), a back\\slash, café", "Experience", "Widget Tester", "• Counted",
                 "• Painted", "Skills", "Basket weaving"]
        positions = [text.index(part) for part in order]
        self.assertEqual(positions, sorted(positions))
        self.assertEqual((self.out / "resume-demo.pdf").stat().st_mode & 0o777, 0o600)
        self.assertEqual(self.run_build(fixture()), [manifest])  # same input, same bytes

    def test_refuses_unapproved(self):
        data = fixture()
        data["facts"][-1]["approved"] = False
        self.refused(data, "unapproved fact: skill")

    def test_refuses_unknown(self):
        data = fixture()
        data["variants"]["demo"]["contact"].append("ghost")
        self.refused(data, "unknown fact: ghost")

    def test_one_bad_variant_writes_nothing(self):
        data = fixture()
        data["variants"]["bad"] = {"name": "ghost", "sections": data["variants"]["demo"]["sections"]}
        self.refused(data, "unknown fact")

    def test_approval_must_be_a_real_boolean(self):
        for value in ("true", 1, None):
            data = fixture()
            data["facts"][0]["approved"] = value
            self.refused(data, "true/false")

    def test_refuses_repeated_keys_ids_and_uses(self):
        self.facts.write_text('{"facts":[{"id":"a","text":"x","approved":false,"approved":true}],"variants":{}}')
        with self.assertRaisesRegex(b.Refused, "repeats a key"):
            b.build(self.facts, self.out)
        data = fixture()
        data["facts"].append(dict(data["facts"][0]))
        self.refused(data, "duplicate fact id")
        data = fixture()
        data["variants"]["demo"]["contact"].append("mail")
        self.refused(data, "used twice")

    def test_refuses_free_text_headings_and_unshowable_characters(self):
        data = fixture()
        data["variants"]["demo"]["sections"][0]["heading"] = "Ten years at Nowhere"
        self.refused(data, "heading must be one of")
        data = fixture()
        data["facts"][0]["text"] = "Test 一"
        self.refused(data, "cannot show")

    def test_refuses_output_inside_repository(self):
        self.facts.write_text(json.dumps(fixture()))
        with self.assertRaisesRegex(b.Refused, "inside the repository"):
            b.build(self.facts, HERE / "out")

    def test_warns_above_one_page(self):
        data = fixture()
        for n in range(80):
            data["facts"].append({"id": f"x{n}", "text": f"Invented filler number {n}.", "approved": True})
            data["variants"]["demo"]["sections"][1]["items"].append(f"x{n}")
        self.facts.write_text(json.dumps(data))
        errors = io.StringIO()
        with redirect_stdout(io.StringIO()), redirect_stderr(errors):
            b.main(["--facts", str(self.facts), "--out", str(self.out)])
        self.assertIn("WARNING: demo is 2 pages", errors.getvalue())

    def test_verify_catches_wrong_order(self):
        blocks = [("line", "first"), ("line", "second")]
        with self.assertRaisesRegex(b.Refused, "differs"):
            b.verify(b.pdf_bytes(b.layout(blocks[::-1])), blocks)

    def test_example_is_unapproved_and_otherwise_valid(self):
        facts, variants = b.load(HERE / "facts.example.json")
        self.assertEqual(set(variants), {"ai-engineer", "full-stack", "backend"})
        self.assertFalse(any(f["approved"] for f in facts.values()))
        for name, variant in variants.items():
            with self.assertRaisesRegex(b.Refused, "unapproved"):
                b.compose(facts, variant, name)
            approved = {k: {**f, "approved": True} for k, f in facts.items()}
            blocks, _ = b.compose(approved, variant, name)
            self.assertEqual(b.verify(b.pdf_bytes(b.layout(blocks)), blocks), 1)


if __name__ == "__main__":
    unittest.main()
