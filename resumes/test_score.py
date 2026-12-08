import unittest

import score as s

JOB = "Senior Backend Engineer\n5+ years\nRequirements\nPython, PostgreSQL, Kafka\nNice to have\nDocker\n"
RESUME = """Senior Software Engineer with 6 years, backend
Work Experience
Built Python services
Skills
Python, PostgreSQL, Docker
Education
BCA
"""


class ScoreTest(unittest.TestCase):
    def test_splits_required_and_preferred(self):
        required, preferred, years, _ = s.read_job(JOB)
        self.assertEqual((required, preferred, years), ({"Python", "PostgreSQL", "Kafka"}, {"Docker"}, 5))

    def test_reports_missing_and_unproven_skills(self):
        total, missing, unproven = s.score(s.read_job(JOB), RESUME, 1)
        self.assertEqual((missing, unproven), (["Kafka"], ["PostgreSQL"]))
        self.assertTrue(0 < total < 100)

    def test_repeating_a_keyword_earns_nothing(self):
        job = s.read_job(JOB)
        self.assertEqual(s.score(job, RESUME, 1), s.score(job, RESUME.replace("Docker\n", "Docker Python Python\n"), 1))

    def test_java_is_not_javascript(self):
        self.assertEqual(s.skills_in("JavaScript"), {"JavaScript"})


if __name__ == "__main__":
    unittest.main()
