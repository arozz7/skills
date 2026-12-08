"""Audit a knowledge wiki's structure: links, index, frontmatter and sources.

Usage:
    python wiki_audit.py [WIKI_DIR] [--project-root DIR] [--stale-days N]

Prints a JSON report. Errors fail the audit (exit 1); warnings do not.
Exit 2 means the wiki folder was not found. Contradictions and duplicate
knowledge need judgement, so the agent checks those itself (see SKILL.md).
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from datetime import date
from pathlib import Path
from typing import Dict, List, Optional, Set
from urllib.parse import unquote

Finding = Dict[str, str]
Frontmatter = Dict[str, object]

CORE_FILES = ("index.md", "log.md")
SPECIAL_PAGES = {"index.md", "log.md", "README.md"}
REQUIRED_FIELDS = ("title", "category", "status", "created", "updated", "confidence")
STATUSES = {"proposed", "active", "deprecated", "superseded", "archived"}
CONFIDENCES = {"verified", "inferred", "unverified"}
NON_FILE_SOURCE_PREFIXES = ("user:", "url:", "external:")

DATE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
FENCED_CODE = re.compile(r"^(```|~~~).*?^\1", re.MULTILINE | re.DOTALL)
INLINE_CODE = re.compile(r"`[^`\n]*`")
LINK = re.compile(r"\[[^\]]*\]\(([^)\s]+)(?:\s+\"[^\"]*\")?\)")
LINE_REF = re.compile(r":\d+(?:-\d+)?$")


def finding(file: str, kind: str, severity: str, detail: str) -> Finding:
    return {"file": file, "type": kind, "severity": severity, "detail": detail}


def parse_frontmatter(text: str) -> Optional[Frontmatter]:
    """Parse the simple YAML subset wiki pages use: scalars and '- item' lists."""
    lines = text.splitlines()
    if not lines or lines[0].strip() != "---":
        return None
    meta: Frontmatter = {}
    last_key = None
    for line in lines[1:]:
        if line.strip() == "---":
            return meta
        stripped = line.strip()
        if stripped.startswith("- ") and last_key is not None:
            current = meta.get(last_key)
            meta[last_key] = (current if isinstance(current, list) else []) + [stripped[2:].strip()]
        elif ":" in line and not line[0].isspace():
            key, value = line.split(":", 1)
            last_key = key.strip()
            meta[last_key] = parse_scalar(value.strip())
    return None


def parse_scalar(value: str) -> object:
    if value.startswith("[") and value.endswith("]"):
        return [item.strip().strip("\"'") for item in value[1:-1].split(",") if item.strip()]
    return value.strip("\"'")


def extract_links(text: str) -> List[str]:
    """Markdown link targets, ignoring anything inside code."""
    without_code = INLINE_CODE.sub("", FENCED_CODE.sub("", text))
    return LINK.findall(without_code)


def is_external(target: str) -> bool:
    return "://" in target or target.startswith(("mailto:", "#"))


def check_links(page: Path, text: str, rel: str, inbound: Dict[Path, Set[Path]]) -> List[Finding]:
    """Report broken links and record inbound links between wiki pages."""
    findings: List[Finding] = []
    for target in extract_links(text):
        if is_external(target):
            continue
        clean = unquote(target.split("#", 1)[0].split("?", 1)[0])
        if not clean:
            continue
        resolved = (page.parent / clean).resolve()
        if not resolved.exists():
            findings.append(finding(rel, "broken_link", "error", target))
        elif resolved != page.resolve():
            inbound.setdefault(resolved, set()).add(page.resolve())
    return findings


def check_frontmatter(meta: Optional[Frontmatter], rel: str, today: date, stale_days: int) -> List[Finding]:
    """Required fields, allowed values, staleness and lifecycle checks."""
    if meta is None:
        return [finding(rel, "missing_frontmatter", "error", "page has no frontmatter block")]
    findings = [finding(rel, "missing_field", "error", field) for field in REQUIRED_FIELDS if field not in meta]
    status, confidence = meta.get("status"), meta.get("confidence")
    if "status" in meta and status not in STATUSES:
        findings.append(finding(rel, "invalid_field", "error", f"status: {status}"))
    if "confidence" in meta and confidence not in CONFIDENCES:
        findings.append(finding(rel, "invalid_field", "error", f"confidence: {confidence}"))
    for field in ("created", "updated"):
        value = meta.get(field)
        if field in meta and not (isinstance(value, str) and DATE.match(value)):
            findings.append(finding(rel, "invalid_field", "error", f"{field}: {value}"))
    updated = meta.get("updated")
    if isinstance(updated, str) and DATE.match(updated):
        age = (today - date.fromisoformat(updated)).days
        if age > stale_days:
            findings.append(finding(rel, "stale_page", "warning", f"updated {age} days ago"))
    if confidence == "unverified":
        findings.append(finding(rel, "unverified_page", "warning", "claims not yet verified"))
    if status == "superseded" and not meta.get("superseded_by"):
        findings.append(finding(rel, "missing_successor", "warning", "superseded page has no superseded_by"))
    return findings


def check_sources(meta: Optional[Frontmatter], rel: str, project_root: Path) -> List[Finding]:
    """Every file path listed in sources must still exist in the project."""
    sources = (meta or {}).get("sources") or []
    if isinstance(sources, str):
        sources = [sources]
    findings: List[Finding] = []
    for source in sources:
        if source.lower().startswith(NON_FILE_SOURCE_PREFIXES) or "://" in source or "*" in source:
            continue
        path_text = LINE_REF.sub("", source.split("#", 1)[0].strip().strip("`"))
        if path_text and not (project_root / path_text).exists():
            findings.append(finding(rel, "missing_source", "error", source))
    return findings


def check_structure(pages: List[Path], wiki: Path, inbound: Dict[Path, Set[Path]]) -> List[Finding]:
    """Orphan pages and pages missing from the index."""
    index = (wiki / "index.md").resolve()
    findings: List[Finding] = []
    for page in pages:
        rel = page.relative_to(wiki).as_posix()
        sources = inbound.get(page.resolve(), set())
        if not sources:
            findings.append(finding(rel, "orphan_page", "error", "no page links here"))
        elif index not in sources:
            findings.append(finding(rel, "not_in_index", "error", "page is not listed in index.md"))
    return findings


def check_duplicate_titles(titles: Dict[str, str]) -> List[Finding]:
    seen: Dict[str, str] = {}
    findings: List[Finding] = []
    for rel, title in titles.items():
        key = title.strip().lower()
        if key in seen:
            findings.append(finding(rel, "duplicate_title", "warning", f"same title as {seen[key]}"))
        else:
            seen[key] = rel
    return findings


def find_project_root(wiki: Path) -> Path:
    """Nearest folder at or above the wiki holding .git (a folder, or a file in worktrees); else the wiki's parent."""
    resolved = wiki.resolve()
    for folder in (resolved, *resolved.parents):
        if (folder / ".git").exists():
            return folder
    return resolved.parent


