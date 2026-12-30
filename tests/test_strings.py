"""Verify site catalogs and their HTML references."""

from html.parser import HTMLParser
from pathlib import Path
import re
from tempfile import TemporaryDirectory
import unittest

from defusedxml import ElementTree as ET
from defusedxml.common import DTDForbidden


ROOT = Path(__file__).resolve().parents[1]
LOCALIZATION = ROOT / "localization"
CATALOG_LIMIT = 512 * 1024
CATALOGS = {
    "strings_home.xml": ("hero_", "navigation_"),
    "strings_features.xml": ("feature_",),
    "strings_download.xml": ("download_",),
    "strings_footer.xml": ("footer_",),
}


def load_catalog(path):
    with path.open("rb") as source:
        data = source.read(CATALOG_LIMIT + 1)
    if len(data) > CATALOG_LIMIT:
        raise ValueError(f"{path}: catalog exceeds {CATALOG_LIMIT} bytes")
    return ET.fromstring(data.decode("utf-8"), forbid_dtd=True)


class CatalogParserTest(unittest.TestCase):
    def test_rejects_doctypes_malformed_and_oversized_xml(self):
        with TemporaryDirectory() as folder:
            path = Path(folder) / "strings.xml"
            path.write_bytes(b'<!DOCTYPE resources [<!ENTITY text "example">]><resources>&text;</resources>')
            with self.assertRaises(DTDForbidden):
                load_catalog(path)
            path.write_bytes(b"<resources>")
            with self.assertRaises(ET.ParseError):
                load_catalog(path)
            path.write_bytes(b"<resources/>".ljust(CATALOG_LIMIT + 1))
            with self.assertRaisesRegex(ValueError, "exceeds"):
                load_catalog(path)


class TranslationReferences(HTMLParser):
    def __init__(self):
        super().__init__()
        self.in_body = False
        self.keys = set()
        self.locales = []
        self.elements_by_id = {}
        self.fragments = []
        self.videos = []

    def handle_starttag(self, tag, attrs):
        if tag == "body":
            self.in_body = True
        if self.in_body:
            attributes = dict(attrs)
            if "id" in attributes:
                self.elements_by_id[attributes["id"]] = (tag, attributes)
            href = attributes.get("href", "")
            if href.startswith("#") and len(href) > 1:
                self.fragments.append(href[1:])
            if tag == "video":
                self.videos.append(attributes)
            self.keys.update(value for name, value in attrs if name == "name" or name.startswith("data-i18n-"))
            if tag == "button":
                self.locales.extend(value for name, value in attrs if name == "data-locale")

    def handle_endtag(self, tag):
        if tag == "body":
            self.in_body = False


class ProjectBadges(HTMLParser):
    def __init__(self):
        super().__init__()
        self.section = None
        self.group = None
        self.items = {}
        self.links = []
        self.labels = []

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if attrs.get("id") in ("hero", "feature-compatibility", "download"):
            self.section = self.items.setdefault(attrs["id"], [])
        if tag == "div" and attrs.get("class") == "project-badges":
            self.group = []
            self.section.append(self.group)
            if "hidden" not in attrs:
                raise ValueError("Invalid snapshot values would be visible before the page loads")
        elif tag == "a" and self.group is not None:
            self.links.append(attrs["href"])
        elif tag == "span" and self.group is not None:
            if "name" in attrs:
                self.labels.append([attrs["name"], ""])
            if "data-value" in attrs:
                self.group.append(attrs["data-value"])
        elif attrs.get("name") in ("download_get_it_on_github", "download_get_the_desktop_companion_on_github"):
            self.section.append(attrs["name"])
        elif tag == "a" and attrs.get("name", "").endswith("_requirements"):
            self.links.append(attrs["href"])
            self.section.append(attrs["name"])

    def handle_data(self, data):
        if self.group is not None and data.strip():
            self.labels[-1][1] += data.strip()

    def handle_endtag(self, tag):
        if tag == "div":
            self.group = None


