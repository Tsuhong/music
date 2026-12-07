"""Read an authorized export and write normalized input rows to stdout."""
import base64
import csv
import json
import sys
from pathlib import Path
import re

from bs4 import BeautifulSoup

from rym.legacy_singlefile import parse_page
from rym.rym_cover_cache import COVER_SELECTOR, import_local_cover


def douban_html(raw):
    page = BeautifulSoup(raw, 'html5lib')
    rows = page.select('.grid-view .item, .list-view .item, .subject-item, .comment-item')
    for item in rows:
        link = item.select_one('.title a[href*="/subject/"], h2 a[href*="/subject/"], a[href*="/subject/"]')
        if not link:
            continue
        href = link['href']
        if href.startswith('/subject/'):
            href = 'https://music.douban.com' + href
        title = link.get('title') or link.get_text(' ', strip=True) or (link.img or {}).get('alt')
        comment = item.select_one('.comment, .short, .comment-content')
        if comment is None:
            marked_date = item.select_one('.info > ul > li > .date')
            if marked_date is not None:
                candidate = marked_date.parent.find_next_sibling()
                if candidate is not None and candidate.name == 'li' and not candidate.get('class'):
                    comment = candidate
        artist = item.select_one('.artist, [data-artist]')
        star = item.select_one('[class*="rating"][class*="-t"]')
        rating_class = ' '.join(star.get('class', [])) if star else ''
        stars = re.search(r'\brating([1-5])-t\b', rating_class)
        # Preserve author-entered line breaks, including in SingleFile exports.
        if comment:
            for br in comment.find_all('br'):
                br.replace_with('\n')
        yield {
            'url': href, 'title': title,
            'artist': (artist.get('data-artist') or artist.get_text(' ', strip=True)) if artist else None,
            'review': comment.get_text() if comment else None,
            'stars': int(stars[1]) if stars else None,
        }


def main():
    sys.stdout.reconfigure(encoding='utf-8')
    kind, filename = sys.argv[1:]
    path = Path(filename)
    if kind == 'rym':
        row = parse_page(path)
        raw = path.read_text(encoding='utf-8', errors='replace')
        image = BeautifulSoup(raw, 'html.parser').select_one(COVER_SELECTOR)
        if image and image.get('src', '').startswith('data:image/'):
            try:
                cover = import_local_cover(path.parent, row['id'], path, raw, None)
                if cover.get('path'):
                    row['coverBase64'] = base64.b64encode((path.parent / cover['path']).read_bytes()).decode('ascii')
            except (OSError, ValueError):
                pass
        rows = [row]
    elif path.suffix.lower() == '.csv':
        with path.open(encoding='utf-8-sig', newline='') as handle:
            rows = list(csv.DictReader(handle))
    else:
        rows = list(douban_html(path.read_text(encoding='utf-8-sig')))
    print(json.dumps(rows, ensure_ascii=False))


if __name__ == '__main__':
    try:
        main()
    except Exception as error:
        sys.exit(str(error))
