"""Refresh the static homepage timeline from the three newest entries in updates.html."""

from datetime import date
from html import escape
from html.parser import HTMLParser
from pathlib import Path
import re
from textwrap import indent


class RecentUpdates(HTMLParser):
    def __init__(self):
        super().__init__()
        self.entries = []
        self.current = None
        self.field = self.field_tag = None

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        classes = attrs.get("class", "").split()
        if "update-entry" in classes:
            self.current = None
            if len(self.entries) < 3:
                self.current = {"id": attrs.get("id"), "date": "", "title": ""}
                self.entries.append(self.current)
        if self.current is not None:
            for field in ("date", "title"):
                if f"update-{field}" in classes:
                    self.field, self.field_tag = field, tag

    def handle_data(self, data):
        if self.field and self.current is not None:
            self.current[self.field] += data

    def handle_endtag(self, tag):
        if tag == self.field_tag:
            self.field = self.field_tag = None


def render(archive):
    parser = RecentUpdates()
    parser.feed(archive)
    parser.close()
    if len(parser.entries) != 3:
        raise ValueError("Expected three recent entries in updates.html")
    items = []
    anchors = set()
    previous = None
    for entry in parser.entries:
        day = date.fromisoformat(entry["date"].strip().replace(".", "-"))
        title = " ".join(entry["title"].split())
        anchor = entry["id"] or ""
        if not re.fullmatch(rf"update-{day}(?:-[a-z0-9-]+)?", anchor) or anchor in anchors:
            raise ValueError(f"Expected a unique update-{day} anchor in updates.html")
        if not title or (previous and day > previous):
            raise ValueError(f"Check the title and chronological order of {anchor} in updates.html")
        anchors.add(anchor)
        badge = '<span class="timeline-badge">最新</span>' if not items else ""
        items.append(f'''<div class="timeline-item">
    <div class="timeline-date"><time datetime="{day}">{day:%Y.%m.%d}</time>{badge}</div>
    <div class="timeline-content"><a href="updates.html#{anchor}">{escape(title)}</a></div>
</div>''')
        previous = day
    return "\n".join(items)


def main():
    root = Path(__file__).resolve().parents[1]
    items = render((root / "updates.html").read_text(encoding="utf-8"))
    index = root / "index.html"
    original = index.read_bytes()
    newline = "\r\n" if b"\r\n" in original else "\n"
    lines = original.decode("utf-8").split(newline)
    start = next(i for i, line in enumerate(lines) if line.strip() == "<!-- RECENT_UPDATES_START -->")
    end = next(i for i, line in enumerate(lines) if line.strip() == "<!-- RECENT_UPDATES_END -->")
    if end <= start:
        raise ValueError("Homepage timeline markers are out of order")
    padding = lines[start][:lines[start].index("<")]
    lines[start + 1:end] = indent(items, padding).splitlines()
    updated = newline.join(lines).encode("utf-8")
    if updated != original:
        index.write_bytes(updated)


if __name__ == "__main__":
    main()
