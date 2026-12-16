import unittest
from html.parser import HTMLParser
from pathlib import Path


class NavigationParser(HTMLParser):
    VOID_TAGS = {
        "area", "base", "br", "col", "embed", "hr", "img", "input",
        "link", "meta", "param", "source", "track", "wbr",
    }

    def __init__(self):
        super().__init__()
        self.stack = []
        self.home_controls = []
        self.route_links = []
        self.logo_images = []

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == "img" and any(
            node == "a" and "site-logo" in item.get("class", "").split()
            for node, item in self.stack
        ):
            self.logo_images.append(attrs)
        if tag in {"a", "button"} and any(
            item.get("data-view") == "accueil" for _, item in self.stack
        ):
            self.home_controls.append((tag, attrs))
        if tag == "a" and attrs.get("href", "").startswith("#"):
            in_menu = any(
                node == "nav" and "main-nav" in item.get("class", "").split()
                for node, item in self.stack
            )
            self.route_links.append((attrs, in_menu))
        if tag not in self.VOID_TAGS:
            self.stack.append((tag, attrs))

    def handle_endtag(self, tag):
        for index in range(len(self.stack) - 1, -1, -1):
            if self.stack[index][0] == tag:
                del self.stack[index:]
                break


class NavigationMarkupTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.page = NavigationParser()
        cls.page.feed((Path(__file__).resolve().parents[1] / "index.html").read_text(encoding="utf-8"))

    def test_home_has_no_navigation_controls(self):
        self.assertEqual(self.page.home_controls, [(
            "a",
            {
                "class": "button button--outline",
                "href": "https://www.tiktok.com/@alerte.chiens.ma",
                "target": "_blank",
                "rel": "noopener noreferrer nofollow",
                "data-external-kind": "tiktok-home",
                "aria-label": "Nous suivre sur TikTok — SOS CHIEN MAROC (nouvelle fenêtre)",
            },
        )])

    def test_logo_links_to_home_with_a_local_image(self):
        logo_links = [
            attrs for attrs, _ in self.page.route_links
            if "site-logo" in attrs.get("class", "").split()
        ]
        self.assertEqual(len(logo_links), 1)
        self.assertEqual(logo_links[0]["href"], "#accueil")
        self.assertEqual(len(self.page.logo_images), 1)
        image = self.page.logo_images[0]
        self.assertEqual(image.get("src"), "./favicon.svg")
        self.assertEqual(image.get("alt"), "SOS Chien Maroc")
        self.assertTrue((Path(__file__).resolve().parents[1] / image["src"]).is_file())

    def test_brand_icon_metadata_uses_the_circular_logo_assets(self):
        repository = Path(__file__).resolve().parents[1]
        html = (repository / "index.html").read_text(encoding="utf-8")
        svg = (repository / "favicon.svg").read_text(encoding="utf-8")
        self.assertIn('<circle cx="32" cy="32" r="27.25"', svg)
        self.assertIn('href="./assets/logo-sos-chien-maroc.jpg"', svg)
        self.assertTrue((repository / "assets/logo-sos-chien-maroc.jpg").is_file())
        self.assertIn('href="./assets/sos-chien-maroc-icon.png" type="image/png" sizes="512x512"', html)
        self.assertIn('href="./assets/apple-touch-icon.png" sizes="180x180"', html)
        self.assertIn('"logo": "https://sos-chien-maroc.fr/assets/sos-chien-maroc-icon.png"', html)
        self.assertTrue((repository / "assets/sos-chien-maroc-icon.png").is_file())
        self.assertTrue((repository / "assets/apple-touch-icon.png").is_file())

    def test_view_links_are_in_main_menu(self):
        routes = {"#accueil", "#associations", "#adoption", "#actualites", "#petition", "#transparence"}
        menu_routes = [attrs["href"] for attrs, in_menu in self.page.route_links if in_menu]
        self.assertEqual(set(menu_routes), routes)
        self.assertEqual(len(menu_routes), len(routes))
        for attrs, in_menu in self.page.route_links:
            if attrs["href"] in routes and not in_menu:
                if attrs["href"] == "#accueil":
                    self.assertIn("site-logo", attrs.get("class", "").split())
                    continue
                self.assertEqual(attrs["href"], "#petition")
                self.assertIn("data-go-to-form", attrs)


if __name__ == "__main__":
    unittest.main()
