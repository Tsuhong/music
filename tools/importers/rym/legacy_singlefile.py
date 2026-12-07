#!/usr/bin/env python3
"""Extract release metadata and explicit personal ratings from SingleFile HTML."""

from __future__ import annotations

import html
from html.parser import HTMLParser
import json
from pathlib import Path
import re

from .rym_release_parser import parse_page as parse_release

def clean(value: str | None) -> str:
    return re.sub(r"\s+", " ", html.unescape(value or "")).strip()


def first_match(text: str, patterns: list[str], flags: int = re.I | re.S) -> str | None:
    for pattern in patterns:
        match = re.search(pattern, text, flags)
        if match:
            return clean(re.sub(r"<[^>]+>", " ", match.group(1)))
    return None


class PageParser(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.meta: dict[str, str] = {}
        self.links: list[dict[str, str]] = []
        self.images: list[dict[str, str]] = []
        self.jsonld: list[dict] = []
        self._script_type = ""
        self._script: list[str] = []

    def handle_starttag(self, tag, attrs):
        values = dict(attrs)
        if tag == "meta":
            key = values.get("property") or values.get("name")
            if key and values.get("content"):
                self.meta[key.lower()] = values["content"]
        elif tag == "link":
            self.links.append(values)
        elif tag == "img":
            self.images.append(values)
        elif tag == "script":
            self._script_type = values.get("type", "").lower()
            self._script = []

    def handle_data(self, data):
        if self._script_type == "application/ld+json":
            self._script.append(data)

    def handle_endtag(self, tag):
        if tag == "script" and self._script_type == "application/ld+json":
            try:
                value = json.loads("".join(self._script))
                values = value if isinstance(value, list) else [value]
                self.jsonld.extend(x for x in values if isinstance(x, dict))
            except json.JSONDecodeError:
                pass
        if tag == "script":
            self._script_type = ""
            self._script = []


def canonical_url(parser: PageParser, raw: str) -> str | None:
    for link in parser.links:
        if "canonical" in link.get("rel", "").lower() and link.get("href"):
            return link["href"]
    return parser.meta.get("og:url") or first_match(
        raw, [r"https?://rateyourmusic\.com/release/[^\"'<> ]+/?"]
    )


def extract_id(raw: str, url: str | None) -> str | None:
    return first_match(raw, [
        r"(?:album_id|release_id)[\"'\s:=_-]+(\d+)",
        r"/release/view/(\d+)",
        r"(?:rate|catalog|release)[^\n]{0,120}?data-id=[\"'](\d+)",
    ])


def extract_user_rating(raw: str, album_id: str) -> float | int | None:
    """Read the signed-in user's RYM 0.5–5 rating and convert it to app's 1–10 scale."""
    patterns = [
        rf'id=["\']?rating_num_l_{re.escape(album_id)}["\']?[^>]*>\s*([0-5](?:\.5)?)\s*<',
    ]
    value = first_match(raw, patterns)
    if value is None:
        # RYM's star-Nm class stores the number of selected half-stars.
        star = re.search(
            rf'id=["\']?rating_stars_l_{re.escape(album_id)}["\']?[^>]*class=["\'][^"\']*\bstar-(\d{{1,2}})m?\b',
            raw, re.I,
        )
        if star and 1 <= int(star.group(1)) <= 10:
            return int(star.group(1))
        return None
    rating = float(value) * 2
    return int(rating) if rating.is_integer() else rating


def parse_page(path: Path) -> dict:
    raw = path.read_text(encoding="utf-8", errors="replace")
    parser = PageParser()
    parser.feed(raw)
    url = canonical_url(parser, raw)
    details = parse_release(raw, url or "https://rateyourmusic.com/")
    page_ids = details.get("cover_release_ids") or details.get("page_release_ids") or details.get("vote_album_ids") or []
    album_id = page_ids[0] if len(page_ids) == 1 else extract_id(raw, url)
    if not album_id:
        raise ValueError("找不到 RYM release/album ID；请确认保存的是专辑发行页，而非榜单页")
    date = details.get("release_date_raw")
    year_match = re.search(r"\b(\d{4})\b", date or "")
    track_count = details.get("track_count")
    total_duration = details.get("duration_seconds")
    return {
        "id": album_id,
        "title": details["title"],
        "artist": " & ".join(x["name"] for x in details.get("artists", [])),
        "year": int(year_match.group(1)) if year_match else None,
        "releaseDate": date,
        "communityRating": details.get("community_rating"),
        "ratingCount": details.get("rating_count"),
        "releaseType": details.get("release_type"),
        "genres": details.get("primary_genres", []) + details.get("secondary_genres", []),
        "descriptors": details.get("descriptors", []),
        "language": details.get("language_raw"),
        "durationSeconds": total_duration,
        "avgTrackSeconds": round(total_duration / track_count) if total_duration and track_count else None,
        "trackCount": track_count,
        "tracks": [
            {"title": track["title"], "durationSeconds": track["duration_seconds"]}
            for track in details.get("tracks", []) if track.get("title")
        ],
        "ranks": details.get("ranks", []),
        "url": details.get("canonical_url") or url,
        "userRating": extract_user_rating(raw, album_id),
    }
