"""Tests for wiki_security.py.

Secret-like fixtures are assembled from pieces at runtime so this file
itself never contains a literal that repository secret scanners would flag.
"""
import contextlib
import io
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))

import wiki_security  # noqa: E402

AWS_KEY = "AK" + "IA" + "Q7" * 8
JWT = "ey" + "J" + "hbGciOiJIUzI1NiJ9" + "." + "eyJzdWIiOiIxMjM0NTY3ODkw" + "." + "c2lnbmF0dXJlLXZhbHVl"
PEM = "-----BEGIN " + "RSA PRIVATE KEY-----"
GITHUB_TOKEN = "gh" + "p_" + "a1B2" * 9


def types_found(text: str) -> set:
    return {f["type"] for f in wiki_security.scan_text(text, "page.md")}


class MustFlagTests(unittest.TestCase):
    def test_aws_access_key(self):
        self.assertIn("aws_access_key", types_found(f"key is {AWS_KEY} here"))

    def test_bearer_jwt(self):
        self.assertIn("jwt", types_found(f"Authorization: Bearer {JWT}"))

    def test_private_key_header(self):
        self.assertIn("private_key", types_found(PEM))

    def test_credential_url(self):
        url = "postgres://admin:" + "SuperSecret123" + "@production-db:5432/app"
        self.assertIn("credential_url", types_found(url))

    def test_secret_assignment(self):
        self.assertIn("secret_assignment", types_found("SECRET_KEY=" + "abc123"))

    def test_secret_assignment_with_colon_and_token_like_value(self):
        self.assertIn("secret_assignment", types_found("api_key: " + "9f8e7d6c5b4a"))

    def test_known_token_prefix(self):
        self.assertIn("known_token", types_found(f"token {GITHUB_TOKEN}"))

    def test_email_address(self):
        self.assertIn("email", types_found("Contact jane.doe@" + "acme-corp.com for access"))

    def test_phone_number(self):
        self.assertIn("phone", types_found("Call +1 415-555-0134 for support"))

    def test_numeric_password_is_still_flagged(self):
        self.assertIn("secret_assignment", types_found("DB_PASSWORD=" + "12345678"))

    def test_private_ip_address(self):
        self.assertIn("private_ip", types_found("Internal API at 10.20.30.40:8080"))
        self.assertIn("private_ip", types_found("db host 192.168.1.15"))
        self.assertIn("private_ip", types_found("cache on 172.16.4.2"))

    def test_finding_reports_line_number(self):
        findings = wiki_security.scan_text("line one\nSECRET_KEY=" + "abc123\n", "p.md")
        self.assertEqual(findings[0]["line"], 2)

    def test_finding_never_echoes_full_secret(self):
        findings = wiki_security.scan_text(f"key {AWS_KEY}", "p.md")
        self.assertNotIn(AWS_KEY, findings[0]["match"])


class MustNotFlagTests(unittest.TestCase):
    def assert_clean(self, text: str):
        self.assertEqual(wiki_security.scan_text(text, "page.md"), [], text)

    def test_prose_about_jwt_auth(self):
        self.assert_clean("The application uses JWT authentication for API requests.")

    def test_env_placeholder(self):
        self.assert_clean("DATABASE_URL=${DATABASE_URL}")

    def test_angle_placeholder(self):
        self.assert_clean("API_KEY=<your-api-key>")

    def test_env_lookup(self):
        self.assert_clean("const token = process.env.API_TOKEN")

    def test_prose_credentials_from_env(self):
        self.assert_clean("Database credentials are supplied through environment configuration.")

    def test_password_word_in_prose(self):
        self.assert_clean("Password: must be at least twelve characters long.")

    def test_url_without_credentials(self):
        self.assert_clean("See https://github.com/gitleaks/gitleaks for details.")

    def test_example_domain_email(self):
        self.assert_clean("Use user@example.com in fixtures.")

    def test_iso_date(self):
        self.assert_clean("updated: 2026-12-07")

    def test_masked_value(self):
        self.assert_clean("PASSWORD=********")

    def test_token_limits_are_not_secrets(self):
        self.assert_clean("max_tokens=4096")
        self.assert_clean("token_limit: 8000")
        self.assert_clean("SESSION_TOKEN_TTL=3600")

    def test_public_and_loopback_ips(self):
        self.assert_clean("Binds to 127.0.0.1 and 0.0.0.0; public DNS 8.8.8.8; 172.32.0.1 is public")

    def test_version_numbers(self):
        self.assert_clean("Requires Node 10.2.3 and Python 3.12.7")


class ScanWikiTests(unittest.TestCase):
    def test_scans_every_file_in_tree(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / "architecture").mkdir()
            (root / "index.md").write_text("# Index\n", encoding="utf-8")
            (root / "architecture" / "db.md").write_text("SECRET_KEY=" + "abc123\n", encoding="utf-8")
            report = wiki_security.scan_wiki(root)
        self.assertEqual(report["files_scanned"], 2)
        self.assertEqual(len(report["findings"]), 1)
        self.assertTrue(report["findings"][0]["file"].endswith("db.md"))

    def test_external_scanner_findings_are_merged(self):
        def fake_scanner(_root):
            return [{"file": "x.md", "line": 1, "type": "gitleaks:generic", "match": "abâ€¦"}], []

        with tempfile.TemporaryDirectory() as tmp:
            report = wiki_security.scan_wiki(Path(tmp), external_scanner=fake_scanner)
        self.assertEqual(report["findings"][0]["type"], "gitleaks:generic")

    def test_main_exit_codes(self):
        with tempfile.TemporaryDirectory() as tmp, contextlib.redirect_stdout(io.StringIO()):
            root = Path(tmp)
            (root / "a.md").write_text("clean\n", encoding="utf-8")
            self.assertEqual(wiki_security.main([str(root), "--no-gitleaks"]), 0)
            (root / "b.md").write_text(PEM + "\n", encoding="utf-8")
            self.assertEqual(wiki_security.main([str(root), "--no-gitleaks"]), 1)
            self.assertEqual(wiki_security.main([str(root / "missing"), "--no-gitleaks"]), 2)


if __name__ == "__main__":
    unittest.main()
