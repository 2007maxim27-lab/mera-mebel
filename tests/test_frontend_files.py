"""Static smoke checks independent of a browser / network."""
from pathlib import Path
from urllib.parse import urlparse
from bs4 import BeautifulSoup

ROOT = Path(__file__).resolve().parent.parent
HTMLS = sorted(ROOT.glob('*.html'))


def test_pages_have_navigation_and_semantics():
    assert len(HTMLS) >= 5
    for source in HTMLS:
        page = BeautifulSoup(source.read_text(encoding='utf-8'), 'html.parser')
        assert len(page.find_all('h1')) == 1, source.name
        assert page.html.get('lang') == 'ru', source.name
        assert page.select_one('meta[charset]'), source.name
        assert page.select_one('meta[name="viewport"]'), source.name
        assert page.select_one('nav.main-nav'), source.name
        assert page.select_one('a[href="planner.html"]'), source.name
        for image in page.find_all('img'):
            assert image.get('alt'), (source.name, image)


def test_all_local_asset_paths_resolve():
    for source in HTMLS:
        page = BeautifulSoup(source.read_text(encoding='utf-8'), 'html.parser')
        for tag, attr in [('img', 'src'), ('script', 'src'), ('link', 'href')]:
            for node in page.find_all(tag):
                address = node.get(attr)
                if not address or address.startswith(('https:', 'http:', 'mailto:', 'tel:', '#', '/')):
                    continue
                parsed = urlparse(address)
                assert (ROOT / parsed.path).is_file(), (source.name, address)


def test_planner_on_product_and_standalone_page():
    for file, element in [('product.html', 'product-planner'), ('planner.html', 'studio-planner')]:
        doc = BeautifulSoup((ROOT / file).read_text(encoding='utf-8'), 'html.parser')
        assert doc.select_one(f'#{element} [data-plan-board]')
        assert doc.select_one(f'#{element} [data-plan-add]')
        assert doc.select_one(f'#{element} [data-plan-rotate]')
        assert doc.select_one(f'#{element} [data-plan-save]')
        assert doc.select_one('script[src="js/planner.js"]')