def audit_wiki(wiki: Path, project_root: Path, today: date, stale_days: int = 180) -> Dict[str, object]:
    findings = [finding(name, "missing_core_file", "error", "required wiki file is missing")
                for name in CORE_FILES if not (wiki / name).exists()]
    inbound: Dict[Path, Set[Path]] = {}
    pages: List[Path] = []
    titles: Dict[str, str] = {}
    for path in sorted(wiki.rglob("*.md")):
        rel = path.relative_to(wiki).as_posix()
        text = path.read_text(encoding="utf-8-sig", errors="replace")  # -sig: Windows tools add a BOM
        findings += check_links(path, text, rel, inbound)
        if rel in SPECIAL_PAGES:
            continue
        pages.append(path)
        meta = parse_frontmatter(text)
        findings += check_frontmatter(meta, rel, today, stale_days)
        findings += check_sources(meta, rel, project_root)
        if meta and isinstance(meta.get("title"), str):
            titles[rel] = meta["title"]
    findings += check_structure(pages, wiki, inbound)
    findings += check_duplicate_titles(titles)
    errors = sum(1 for f in findings if f["severity"] == "error")
    return {"wiki": str(wiki), "project_root": str(project_root), "pages": len(pages), "findings": findings,
            "summary": {"errors": errors, "warnings": len(findings) - errors}}


def exit_code(report: Dict[str, object]) -> int:
    return 1 if report["summary"]["errors"] else 0


def main(argv: Optional[List[str]] = None) -> int:
    parser = argparse.ArgumentParser(description="Audit a knowledge wiki's structure.")
    parser.add_argument("wiki_dir", nargs="?", default="wiki")
    parser.add_argument("--project-root",
                        help="folder that source paths are relative to (default: nearest git root, else wiki's parent)")
    parser.add_argument("--stale-days", type=int, default=180)
    args = parser.parse_args(argv)

    wiki = Path(args.wiki_dir)
    if not wiki.is_dir():
        print(json.dumps({"error": "wiki directory not found", "wiki": str(wiki)}))
        return 2
    project_root = Path(args.project_root) if args.project_root else find_project_root(wiki)
    report = audit_wiki(wiki, project_root, today=date.today(), stale_days=args.stale_days)
    print(json.dumps(report, indent=2, ensure_ascii=False))
    return exit_code(report)


if __name__ == "__main__":
    sys.exit(main())
