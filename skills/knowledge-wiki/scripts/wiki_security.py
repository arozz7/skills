"""Scan a knowledge wiki for secrets and personal data before it is committed.

Usage:
    python wiki_security.py [WIKI_DIR] [--no-gitleaks]

Scans every file under WIKI_DIR (default: wiki), not just the page being
edited, so a secret that slips in through a cross-page update or summary is
still caught. Prints a JSON report. Exit codes: 0 clean, 1 findings, 2 usage
error.

The patterns match secret *values*, not words: a page explaining that the
app "uses JWT authentication" is fine; a page containing a token is not.
No scanner proves a file is safe. Semantic review (SECURITY.md) still applies.
"""
from __future__ import annotations

import argparse
import json
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path
from typing import Callable, Dict, List, Optional, Tuple

Finding = Dict[str, object]
ExternalScanner = Callable[[Path], Tuple[List[Finding], List[str]]]

MAX_FILE_BYTES = 5 * 1024 * 1024

VALUE_PATTERNS: Dict[str, re.Pattern] = {
    "aws_access_key": re.compile(r"\b(?:AKIA|ASIA)[0-9A-Z]{16}\b"),
    "jwt": re.compile(r"\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}"),
    "bearer_token": re.compile(r"(?i)\bbearer\s+[A-Za-z0-9._~+/-]{20,}=*"),
    "private_key": re.compile(r"-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY-----"),
    "known_token": re.compile(
        r"\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{22,}"
        r"|xox[baprs]-[A-Za-z0-9-]{10,}|sk-(?:ant-|proj-)?[A-Za-z0-9_-]{20,}"
        r"|AIza[0-9A-Za-z_-]{35}|glpat-[A-Za-z0-9_-]{20,})"
    ),
    "phone": re.compile(
        r"(?<![\w.-])(?:\+\d{1,3}[\s.-]?)?\(?\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}(?![\w-])"
    ),
    "private_ip": re.compile(
        r"(?<![\d.])(?:10(?:\.\d{1,3}){3}|192\.168(?:\.\d{1,3}){2}"
        r"|172\.(?:1[6-9]|2\d|3[01])(?:\.\d{1,3}){2})(?!\.?\d)"
    ),
}

CREDENTIAL_URL = re.compile(r"\b[a-zA-Z][a-zA-Z0-9+.-]*://([^\s:/@]+):([^\s@/]+)@")

SECRET_ASSIGNMENT = re.compile(
    r"(?i)\b([A-Za-z0-9_.-]*(?:secret|token|passw(?:or)?d|pwd|api[_-]?key|private[_-]?key"
    r"|access[_-]?key|auth[_-]?key)[A-Za-z0-9_]*)\b\s*(=|:)\s*[\"']?([^\s\"'`,;]*)"
)

EMAIL = re.compile(r"\b[A-Za-z0-9._%+-]+@([A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,})\b")
SAFE_EMAIL_DOMAINS = {"example.com", "example.org", "example.net", "localhost"}
SAFE_EMAIL_SUFFIXES = (".example", ".test", ".invalid", ".localhost", "users.noreply.github.com")

PLACEHOLDER_WORDS = {
    "", "string", "str", "number", "int", "bool", "boolean", "null", "none", "nil",
    "undefined", "true", "false", "required", "optional", "changeme", "password",
    "pass", "pwd", "secret", "token", "value", "xxx", "...", "…",
}
PLACEHOLDER_PREFIXES = ("$", "<", "{{", "%", "[", "(", "process.env", "os.environ",
                        "os.getenv", "import.meta.env", "env.", "env(")
PLACEHOLDER_HINTS = ("your", "example", "placeholder", "redacted")
CODE_REFERENCE = re.compile(r"^[A-Za-z_]\w*(?:\.[A-Za-z_]\w*)+$")
# Keys like max_tokens, token_limit or SESSION_TOKEN_TTL hold settings, not secrets.
QUANTITY_KEY_WORDS = ("max", "min", "limit", "ttl", "expir", "timeout", "length", "count", "size", "budget")


def is_placeholder(value: str) -> bool:
    """True when a value is clearly not a real secret (a variable, mask or type name)."""
    lowered = value.lower()
    if lowered in PLACEHOLDER_WORDS or lowered.startswith(PLACEHOLDER_PREFIXES):
        return True
    if set(value) <= set("*xX.-_#"):
        return True
    if any(hint in lowered for hint in PLACEHOLDER_HINTS):
        return True
    return "(" in value or bool(CODE_REFERENCE.match(value))


def looks_like_secret(value: str) -> bool:
    """A value that has a digit or is long enough to be a key, and is not a placeholder."""
    if is_placeholder(value):
        return False
    return (any(c.isdigit() for c in value) and len(value) >= 4) or len(value) >= 12


