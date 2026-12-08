"""Tests for wiki_audit.py, using small fixture wikis in temporary folders."""
import contextlib
import io
import sys
import tempfile
import unittest
from datetime import date
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))

import wiki_audit  # noqa: E402

TODAY = date(2026, 12, 7)


def page(title: str, body: str = "", sources=None, **fields) -> str:
    meta = {
        "title": title,
        "category": "architecture",
        "status": "active",
        "created": "2026-12-01",
        "updated": "2026-12-01",
        "confidence": "verified",
    }
    meta.update(fields)
    lines = ["---"] + [f"{k}: {v}" for k, v in meta.items()]
    if sources is not None:
        lines.append("sources:")
        lines += [f"  - {s}" for s in sources]
    lines += ["---", "", f"# {title}", "", body, ""]
    return "\n".join(lines)


class AuditFixture:
    """Builds a project folder holding src/ and a wiki/ subfolder."""

    def __init__(self, tmp: str):
        self.project = Path(tmp)
        self.wiki = self.project / "wiki"
        (self.wiki / "architecture").mkdir(parents=True)
        (self.project / "src").mkdir()
        (self.project / "src" / "bus.ts").write_text("export {}\n", encoding="utf-8")
        self.write("log.md", "# Log\n")

    def write(self, rel: str, text: str):
        (self.wiki / rel).write_text(text, encoding="utf-8")

    def audit(self):
        return wiki_audit.audit_wiki(self.wiki, self.project, today=TODAY)


def kinds(report, severity=None) -> set:
    return {f["type"] for f in report["findings"] if severity is None or f["severity"] == severity}


class CleanWikiTest(unittest.TestCase):
    def test_clean_wiki_has_no_findings(self):
        with tempfile.TemporaryDirectory() as tmp:
            fx = AuditFixture(tmp)
            fx.write("index.md", "# Index\n- [Events](architecture/events.md)\n")
            fx.write("architecture/events.md", page("Events", "See [index](../index.md).", ["src/bus.ts"]))
            report = fx.audit()
        self.assertEqual(report["findings"], [])
        self.assertEqual(report["pages"], 1)


class ErrorDetectionTests(unittest.TestCase):
    def test_broken_link(self):
        with tempfile.TemporaryDirectory() as tmp:
            fx = AuditFixture(tmp)
            fx.write("index.md", "# Index\n- [Events](architecture/events.md)\n")
            fx.write("architecture/events.md", page("Events", "See [gone](missing.md)."))
            self.assertIn("broken_link", kinds(fx.audit(), "error"))

    def test_links_inside_code_are_ignored(self):
        with tempfile.TemporaryDirectory() as tmp:
            fx = AuditFixture(tmp)
            fx.write("index.md", "# Index\n- [Events](architecture/events.md)\n")
            body = "```markdown\n[example](nowhere.md)\n```\nAnd `[inline](nowhere.md)`."
            fx.write("architecture/events.md", page("Events", body))
            self.assertNotIn("broken_link", kinds(fx.audit()))

    def test_orphan_page(self):
        with tempfile.TemporaryDirectory() as tmp:
            fx = AuditFixture(tmp)
            fx.write("index.md", "# Index\n")
            fx.write("architecture/events.md", page("Events"))
            report = fx.audit()
        self.assertIn("orphan_page", kinds(report, "error"))
        self.assertNotIn("not_in_index", kinds(report))

    def test_not_in_index(self):
        with tempfile.TemporaryDirectory() as tmp:
            fx = AuditFixture(tmp)
            fx.write("index.md", "# Index\n- [A](architecture/a.md)\n")
            fx.write("architecture/a.md", page("A", "See [B](b.md)."))
            fx.write("architecture/b.md", page("B"))
            self.assertIn("not_in_index", kinds(fx.audit(), "error"))

    def test_missing_source_file(self):
        with tempfile.TemporaryDirectory() as tmp:
            fx = AuditFixture(tmp)
            fx.write("index.md", "# Index\n- [Events](architecture/events.md)\n")
            sources = ["src/deleted.ts", "url: https://example.com/doc", "user: explained in review (2026-12-01)"]
            fx.write("architecture/events.md", page("Events", sources=sources))
            report = fx.audit()
        missing = [f for f in report["findings"] if f["type"] == "missing_source"]
        self.assertEqual(len(missing), 1)
        self.assertIn("src/deleted.ts", missing[0]["detail"])

    def test_project_root_defaults_to_git_root_for_nested_wiki(self):
        with tempfile.TemporaryDirectory() as tmp:
            project = Path(tmp)
            (project / ".git").mkdir()
            (project / "src").mkdir()
            (project / "src" / "bus.ts").write_text("export {}\n", encoding="utf-8")
            wiki = project / "docs" / "wiki"
            (wiki / "architecture").mkdir(parents=True)
            (wiki / "log.md").write_text("# Log\n", encoding="utf-8")
            (wiki / "index.md").write_text("# Index\n- [E](architecture/e.md)\n", encoding="utf-8")
            (wiki / "architecture" / "e.md").write_text(page("E", sources=["src/bus.ts"]), encoding="utf-8")
            root = wiki_audit.find_project_root(wiki)
            report = wiki_audit.audit_wiki(wiki, root, today=TODAY)
        self.assertEqual(root.resolve(), project.resolve())
        self.assertEqual(report["findings"], [])
        self.assertEqual(Path(report["project_root"]).resolve(), project.resolve())

    def test_project_root_falls_back_to_wiki_parent(self):
        with tempfile.TemporaryDirectory() as tmp:
            wiki = Path(tmp) / "wiki"
            wiki.mkdir()
            self.assertEqual(wiki_audit.find_project_root(wiki).resolve(), Path(tmp).resolve())

    def test_missing_frontmatter(self):
        with tempfile.TemporaryDirectory() as tmp:
            fx = AuditFixture(tmp)
            fx.write("index.md", "# Index\n- [Events](architecture/events.md)\n")
            fx.write("architecture/events.md", "# Events\n")
            self.assertIn("missing_frontmatter", kinds(fx.audit(), "error"))

    def test_invalid_field_values(self):
        with tempfile.TemporaryDirectory() as tmp:
            fx = AuditFixture(tmp)
            fx.write("index.md", "# Index\n- [Events](architecture/events.md)\n")
            fx.write("architecture/events.md", page("Events", status="done", confidence="sure", updated="last week"))
            report = fx.audit()
        invalid = [f for f in report["findings"] if f["type"] == "invalid_field"]
        self.assertEqual(len(invalid), 3)

    def test_utf8_bom_does_not_hide_frontmatter(self):
        with tempfile.TemporaryDirectory() as tmp:
            fx = AuditFixture(tmp)
            fx.write("index.md", "# Index\n- [Events](architecture/events.md)\n")
            fx.write("architecture/events.md", "﻿" + page("Events"))
            self.assertNotIn("missing_frontmatter", kinds(fx.audit()))

    def test_missing_core_files(self):
        with tempfile.TemporaryDirectory() as tmp:
            fx = AuditFixture(tmp)
            (fx.wiki / "log.md").unlink()
            self.assertIn("missing_core_file", kinds(fx.audit(), "error"))