class StringResourcesTest(unittest.TestCase):
    def setUp(self):
        self.source_files = sorted((LOCALIZATION / "source").glob("*.xml"))
        self.locales = sorted(path for path in (LOCALIZATION / "translations").iterdir() if path.is_dir())
        self.files = self.source_files + [p for locale in self.locales for p in locale.glob("*.xml")]
        self.source = {entry.attrib["name"]: entry.text for path in self.source_files for entry in load_catalog(path)}
        self.source_keys = set(self.source)

    def test_loader_and_source_catalogs_match(self):
        self.assertEqual({path.name for path in self.source_files}, set(CATALOGS))
        script = (ROOT / "js/multilingual.js").read_text(encoding="utf-8")
        for name in CATALOGS:
            self.assertIn(f'"{name}"', script)

    def test_xml_is_valid_utf8_without_bom(self):
        for path in self.files:
            with self.subTest(locale=path.parent.name):
                with path.open("rb") as source:
                    self.assertNotEqual(source.read(3), b"\xef\xbb\xbf")
                self.assertEqual(load_catalog(path).tag, "resources")

    def test_keys_are_unique_and_known_in_every_locale(self):
        for folder in [LOCALIZATION / "source", *self.locales]:
            with self.subTest(locale=folder.name):
                keys = []
                for path in folder.glob("*.xml"):
                    self.assertIn(path.name, CATALOGS)
                    for entry in load_catalog(path):
                        key = entry.attrib["name"]
                        keys.append(key)
                        self.assertTrue(key.startswith(CATALOGS[path.name]))
                        self.assertEqual(entry.tag, "string")
                        self.assertTrue("".join(entry.itertext()).strip())
                self.assertTrue(keys)
                self.assertEqual(len(keys), len(set(keys)))
                # Partial translations fall back to the English source.
                self.assertFalse(set(keys) - self.source_keys)

    def test_every_html_reference_has_a_resource_and_every_resource_is_used(self):
        references = TranslationReferences()
        references.feed((ROOT / "index.html").read_text(encoding="utf-8"))
        self.assertEqual(references.keys, self.source_keys)

    def test_companion_html_includes_the_same_playback_message_without_javascript(self):
        template = self.source["download_companion_description"]
        self.assertEqual(template.count("{playback}"), 1)
        message = template.replace("{playback}", self.source["download_companion_playback"])
        html = (ROOT / "index.html").read_text(encoding="utf-8")
        paragraphs = re.findall(r'name="download_companion_description"\s+'
                                r'data-i18n-playback="download_companion_playback">([^<]+)</p>', html)
        self.assertEqual([" ".join(p.split()) for p in paragraphs], [message, message])

    def test_project_badges_match_catalogs_and_precede_their_downloads(self):
        page = ProjectBadges()
        page.feed((ROOT / "index.html").read_text(encoding="utf-8"))
        mobile = ["tag", "releaseMinimum", "mainMinimum"]
        desktop = ["platforms", "phone", "audio", "desktopStack"]
        fallbacks = ["download_release_requirements", "download_source_requirements"]
        downloads = [*fallbacks, mobile, "download_get_it_on_github", "download_companion_requirements",
                     desktop, "download_get_the_desktop_companion_on_github"]
        self.assertEqual(page.items["hero"], downloads)
        self.assertEqual(page.items["download"], downloads)
        details = mobile + ["releaseTarget", "releaseMax", "mainTarget", "mainMax", "mobileStack"]
        self.assertEqual(page.items["feature-compatibility"], [*fallbacks, details])
        for key, text in page.labels:
            self.assertEqual(text, self.source[key])
            self.assertNotRegex(text, r"[0-9]")
        self.assertTrue(page.links)
        for link in page.links:
            self.assertTrue(link.startswith("https://github.com/N-Zik-Group/N-Zik"))
            self.assertNotIn("/tag/", link)

    def test_keys_follow_semantic_domains(self):
        for key in self.source_keys:
            with self.subTest(key=key):
                self.assertRegex(key, r"^(hero|navigation|feature|download|footer)_[a-z_]+$")

    def test_selector_matches_all_locale_catalogs(self):
        references = TranslationReferences()
        references.feed((ROOT / "index.html").read_text(encoding="utf-8"))
        locales = {path.name for path in self.locales}
        self.assertEqual(set(references.locales), locales)
        self.assertEqual(len(references.locales), len(locales))
        self.assertEqual(len(locales), 48)

    def test_navigation_triggers_and_fragments(self):
        page = TranslationReferences()
        page.feed((ROOT / "index.html").read_text(encoding="utf-8"))
        self.assertFalse(set(page.fragments) - set(page.elements_by_id))
        for trigger in ("featuresDropdownTrigger", "globe", "langSelect"):
            tag, attrs = page.elements_by_id[trigger]
            self.assertEqual(tag, "button")
            self.assertEqual(attrs["aria-expanded"], "false")
            self.assertIn(attrs["aria-controls"], page.elements_by_id)
        _, features = page.elements_by_id["featuresDropdownTrigger"]
        self.assertEqual(features["aria-labelledby"], "featuresNavText")
        _, features_label = page.elements_by_id["featuresNavText"]
        self.assertEqual(features_label["name"], "navigation_features_label")
        for trigger, current_language in (("globe", "headerLangText"), ("langSelect", "footerLangText")):
            _, attrs = page.elements_by_id[trigger]
            self.assertEqual(attrs["aria-labelledby"].split(), [current_language, "changeLanguageAction"])
            self.assertNotIn("aria-label", attrs)
        _, action = page.elements_by_id["changeLanguageAction"]
        self.assertEqual(action["name"], "navigation_change_language")
        self.assertIn("hidden", action)

    def test_videos_allow_pause_and_campaign_has_an_opaque_origin(self):
        page = TranslationReferences()
        page.feed((ROOT / "index.html").read_text(encoding="utf-8"))
        self.assertTrue(page.videos)
        for attrs in page.videos:
            self.assertIn("controls", attrs)
            self.assertIn("loop", attrs)
            self.assertNotIn("autoplay", attrs)
            self.assertEqual(attrs["preload"], "none")
            self.assertTrue((ROOT / attrs["poster"]).is_file())
        tag, attrs = page.elements_by_id["keep-android-open-banner"]
        self.assertEqual(tag, "iframe")
        sandbox = attrs["sandbox"].split()
        self.assertIn("allow-scripts", sandbox)
        self.assertNotIn("allow-same-origin", sandbox)

    def test_video_names_reference_localized_text(self):
        page = TranslationReferences()
        page.feed((ROOT / "index.html").read_text(encoding="utf-8"))
        names = set()
        for video in page.videos:
            with self.subTest(video=video["src"]):
                if "aria-labelledby" in video:
                    tag, heading = page.elements_by_id[video["aria-labelledby"]]
                    self.assertEqual(tag, "h3")
                    name = heading["name"]
                else:
                    self.assertTrue(video.get("aria-label"))
                    name = video["data-i18n-aria-label"]
                self.assertIn(name, self.source_keys)
                self.assertNotIn(name, names)
                names.add(name)

    def test_resources_are_sorted_within_each_domain(self):
        for path in self.files:
            with self.subTest(locale=path.parent.name):
                keys = [entry.attrib["name"] for entry in load_catalog(path)]
                for domain in ("hero", "navigation", "feature", "download", "footer"):
                    group = [key for key in keys if key.startswith(domain + "_")]
                    self.assertEqual(group, sorted(group))


if __name__ == "__main__":
    unittest.main()
