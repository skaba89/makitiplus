"""The Chromium install must drop packages.microsoft.com and still launch."""
import importlib.util
from pathlib import Path
import tempfile
import unittest

SPEC = importlib.util.spec_from_file_location(
    "install_playwright_chromium",
    Path(__file__).with_name("install_playwright_chromium.py"),
)
installer = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(installer)


class MicrosoftAptSource(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.apt = Path(self.temp.name)

    def tearDown(self):
        self.temp.cleanup()

    def _write(self, relative: str, body: str) -> None:
        path = self.apt / relative
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(body, encoding="utf-8")

    def test_microsoft_only_list_is_removed(self):
        self._write(
            "sources.list.d/packages-microsoft-prod.list",
            "deb https://packages.microsoft.com/ubuntu/24.04/prod noble main\n",
        )
        self._write(
            "sources.list",
            "deb http://archive.ubuntu.com/ubuntu noble main\n",
        )
        changed = installer.drop_microsoft_apt_sources(self.apt)
        self.assertEqual(len(changed), 1)
        self.assertFalse((self.apt / "sources.list.d/packages-microsoft-prod.list").exists())
        self.assertIn("archive.ubuntu.com", (self.apt / "sources.list").read_text())
        self.assertEqual(installer.microsoft_source_files(self.apt), [])

    def test_microsoft_only_deb822_is_removed(self):
        self._write(
            "sources.list.d/microsoft-prod.sources",
            "Types: deb\n"
            "URIs: https://packages.microsoft.com/ubuntu/24.04/prod\n"
            "Suites: noble\n"
            "Components: main\n",
        )
        installer.drop_microsoft_apt_sources(self.apt)
        self.assertFalse((self.apt / "sources.list.d/microsoft-prod.sources").exists())

    def test_ubuntu_archive_is_kept_when_the_microsoft_line_is_in_the_same_file(self):
        self._write(
            "sources.list",
            "deb http://archive.ubuntu.com/ubuntu noble main\n"
            "deb https://packages.microsoft.com/ubuntu/24.04/prod noble main\n",
        )
        installer.drop_microsoft_apt_sources(self.apt)
        text = (self.apt / "sources.list").read_text()
        self.assertIn("archive.ubuntu.com", text)
        self.assertNotIn("packages.microsoft.com", text)

    def test_deb822_ubuntu_stanza_is_kept_and_microsoft_stanza_is_dropped(self):
        self._write(
            "sources.list.d/ubuntu.sources",
            "Types: deb\n"
            "URIs: http://archive.ubuntu.com/ubuntu\n"
            "Suites: noble\n"
            "Components: main\n"
            "\n"
            "Types: deb\n"
            "URIs: https://packages.microsoft.com/ubuntu/24.04/prod\n"
            "Suites: noble\n"
            "Components: main\n",
        )
        installer.drop_microsoft_apt_sources(self.apt)
        text = (self.apt / "sources.list.d/ubuntu.sources").read_text()
        self.assertIn("archive.ubuntu.com", text)
        self.assertNotIn("packages.microsoft.com", text)

    def test_files_without_the_microsoft_host_stay(self):
        self._write("sources.list", "deb http://archive.ubuntu.com/ubuntu noble main\n")
        self.assertEqual(installer.drop_microsoft_apt_sources(self.apt), [])
        self.assertTrue((self.apt / "sources.list").exists())

    def test_install_script_launches_chromium_and_does_not_hide_failures(self):
        script = Path(__file__).with_name("install_playwright_chromium.py").read_text()
        self.assertIn("chromium.launch", script)
        self.assertIn("about:blank", script)
        self.assertIn('"--with-deps", "chromium"', script)
        self.assertNotIn("continue-on-error", script)
        self.assertNotIn("|| true", script)


class Workflow(unittest.TestCase):
    def test_browser_jobs_call_the_installer_without_hiding_a_failure(self):
        root = Path(__file__).resolve().parent.parent
        ci = (root / ".github/workflows/ci.yml").read_text()
        release = (root / ".github/workflows/release-readiness.yml").read_text()
        self.assertEqual(ci.count("python3 scripts/install_playwright_chromium.py"), 2)
        self.assertEqual(release.count("python3 scripts/install_playwright_chromium.py"), 5)
        pilot = ci[ci.index("  pilot-e2e:"):ci.index("  # Full E2E tests")]
        self.assertIn("python3 scripts/install_playwright_chromium.py", pilot)
        self.assertNotIn("continue-on-error", pilot)
        self.assertNotIn("sudo apt-get update", pilot)


if __name__ == "__main__":
    unittest.main()