def redact(match: str) -> str:
    """Show only enough of a match to locate it, never the value itself."""
    return f"{match[:4]}… ({len(match)} chars)"


def is_safe_email_domain(domain: str) -> bool:
    lowered = domain.lower()
    return lowered in SAFE_EMAIL_DOMAINS or lowered.endswith(SAFE_EMAIL_SUFFIXES)


def scan_line(line: str) -> List[Tuple[str, str]]:
    """Return (type, matched_text) pairs for one line."""
    hits: List[Tuple[str, str]] = []
    for name, pattern in VALUE_PATTERNS.items():
        hits += [(name, m.group(0)) for m in pattern.finditer(line)]
    for m in CREDENTIAL_URL.finditer(line):
        if not is_placeholder(m.group(2)):
            hits.append(("credential_url", m.group(0)))
    for m in SECRET_ASSIGNMENT.finditer(line):
        if any(word in m.group(1).lower() for word in QUANTITY_KEY_WORDS):
            continue
        if looks_like_secret(m.group(3)):
            hits.append(("secret_assignment", m.group(0)))
    for m in EMAIL.finditer(line):
        if not is_safe_email_domain(m.group(1)) and not m.group(0).lower().startswith("git@"):
            hits.append(("email", m.group(0)))
    return hits


def scan_text(text: str, file_label: str) -> List[Finding]:
    """Scan text and return findings with redacted matches and 1-based line numbers."""
    findings: List[Finding] = []
    for number, line in enumerate(text.splitlines(), start=1):
        for kind, matched in scan_line(line):
            findings.append({"file": file_label, "line": number, "type": kind, "match": redact(matched)})
    return findings


def read_text_file(path: Path) -> Optional[str]:
    """Return a file's text, or None for binaries and oversized files."""
    try:
        if path.stat().st_size > MAX_FILE_BYTES:
            return None
        data = path.read_bytes()
    except OSError:
        return None
    if b"\x00" in data:
        return None
    return data.decode("utf-8-sig", errors="replace")


def scan_wiki(root: Path, external_scanner: Optional[ExternalScanner] = None) -> Dict[str, object]:
    """Scan every file under root; merge in an external scanner's findings if given."""
    findings: List[Finding] = []
    notes: List[str] = []
    scanned = 0
    for path in sorted(p for p in root.rglob("*") if p.is_file()):
        text = read_text_file(path)
        if text is None:
            notes.append(f"skipped binary or oversized file: {path.relative_to(root).as_posix()}")
            continue
        scanned += 1
        findings += scan_text(text, path.relative_to(root).as_posix())
    if external_scanner is not None:
        extra_findings, extra_notes = external_scanner(root)
        findings += extra_findings
        notes += extra_notes
    return {"wiki": str(root), "files_scanned": scanned, "findings": findings, "notes": notes}


def run_gitleaks(root: Path) -> Tuple[List[Finding], List[str]]:
    """Run gitleaks (v8.19+) over the wiki folder with redaction on."""
    with tempfile.TemporaryDirectory() as tmp:
        report_path = Path(tmp) / "gitleaks.json"
        command = ["gitleaks", "dir", str(root), "--redact", "--no-banner",
                   "--report-format", "json", "--report-path", str(report_path), "--exit-code", "0"]
        result = subprocess.run(command, capture_output=True, text=True, check=False)
        if result.returncode != 0 or not report_path.exists():
            return [], ["gitleaks failed to run; needs v8.19+ (or pass --no-gitleaks)"]
        raw = json.loads(report_path.read_text(encoding="utf-8") or "[]")
    findings = [{"file": item.get("File", ""), "line": item.get("StartLine", 0),
                 "type": f"gitleaks:{item.get('RuleID', 'unknown')}", "match": "REDACTED"}
                for item in raw]
    return findings, ["gitleaks scan included"]


def main(argv: Optional[List[str]] = None) -> int:
    parser = argparse.ArgumentParser(description="Scan a knowledge wiki for secrets and PII.")
    parser.add_argument("wiki_dir", nargs="?", default="wiki")
    parser.add_argument("--no-gitleaks", action="store_true", help="skip gitleaks even if installed")
    args = parser.parse_args(argv)

    root = Path(args.wiki_dir)
    if not root.is_dir():
        print(json.dumps({"error": "wiki directory not found", "wiki": str(root)}))
        return 2

    scanner: Optional[ExternalScanner] = None
    if not args.no_gitleaks and shutil.which("gitleaks"):
        scanner = run_gitleaks
    report = scan_wiki(root, scanner)
    if scanner is None and not args.no_gitleaks:
        report["notes"].append("gitleaks not installed; built-in patterns only")
    print(json.dumps(report, indent=2, ensure_ascii=False))
    return 1 if report["findings"] else 0


if __name__ == "__main__":
    sys.exit(main())
