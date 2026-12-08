#!/usr/bin/env python3
"""Build one-column, selectable-text resume PDFs from approved facts only.

    .venv/bin/python build.py [variant ...] [--facts FILE] [--out DIR]

With no variant named, every variant in the facts file is built. Nothing is written
unless all of them pass. See facts.example.json for the input format.
"""
import argparse, hashlib, io, json, os, re, sys, tempfile, unicodedata
from pathlib import Path

import pypdf
from pypdf._codecs.core_font_metrics import CORE_FONT_METRICS  # private: pypdf is pinned

HOME = Path.home() / "Desktop" / "Resumes" / "knitting-profile"
REPO = Path(__file__).resolve().parent.parent
TEMPLATE = "one-column-1"
HEADINGS = ("Summary", "Skills", "Experience", "Projects", "Education", "Certifications", "Learning")
WIDTH, HEIGHT, MARGIN = 595.28, 841.89, 48  # A4, in points
FONTS = {"F1": "Helvetica", "F2": "Helvetica-Bold"}
STYLES = {  # font, size, space above
    "name": ("F2", 18, 0), "headline": ("F1", 11, 2), "contact": ("F1", 9.5, 2),
    "heading": ("F2", 11.5, 10), "entry": ("F2", 10, 4), "line": ("F1", 10, 1), "bullet": ("F1", 10, 1),
}
BULLET = "• "


class Refused(Exception):
    pass


def no_duplicate_keys(pairs):
    keys = [k for k, _ in pairs]
    if len(keys) != len(set(keys)):
        raise Refused(f"the facts file repeats a key in one object: {keys}")
    return dict(pairs)


def load(path):
    try:
        data = json.loads(Path(path).read_text(encoding="utf-8"), object_pairs_hook=no_duplicate_keys)
    except (OSError, ValueError) as error:
        raise Refused(f"cannot read the facts file {path}: {error}")
    if not (isinstance(data, dict) and isinstance(data.get("facts"), list)
            and isinstance(data.get("variants"), dict) and data["variants"]):
        raise Refused('the facts file needs a "facts" list and a non-empty "variants" object')
    facts = {}
    for fact in data["facts"]:
        if not (isinstance(fact, dict) and isinstance(fact.get("id"), str) and isinstance(fact.get("text"), str)
                and isinstance(fact.get("approved"), bool)):
            raise Refused(f'every fact needs a string "id", a string "text" and a true/false "approved": {fact!r}')
        if fact["id"] in facts:
            raise Refused(f"duplicate fact id: {fact['id']}")
        facts[fact["id"]] = fact
    return facts, data["variants"]


def check_keys(thing, required, optional, where):
    if not isinstance(thing, dict) or not set(required) <= set(thing) <= set(required) | set(optional):
        raise Refused(f"{where} needs {list(required)} and allows only {list(optional)} besides")


def id_list(value, where):
    if not isinstance(value, list) or not value:
        raise Refused(f"{where} must be a non-empty list")
    return value


