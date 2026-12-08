#!/usr/bin/env python3
"""Rank your resume PDFs against one job description.

    .venv/bin/python score.py job.txt [--resumes ~/Desktop/Resumes]

The score is our own estimate for comparing your resumes. No employer's system publishes one.
"""
import argparse, re, sys
from pathlib import Path

SKILLS = {  # name: spellings
    "TypeScript": "typescript", "JavaScript": "javascript", "Python": "python", "SQL": "sql", "Go": "golang",
    "Java": "java", "Rust": "rust", "Ruby": "ruby|rails", "React": r"react(?:\.js|js)?", "Next.js": r"next\.?js",
    "Vue": r"vue(?:\.js)?", "Node.js": r"node(?:\.js|js)?", "Express": r"express(?:\.js)?", "NestJS": "nestjs",
    "FastAPI": "fastapi", "Django": "django", "GraphQL": "graphql", "REST APIs": r"rest(?:ful)?(?: apis?)?",
    "PostgreSQL": "postgres(?:ql)?", "MySQL": "mysql", "MongoDB": "mongo(?:db)?", "Redis": "redis",
    "Kafka": "kafka", "ETL": "etl|data pipelines?", "WebSockets": r"web ?sockets?|socket\.io", "WebRTC": "webrtc",
    "AWS": "aws|lambda|ec2", "GCP": "gcp|google cloud", "Azure": "azure", "Docker": "docker",
    "Kubernetes": "kubernetes|k8s", "Terraform": "terraform", "CI/CD": "ci/cd|github actions", "RAG": "rag|retrieval.augmented",
    "LLMs": "llms?|large language models?", "Agents": "agents?|agentic", "LangGraph": "langgraph", "LangChain": "langchain",
    "Evals": "evals?|evaluations?", "PyTorch": "pytorch", "TensorFlow": "tensorflow", "Testing": "pytest|jest|automated testing|tests",
}
PREFERRED = re.compile(r"preferred|nice.to.have|bonus|good to have|plus points?", re.I)
REQUIRED = re.compile(r"requirements?|required|must.have|qualifications|what you.ll need|you have", re.I)
ROLES = ("ai", "full stack", "backend", "front end", "software", "founding", "platform", "data", "senior", "lead")
# Facts that your own sources contradict or have replaced. Remove a line once you have settled it.
STALE = {
    "old Setup Doctor figures (57 tests)": r"57 tests",
    "Rugtree start 2020 (elsewhere 2021)": r"(?:01/2020|jan 2020)",
    "title Technical Manager": r"technical manager",
}


def normal(text):
    return re.sub(r"front[- ]?end", "front end", re.sub(r"full[- ]?stack", "full stack",
           re.sub(r"back[- ]end", "backend", text.lower())))


def skills_in(text):
    return {name for name, pattern in SKILLS.items()
            if re.search(rf"(?<![a-z0-9])(?:{pattern})(?![a-z0-9])", normal(text))}


def read_job(text):
    """Skills under a "nice to have" heading are preferred; all others are required."""
    required, preferred, optional = set(), set(), False
    for line in text.splitlines():
        if len(line) < 60 and PREFERRED.search(line):
            optional = True
        elif len(line) < 60 and REQUIRED.search(line):
            optional = False
        (preferred if optional or PREFERRED.search(line) else required).update(skills_in(line))
    years = re.search(r"(\d+)\s*\+?\s*(?:-\s*\d+\s*)?years", text, re.I)
    title = normal(next((l for l in text.splitlines() if l.strip()), ""))
    return required, preferred - required, int(years.group(1)) if years else None, title


def score(job, text, pages):
    required, preferred, years, title = job
    have = skills_in(text)
    # Shown in work or projects, not only listed under Skills or claimed in the summary.
    start = re.search(r"^\W*(work experience|experience|projects)\W*$", text, re.I | re.M)
    body = text[start.start():] if start else ""
    end = re.search(r"^\W*(?:technical )?skills\W*$", body, re.I | re.M)
    if end:
        body = body[:end.start()] + "".join(re.split(r"(?im)^\W*projects\W*$", body[end.start():])[1:])
    shown = skills_in(body)
    share = lambda found, wanted: len(found & wanted) / len(wanted) if wanted else 1.0
    head = normal(text[:600])
    wanted_roles = [r for r in ROLES if re.search(rf"\b{r}\b", title)]
    fit = sum(bool(re.search(rf"\b{r}\b", head)) for r in wanted_roles) / len(wanted_roles) if wanted_roles else 1.0
    claimed = re.search(r"([\d.]+)\+?\s*years", text)
    enough = not years or bool(claimed and float(claimed.group(1)) >= years)
    sections = sum(bool(re.search(rf"(?im)^\W*(?:work )?{s}\W*$", text)) for s in ("experience", "skills", "education"))
    total = (45 * share(have, required) + 15 * share(have, preferred) + 20 * share(shown, required)
             + 5 * fit + 5 * enough + 7 * sections / 3 + 3 * (pages == 1))
    return round(total), sorted(required - have), sorted((required & have) - shown)


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("job", type=Path, help="text file: job title on the first line, then the description")
    parser.add_argument("--resumes", type=Path, default=Path.home() / "Desktop" / "Resumes")
    args = parser.parse_args()
    import pypdf

    job = read_job(args.job.read_text(encoding="utf-8"))
    if not job[0]:
        sys.exit("No known skills found in the job description, so there is nothing to compare.")
    rows = []
    for path in args.resumes.glob("*.pdf"):
        if "satyam" not in path.name.lower():
            continue
        reader = pypdf.PdfReader(path)
        text = "\n".join(page.extract_text() or "" for page in reader.pages)
        stale = [label for label, pattern in STALE.items() if re.search(pattern, text, re.I)]
        rows.append((bool(stale), *score(job, text, len(reader.pages)), path.name, stale))
    print(f"Required: {', '.join(sorted(job[0]))}\nPreferred: {', '.join(sorted(job[1])) or 'none stated'}\n")
    for old, total, missing, unproven, name, stale in sorted(rows, key=lambda r: (r[0], -r[1], r[4])):
        print(f"{total:>3}  {name}" + ("   [FIX BEFORE SENDING: " + "; ".join(stale) + "]" if old else ""))
        if missing or unproven:
            print(f"     missing: {', '.join(missing) or '-'} | listed but not shown in work: {', '.join(unproven) or '-'}")


if __name__ == "__main__":
    main()