class WarningTests(unittest.TestCase):
    def test_stale_and_unverified_are_warnings(self):
        with tempfile.TemporaryDirectory() as tmp:
            fx = AuditFixture(tmp)
            fx.write("index.md", "# Index\n- [Events](architecture/events.md)\n")
            fx.write("architecture/events.md", page("Events", updated="2025-01-01", confidence="unverified"))
            report = fx.audit()
        self.assertEqual(kinds(report, "warning"), {"stale_page", "unverified_page"})
        self.assertEqual(wiki_audit.exit_code(report), 0)

    def test_superseded_without_successor(self):
        with tempfile.TemporaryDirectory() as tmp:
            fx = AuditFixture(tmp)
            fx.write("index.md", "# Index\n- [Events](architecture/events.md)\n")
            fx.write("architecture/events.md", page("Events", status="superseded"))
            self.assertIn("missing_successor", kinds(fx.audit(), "warning"))

    def test_duplicate_titles(self):
        with tempfile.TemporaryDirectory() as tmp:
            fx = AuditFixture(tmp)
            fx.write("index.md", "# Index\n- [A](architecture/a.md)\n- [B](architecture/b.md)\n")
            fx.write("architecture/a.md", page("Events"))
            fx.write("architecture/b.md", page("Events"))
            self.assertIn("duplicate_title", kinds(fx.audit(), "warning"))


class MainTests(unittest.TestCase):
    def test_exit_codes(self):
        with tempfile.TemporaryDirectory() as tmp, contextlib.redirect_stdout(io.StringIO()):
            fx = AuditFixture(tmp)
            fx.write("index.md", "# Index\n- [Events](architecture/events.md)\n")
            fx.write("architecture/events.md", page("Events", sources=["src/bus.ts"]))
            self.assertEqual(wiki_audit.main([str(fx.wiki), "--project-root", str(fx.project)]), 0)
            fx.write("architecture/events.md", page("Events", "[x](gone.md)"))
            self.assertEqual(wiki_audit.main([str(fx.wiki), "--project-root", str(fx.project)]), 1)
            self.assertEqual(wiki_audit.main([str(fx.project / "nope")]), 2)


if __name__ == "__main__":
    unittest.main()