def compose(facts, variant, name):
    """Return the resume as (style, text) blocks, and the fact ids used in reading order."""
    used, problems = [], []

    def text(fact_id):
        if not isinstance(fact_id, str):
            raise Refused(f"{name}: expected a fact id, got {fact_id!r}")
        if fact_id in used:
            raise Refused(f"{name}: fact used twice: {fact_id}")
        used.append(fact_id)
        fact = facts.get(fact_id)
        if fact is None:
            problems.append(f"unknown fact: {fact_id}")
            return ""
        if fact["approved"] is not True:
            problems.append(f"unapproved fact: {fact_id}")
            return ""
        clean = " ".join(fact["text"].split())
        try:
            clean.encode("cp1252")
            printable = clean.isprintable()
        except UnicodeEncodeError:
            printable = False
        if not clean or not printable:
            problems.append(f"empty text or a character the PDF font cannot show: {fact_id}")
        return clean

    check_keys(variant, ("name", "sections"), ("headline", "contact"), f"variant {name}")
    blocks = [("name", text(variant["name"]))]
    if "headline" in variant:
        blocks.append(("headline", text(variant["headline"])))
    if "contact" in variant:
        blocks.append(("contact", " | ".join([text(i) for i in id_list(variant["contact"], f"{name}: contact")])))
    for section in id_list(variant["sections"], f"{name}: sections"):
        check_keys(section, ("heading", "items"), ("style",), f"{name}: a section")
        style = section.get("style", "bullet")
        if section["heading"] not in HEADINGS or style not in ("bullet", "line"):
            raise Refused(f"{name}: heading must be one of {list(HEADINGS)}, style bullet or line")
        blocks.append(("heading", section["heading"]))
        for item in id_list(section["items"], f"{name}: {section['heading']}"):
            if isinstance(item, str):
                blocks.append((style, text(item)))
                continue
            check_keys(item, ("entry",), ("bullets",), f"{name}: an entry")
            blocks.append(("entry", text(item["entry"])))
            blocks += [("bullet", text(i)) for i in item.get("bullets", [])]
    if problems:
        raise Refused(f"{name}: refusing to build\n  " + "\n  ".join(problems))
    return blocks, used


def width(value, font, size):
    widths = CORE_FONT_METRICS[FONTS[font]].character_widths
    # An unlisted character counts as a full em, so a line can only wrap early.
    return sum(widths.get(c) or widths.get(unicodedata.normalize("NFD", c)[0], 1000) for c in value) * size / 1000


def wrap(value, font, size, room):
    lines = [""]
    for word in value.split(" "):
        if width(word, font, size) > room:
            raise Refused(f"a word is too long to fit on one line: {word[:60]}")
        longer = f"{lines[-1]} {word}".lstrip()
        if width(longer, font, size) <= room:
            lines[-1] = longer
        else:
            lines.append(word)
    return lines


def layout(blocks):
    """Place lines top to bottom. Returns pages of (x, y, font, size, text)."""
    pages, y = [[]], HEIGHT - MARGIN
    for style, value in blocks:
        font, size, above = STYLES[style]
        leading = size * 1.3
        indent = width(BULLET, font, size) if style == "bullet" else 0
        lines = wrap(value, font, size, WIDTH - 2 * MARGIN - indent)
        # Keep a heading or entry title on the same page as what follows it.
        keep = {"heading": 3, "entry": 2}.get(style, 1)
        if pages[-1]:
            y -= above
            if y - leading * keep < MARGIN:
                pages.append([])
                y = HEIGHT - MARGIN
        for number, line in enumerate(lines):
            if y - leading < MARGIN:
                pages.append([])
                y = HEIGHT - MARGIN
            y -= leading
            if style == "bullet" and number == 0:
                pages[-1].append((MARGIN, y, font, size, BULLET + line))
            else:
                pages[-1].append((MARGIN + indent, y, font, size, line))
    return pages


