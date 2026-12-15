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

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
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
        self.assertEqual(self.page.home_controls, [])

    def test_view_links_are_in_main_menu(self):
        routes = {"#accueil", "#associations", "#adoption", "#actualites", "#petition", "#transparence"}
        menu_routes = [attrs["href"] for attrs, in_menu in self.page.route_links if in_menu]
        self.assertEqual(set(menu_routes), routes)
        self.assertEqual(len(menu_routes), len(routes))
        for attrs, in_menu in self.page.route_links:
            if attrs["href"] in routes and not in_menu:
                self.assertEqual(attrs["href"], "#petition")
                self.assertIn("data-go-to-form", attrs)


if __name__ == "__main__":
    unittest.main()
