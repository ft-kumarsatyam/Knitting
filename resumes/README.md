# Resumes

## Resume ranking

Ranks the resume PDFs in `~/Desktop/Resumes` against one job description. Reads them only.
No resume or personal file belongs in this folder.

    python3 -m venv .venv && .venv/bin/pip install -r requirements.txt     # once
    .venv/bin/python score.py job.txt                         # job title on the first line

Points: required skills 45, preferred 15, shown in work or projects 20, title and years 10,
readable layout 10. It matches a fixed list of skills, so a requirement outside that list is not
seen: read the job yourself. It is not an employer's ATS score.

## Resume builder

Builds one-column, selectable-text A4 PDFs from approved facts only.

    .venv/bin/python build.py                  # every variant
    .venv/bin/python build.py backend          # one variant
    .venv/bin/python -m unittest               # tests

Input: `~/Desktop/Resumes/knitting-profile/facts.json` (`--facts`). Copy the layout of
`facts.example.json`. Output: `~/Desktop/Resumes/knitting-profile/out/` (`--out`), one
`resume-<variant>.pdf` and `resume-<variant>.manifest.json` (fact ids, PDF SHA-256, page count).

- Set `"approved": true` yourself, only after checking the text. Names, contact details, job
  titles and dates are facts too.
- A variant has `name`, optional `headline` and `contact`, and `sections`. An item is a fact id,
  or `{"entry": id, "bullets": [ids]}`. `"style": "line"` drops the bullet.
- Headings: Summary, Skills, Experience, Projects, Education, Certifications, Learning.
- It builds nothing if any fact is unknown or unapproved. Earlier PDFs stay in `out/`, so after
  withdrawing a fact, check the manifests and delete old files.
- It warns above one page, and reads each PDF back to check the words and their order.
- Links are plain text, not clickable. Characters outside Western European text are refused.
