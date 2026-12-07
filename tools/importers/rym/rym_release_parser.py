"""Local release parser from RYMCrawler (f8d6412)."""
import math
import os
from pathlib import Path
import re
import time
from urllib.parse import parse_qs, urljoin, urlsplit

from bs4 import BeautifulSoup

BASE = 'https://rateyourmusic.com'
VERSION = 10


def safe_url(url):
    u = urlsplit(urljoin(BASE, url))
    if u.scheme != 'https' or u.netloc != 'rateyourmusic.com' or not re.fullmatch(r'/release/[^/]+/[^/]+/[^/]+/', u.path):
        raise ValueError('Unsupported RYM release URL: ' + url)
    return u.geturl()


def atomic(path, content):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + '.tmp')
    with tmp.open('w', encoding='utf-8', newline='') as f:
        f.write(content)
        f.flush()
        os.fsync(f.fileno())
    os.replace(tmp, path)


def duration(value):
    value = value or ''
    m = re.fullmatch(r'PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?', value.strip())
    if m and any(m.groups()):
        return sum(int(x or 0) * n for x, n in zip(m.groups(), [3600, 60, 1]))
    if re.fullmatch(r'\d+:\d{2}(?::\d{2})?', value.strip()):
        result = 0
        for part in value.strip().split(':'):
            result = result * 60 + int(part)
        return result
    return None


