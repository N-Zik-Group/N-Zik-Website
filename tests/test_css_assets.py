"""Check relative and root-relative URLs in the site's stylesheets."""

import os
from pathlib import Path
import re
import unittest
from urllib.parse import unquote, urlsplit


ROOT = Path(__file__).resolve().parents[1]
URL = re.compile(r"""url\(\s*(['"]?)(.*?)\1\s*\)""", re.I)


def local_assets(style, css):
    css = re.sub(r"/\*.*?\*/", "", css, flags=re.S)
    for _, value in URL.findall(css):
        url = urlsplit(value.strip())
        if url.scheme or url.netloc or not url.path:
            continue
        path = unquote(url.path)
        base = ROOT if path.startswith("/") else style.parent
        # Normalize ".." without resolving the spelling Windows found on disk.
        yield Path(os.path.abspath(base / path.lstrip("/")))


def published_file(asset):
    if not asset.is_relative_to(ROOT) or not asset.resolve().is_relative_to(ROOT):
        return False
    parent = ROOT
    for part in asset.relative_to(ROOT).parts:
        if not parent.is_dir() or not any(child.name == part for child in parent.iterdir()):
            return False
        parent /= part
    return parent.is_file()


class CssAssetsTest(unittest.TestCase):
    def test_detects_missing_assets_and_skips_external_urls(self):
        css = """a { background: url('../missing.svg?v=1'), url("/missing.png#icon"),
                 url(data:image/png;base64,abc), url(https://example.org/a.svg), url(#mask) }"""
        self.assertEqual(list(local_assets(ROOT / "css/style.css", css)),
                         [ROOT / "missing.svg", ROOT / "missing.png"])

    def test_asset_paths_match_case_even_on_windows(self):
        css = "url(../images/hero-bg.svg) url(/Images/hero-bg.svg) url(/images/Hero-bg.svg)"
        assets = local_assets(ROOT / "css/style.css", css)
        self.assertEqual([published_file(asset) for asset in assets], [True, False, False])

    def test_local_stylesheet_assets_exist(self):
        styles = list((ROOT / "css").rglob("*.css"))
        self.assertTrue(styles)
        for style in styles:
            for asset in local_assets(style, style.read_text(encoding="utf-8")):
                with self.subTest(style=style.name, asset=asset):
                    self.assertTrue(published_file(asset), asset)
