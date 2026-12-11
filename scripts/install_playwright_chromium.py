#!/usr/bin/env python3
"""Install Playwright Chromium without the unused Microsoft apt repository.

GitHub-hosted ubuntu-24.04 runners ship https://packages.microsoft.com.
That repository answers HTTP 403, and apt-get update then exits 100 before
Playwright can install Chromium's libraries. Chromium uses the Ubuntu
package set that matches the pinned Playwright release, so the Microsoft
repository is removed before the update. The script then launches Chromium.
An install or launch failure stops the job.
"""

from __future__ import annotations

import os
import re
import subprocess
import sys
from pathlib import Path

MICROSOFT_HOST = "packages.microsoft.com"
UBUNTU_HOSTS = (
    "archive.ubuntu.com",
    "security.ubuntu.com",
    "ec2.archive.ubuntu.com",
    "ports.ubuntu.com",
)
ROOT = Path(__file__).resolve().parent.parent
APT_ROOT = Path("/etc/apt")

LAUNCH_CHROMIUM = """
import { chromium } from "@playwright/test";
const browser = await chromium.launch();
const version = await browser.version();
const page = await browser.newPage();
await page.goto("about:blank");
const ready = await page.evaluate(() => document.readyState);
await browser.close();
if (!version) {
  throw new Error("Chromium launched without a version");
}
if (ready !== "complete") {
  throw new Error("Chromium page did not become ready");
}
console.log("Chromium started: " + version);
"""


def _blank_or_comment(line: str) -> bool:
    stripped = line.strip()
    return not stripped or stripped.startswith("#")


def _mentions_host(text: str, host: str) -> bool:
    return any(host in line and not _blank_or_comment(line) for line in text.splitlines())


def _has_ubuntu_archive(text: str) -> bool:
    return any(_mentions_host(text, host) for host in UBUNTU_HOSTS)


def _source_files(apt_root: Path) -> list[Path]:
    files: list[Path] = []
    sources_list = apt_root / "sources.list"
    if sources_list.is_file():
        files.append(sources_list)
    directory = apt_root / "sources.list.d"
    if directory.is_dir():
        files.extend(sorted(path for path in directory.iterdir() if path.is_file()))
    return files


def _strip_classic(text: str) -> str:
    kept = [
        line
        for line in text.splitlines(keepends=True)
        if MICROSOFT_HOST not in line or _blank_or_comment(line)
    ]
    # Comments that name the host are not fetched, but they must not remain
    # as evidence of a repository that was not removed.
    kept = [line for line in kept if MICROSOFT_HOST not in line]
    return "".join(kept)


def _strip_deb822(text: str) -> str:
    stanzas = re.split(r"\n[ \t]*\n", text)
    kept: list[str] = []
    for stanza in stanzas:
        if not stanza.strip():
            continue
        if _mentions_host(stanza, MICROSOFT_HOST) and not _has_ubuntu_archive(stanza):
            continue
        if _mentions_host(stanza, MICROSOFT_HOST):
            stanza = "".join(
                line
                for line in stanza.splitlines(keepends=True)
                if MICROSOFT_HOST not in line
            )
        if stanza.strip():
            kept.append(stanza.strip("\n"))
    if not kept:
        return ""
    return "\n\n".join(kept) + "\n"


def drop_microsoft_apt_sources(apt_root: Path) -> list[Path]:
    """Remove apt sources that point at packages.microsoft.com.

    A file that also publishes an Ubuntu archive keeps that archive.
    """
    changed: list[Path] = []
    for path in _source_files(apt_root):
        text = path.read_text(encoding="utf-8", errors="replace")
        if not _mentions_host(text, MICROSOFT_HOST) and MICROSOFT_HOST not in text:
            continue
        if _has_ubuntu_archive(text):
            rewritten = _strip_deb822(text) if "URIs:" in text else _strip_classic(text)
            if rewritten.strip():
                path.write_text(rewritten, encoding="utf-8")
            else:
                path.unlink()
        else:
            path.unlink()
        changed.append(path)
    return changed


def microsoft_source_files(apt_root: Path) -> list[Path]:
    return [path for path in _source_files(apt_root) if MICROSOFT_HOST in path.read_text(encoding="utf-8", errors="replace")]


def _run(command: list[str], cwd: Path | None = None) -> None:
    result = subprocess.run(command, cwd=cwd)
    if result.returncode != 0:
        print(f"{command[0]} failed with exit {result.returncode}", file=sys.stderr)
        raise SystemExit(result.returncode)


def _apt_update() -> None:
    result = subprocess.run(["sudo", "apt-get", "update"], capture_output=True, text=True)
    sys.stdout.write(result.stdout)
    sys.stderr.write(result.stderr)
    log = result.stdout + result.stderr
    if result.returncode != 0:
        print(f"apt-get update failed with exit {result.returncode}", file=sys.stderr)
        raise SystemExit(result.returncode)
    if MICROSOFT_HOST in log:
        print("apt-get update still fetched packages.microsoft.com", file=sys.stderr)
        raise SystemExit(100)


def _package_known(name: str) -> bool:
    result = subprocess.run(
        ["apt-cache", "show", name],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    return result.returncode == 0


def _ensure_universe_fonts() -> None:
    if _package_known("fonts-unifont") and _package_known("fonts-freefont-ttf"):
        return
    _run(["sudo", "add-apt-repository", "-y", "universe"])
    _apt_update()


def install_chromium() -> None:
    os.environ["DEBIAN_FRONTEND"] = "noninteractive"
    script = Path(__file__).resolve()
    _run(["sudo", "python3", str(script), "--drop-only", str(APT_ROOT)])
    leftover = microsoft_source_files(APT_ROOT)
    if leftover:
        print("packages.microsoft.com apt source still present", file=sys.stderr)
        for path in leftover:
            print(path, file=sys.stderr)
        raise SystemExit(1)
    _apt_update()
    _ensure_universe_fonts()
    # --with-deps installs the Ubuntu libraries for this Playwright version.
    _run(["npx", "playwright", "install", "--with-deps", "chromium"], cwd=ROOT)
    _run(["node", "--input-type=module", "-e", LAUNCH_CHROMIUM], cwd=ROOT)


def main() -> None:
    if sys.argv[1:3] and sys.argv[1] == "--drop-only":
        if len(sys.argv) != 3:
            raise SystemExit("usage: --drop-only APT_ROOT")
        apt_root = Path(sys.argv[2])
        changed = drop_microsoft_apt_sources(apt_root)
        if changed:
            for path in changed:
                print(f"removed packages.microsoft.com apt source: {path}")
        else:
            print("No packages.microsoft.com apt source")
        leftover = microsoft_source_files(apt_root)
        if leftover:
            print("packages.microsoft.com apt source still present", file=sys.stderr)
            for path in leftover:
                print(path, file=sys.stderr)
            raise SystemExit(1)
        return
    install_chromium()


if __name__ == "__main__":
    main()