def pdf_bytes(pages):
    """A plain PDF with the built-in Helvetica fonts. No dates, so equal input gives equal bytes."""
    def literal(value):
        return b"(" + re.sub(rb"([\\()])", rb"\\\1", value.encode("cp1252")) + b")"

    fonts = " ".join(f"/{key} {3 + n} 0 R" for n, key in enumerate(FONTS))
    first = 3 + len(FONTS)
    kids = " ".join(f"{first + 2 * n} 0 R" for n in range(len(pages)))
    objects = [b"<< /Type /Catalog /Pages 2 0 R >>",
               f"<< /Type /Pages /Kids [{kids}] /Count {len(pages)} >>".encode()]
    objects += [f"<< /Type /Font /Subtype /Type1 /BaseFont /{base} /Encoding /WinAnsiEncoding >>".encode()
                for base in FONTS.values()]
    for n, page in enumerate(pages):
        stream = b"".join(f"BT /{font} {size} Tf {x:.2f} {y:.2f} Td ".encode() + literal(value) + b" Tj ET\n"
                          for x, y, font, size, value in page)
        objects.append(f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 {WIDTH} {HEIGHT}] "
                       f"/Resources << /Font << {fonts} >> >> /Contents {first + 2 * n + 1} 0 R >>".encode())
        objects.append(f"<< /Length {len(stream)} >>\nstream\n".encode() + stream + b"endstream")
    out, offsets = bytearray(b"%PDF-1.4\n%\xe2\xe3\xcf\xd3\n"), []
    for number, body in enumerate(objects, 1):
        offsets.append(len(out))
        out += f"{number} 0 obj\n".encode() + body + b"\nendobj\n"
    table = len(out)
    out += f"xref\n0 {len(objects) + 1}\n0000000000 65535 f \n".encode()
    out += "".join(f"{offset:010d} 00000 n \n" for offset in offsets).encode()
    out += f"trailer\n<< /Size {len(objects) + 1} /Root 1 0 R >>\nstartxref\n{table}\n%%EOF\n".encode()
    return bytes(out)


def verify(data, blocks):
    """Read the PDF back and require exactly the composed words, in order. Returns the page count."""
    reader = pypdf.PdfReader(io.BytesIO(data), strict=True)
    found = " ".join(page.extract_text() for page in reader.pages).split()
    wanted = " ".join((BULLET if style == "bullet" else "") + value for style, value in blocks).split()
    if found != wanted:
        at = next((i for i, (a, b) in enumerate(zip(found, wanted)) if a != b), min(len(found), len(wanted)))
        raise Refused(f"text extracted from the PDF differs from the facts at word {at}: "
                      f"expected {wanted[at:at + 5]}, got {found[at:at + 5]}")
    return len(reader.pages)


def write_private(path, data):
    handle, temporary = tempfile.mkstemp(dir=path.parent, prefix=".tmp-")  # created owner-only
    with os.fdopen(handle, "wb") as stream:
        stream.write(data)
    os.replace(temporary, path)


def build(facts_path, out, names=()):
    out = Path(out).expanduser().resolve()
    if out == REPO or REPO in out.parents:
        raise Refused(f"the output folder is inside the repository: {out}")
    facts, variants = load(Path(facts_path).expanduser())
    results = []
    for name in dict.fromkeys(names or variants):
        if name not in variants or not re.fullmatch(r"[a-z0-9][a-z0-9-]*", name):
            raise Refused(f"unknown or badly named variant: {name} (use a-z, 0-9 and hyphens)")
        blocks, used = compose(facts, variants[name], name)
        data = pdf_bytes(layout(blocks))
        results.append((data, {"variant": name, "template": TEMPLATE, "pdf": f"resume-{name}.pdf",
                               "sha256": hashlib.sha256(data).hexdigest(), "pages": verify(data, blocks),
                               "fact_ids": used}))
    out.mkdir(mode=0o700, parents=True, exist_ok=True)
    for data, manifest in results:
        write_private(out / manifest["pdf"], data)
        write_private(out / f"resume-{manifest['variant']}.manifest.json",
                      (json.dumps(manifest, indent=2) + "\n").encode())
    return [manifest for _, manifest in results]


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("variants", nargs="*", help="variant names; default: all of them")
    parser.add_argument("--facts", type=Path, default=HOME / "facts.json")
    parser.add_argument("--out", type=Path, default=HOME / "out")
    args = parser.parse_args(argv)
    try:
        manifests = build(args.facts, args.out, args.variants)
    except Refused as reason:
        sys.exit(f"{reason}\nNothing was written. PDFs from earlier runs, if any, are unchanged.")
    for m in manifests:
        print(f"{args.out / m['pdf']}  pages={m['pages']}  sha256={m['sha256']}")
        if m["pages"] > 1:
            print(f"WARNING: {m['variant']} is {m['pages']} pages. Keep it to one unless two are justified.",
                  file=sys.stderr)


if __name__ == "__main__":
    main()