def parse_page(raw, url):
    # SingleFile omits optional HTML end tags. Use browser-style HTML5
    # tree construction so table cells and microdata keep their scope.
    soup = BeautifulSoup(raw, 'html5lib')
    title = soup.title.get_text(' ', strip=True).lower() if soup.title else ''
    if any(x in title for x in ('just a moment', 'captcha', 'access denied', 'security check', '请稍候', '请稍等', '安全验证')) or soup.select_one('#challenge-form, .g-recaptcha, #cf-challenge-running, #challenge-running, .cf-turnstile'):
        raise ValueError('blocked: challenge page')
    release = soup.select_one('.release_page, [itemtype$="/MusicAlbum"]')
    if release is None:
        heading = ' '.join(node.get_text(' ', strip=True) for node in soup.select('title, h1, h2'))
        if re.search(r'\b404\b|\bnot\s+found\b', heading, re.I):
            raise ValueError('not_found: page not found')
        raise ValueError('schema: missing release container')
    def text(node):
        return node.get_text(' ', strip=True) if node else ''
    def prop(name):
        for node in release.select(f'[itemprop="{name}"]'):
            # A recording, artist or review has its own properties. Do not
            # mistake its name/duration/url for an album-level property.
            ancestors = []
            for parent in node.parents:
                if parent is release:
                    break
                if parent.has_attr('itemscope'):
                    ancestors.append(parent)
            if any(not str(p.get('itemtype', '')).endswith('/AggregateRating') for p in ancestors):
                continue
            return node.get('content') or text(node)
        # SingleFile can relocate metadata into head; accept only a unique
        # value and never treat a recording duration as the album duration.
        if soup.head and name in ('name', 'url', 'ratingValue', 'ratingCount', 'numTracks', 'datePublished', 'image'):
            values = {n.get('content') for n in soup.head.select(f'meta[itemprop="{name}"]') if n.get('content')}
            if len(values) == 1:
                return values.pop()
        return None
    rows = {}
    album_info = []
    for row in soup.select('.album_info tr'):
        th, td = row.find('th'), row.find('td')
        if th and td:
            rows[text(th).rstrip(':').lower()] = td
            cells = row.find_all('td', recursive=False)
            album_info.append({'label': text(th).rstrip(':'),
                               'values': [text(cell) for cell in cells],
                               'links': [{'text': text(a), 'url': urljoin(BASE, a['href'])}
                                         for cell in cells for a in cell.select('a[href]')]})
    artist = rows.get('artist') or rows.get('artists') or release.select_one('[itemprop="byArtist"]')
    artists = []
    for a in artist.select('a[href*="/artist/"]') if artist else []:
        name = text(a)
        # User's preferred credit for Ahmed; retain the full page credit below.
        if text(a.select_one('.subtext')) == '[Ahmed]':
            name = '[Ahmed]'
        elif name == '许嵩 [Xu Song]':
            name = '许嵩'
        item = {'name': name, 'url': urljoin(BASE, a['href'])}
        if item not in artists:
            artists.append(item)
    if not artists and artist:
        for credit in artist.select('.credited_name [itemprop="name"]'):
            name = text(credit)
            item = {'name': name, 'url': None}
            if name and item not in artists:
                artists.append(item)
    def genres(selector):
        return list(dict.fromkeys(text(n) for n in soup.select(selector) if text(n)))
    def number(value, integer=False):
        if value is None:
            return None
        cleaned = re.sub(r'[,\s]', '', value)
        try:
            n = float(cleaned)
            if not math.isfinite(n) or n < 0 or (integer and not n.is_integer()):
                return None
            return int(n) if integer else n
        except ValueError:
            return None
    tracks = []
    tracklist_entries = []
    for li in soup.select('#tracks li'):
        number_node = li.select_one('.tracklist_num')
        track_number = text(number_node)
        container = li.select_one('.tracklist_title')
        name = (container.select_one('[itemprop="name"], .rendered_text') or container) if container else None
        if not name or name.find_parent('li') is not li:
            continue
        length = li.select_one('.tracklist_duration, [itemprop="duration"]')
        visible_length = text(length) if length else ''
        track_duration = duration(length.get('content') or visible_length) if length else None
        # RYM uses PT0M00S as a placeholder when no standalone duration exists.
        if track_duration == 0 and not visible_length:
            track_duration = None
        clean_name = BeautifulSoup(str(name), 'html.parser')
        for noise in clean_name.select('.tracks_lyric_link, .tracklist_duration, meta'):
            noise.decompose()
        entry = {'number': track_number or None, 'title': text(clean_name),
                 'duration_seconds': track_duration}
        tracklist_entries.append(entry)
        # Preserve blank-number sections/subtracks above without inflating track_count.
        if number_node is None or track_number:
            tracks.append({'title': entry['title'], 'duration_seconds': track_duration})
    total_raw = text(soup.select_one('.tracklist_total_length, .tracklist_total'))
    total_match = re.search(r'\b\d+:\d{2}(?::\d{2})?\b', total_raw)
    seconds = next((v for v in (duration(prop('duration')), duration(text(rows.get('length'))), duration(total_match[0]) if total_match else None) if v is not None), None)
    duration_source = 'page' if seconds is not None else None
    if seconds is None and tracks and all(t['duration_seconds'] is not None for t in tracks):
        seconds = sum(t['duration_seconds'] for t in tracks)
        duration_source = 'track_sum'
    canonical = soup.select_one('link[rel="canonical"]')
    og_url = soup.find('meta', property='og:url')
    page_url = canonical.get('href') if canonical else None
    page_url = page_url or prop('url') or (og_url.get('content') if og_url else None) or url
    ranked_raw = text(rows.get('ranked')) or None
    cover_release_ids = set()
    for node in release.select('[class]'):
        for name in node.get('class', []):
            match = re.fullmatch(r'coverart_(\d+)', name)
            if match:
                cover_release_ids.add(match[1])
    vote_album_ids = set()
    current_link_ids = set()
    for link in release.select('a[href]'):
        target = urlsplit(urljoin(BASE, link['href']))
        if target.netloc == 'rateyourmusic.com' and target.path in ('/releases/ac', '/admin/corq/'):
            current_link_ids.update(x for x in parse_qs(target.query).get('album_id', []) if x.isdigit())
        if target.netloc == 'rateyourmusic.com' and target.path in ('/rgenre/set', '/rdescriptor/set'):
            vote_album_ids.update(x for x in parse_qs(target.query).get('album_id', []) if x.isdigit())
    page_ids = cover_release_ids | vote_album_ids | current_link_ids
    ranks = []
    for match in re.finditer(r'#\s*([\d,]+)\s+(?:for\s+(\d{4})\b|(overall)\b)', ranked_raw or '', re.I):
        ranks.append({'position': int(match[1].replace(',', '')),
                      'scope': 'year' if match[2] else 'overall',
                      'year': int(match[2]) if match[2] else None})
    data = {'title': prop('name') or text(soup.select_one('.album_title')), 'artists': artists,
            'page_release_ids': sorted(page_ids),
            'cover_release_ids': sorted(cover_release_ids | current_link_ids),
            'vote_album_ids': sorted(vote_album_ids),
            'cover_url': (soup.find('meta', property='og:image') or {}).get('content') or prop('image'),
            'artist_credit_raw': text(artist), 'release_date_raw': text(rows.get('released')) or prop('datePublished'),
            'release_type': text(rows.get('type')) or None,
            'recorded_raw': text(rows.get('recorded')) or None,
            'ranked_raw': ranked_raw, 'ranks': ranks,
            'language_raw': text(rows.get('language') or rows.get('languages')) or None,
            'album_info': album_info,
            'community_rating': number(prop('ratingValue')), 'rating_count': number(prop('ratingCount'), True),
            'primary_genres': genres('.release_pri_genres a.genre'), 'secondary_genres': genres('.release_sec_genres a.genre'),
            'descriptors': [x.strip() for x in text(soup.select_one('.release_pri_descriptors')).split(',') if x.strip()],
            'duration_seconds': seconds, 'duration_source': duration_source,
            'track_count': number(prop('numTracks'), True) or (len(tracks) if tracks else None),
            'tracks': tracks, 'tracklist_entries': tracklist_entries,
            'canonical_url': safe_url(page_url) if page_url != url else url,
            'parser_version': VERSION, 'parsed_at': time.time()}
    missing = [k for k in ('title', 'artists', 'release_date_raw', 'release_type', 'community_rating', 'rating_count', 'primary_genres', 'descriptors', 'duration_seconds', 'track_count') if data[k] is None or data[k] == '' or data[k] == []]
    if data['community_rating'] is not None and data['community_rating'] > 5:
        missing.append('community_rating_out_of_range')
    required = {'title', 'artists', 'community_rating_out_of_range'}
    data['warnings'] = [('missing_or_invalid:' if k in required else 'missing_optional:') + k for k in missing]
    if tracks and data['track_count'] != len(tracks):
        data['warnings'].append('inconsistent:track_count')
    if tracks and all(t['duration_seconds'] is not None for t in tracks):
        track_sum = sum(t['duration_seconds'] for t in tracks)
        unnumbered_sum = sum(e['duration_seconds'] or 0 for e in tracklist_entries
                             if e['number'] is None)
        if seconds not in (track_sum, track_sum + unnumbered_sum):
            data['warnings'].append('inconsistent:duration_vs_track_sum')
    return data
