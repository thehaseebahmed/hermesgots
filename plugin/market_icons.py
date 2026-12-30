"""The picture a marketplace listing wears, found by the host in this order.

1. **Its own.** The MCP spec gives a server ``icons`` (SEP-973, in the spec since 2025-11-25), and the
   MCP Registry's ``server.json`` carries the same field. About four servers in ten fill it in.
2. **The logo of the product it works with**, by the product's name in the listing's: Outlook's for
   "Outlook calendar". Most of those servers are not made by the product's owner, so the row that
   wears one is marked ``logo`` and the app names who publishes it beside its name.
3. **Its publisher's site's icon**, the one a browser or a home screen would show.
4. **Its GitHub owner's picture.**

The logos are read when they are wanted, from Dashboard Icons at one pinned commit, so none is copied
into Gots; a product it doesn't have is asked for its own site's icon.
"""

from __future__ import annotations

import re
import urllib.parse
from html.parser import HTMLParser
from typing import Any, Dict, Iterator, List, Tuple

# github.com/homarr-labs/dashboard-icons (Apache-2.0), read 2026-12-24.
LOGOS = "https://raw.githubusercontent.com/homarr-labs/dashboard-icons/a3b1928ca23eb004d33577c7473474aeb0d58bef/png"

# A product as a listing's name says it, and its picture: a file there, or its own site (with a dot).
_PRODUCTS: Dict[str, str] = {
    "outlook": "microsoft-outlook", "microsoft teams": "microsoft-teams", "ms teams": "microsoft-teams",
    "onedrive": "microsoft-onedrive", "sharepoint": "microsoft-sharepoint", "onenote": "microsoft-onenote",
    "excel": "microsoft-excel", "microsoft word": "microsoft-word", "powerpoint": "microsoft-powerpoint",
    "microsoft to do": "microsoft-to-do", "microsoft todo": "microsoft-to-do", "azure devops": "azure-devops",
    "microsoft 365": "microsoft-365", "office 365": "microsoft-365", "m365": "microsoft-365",
    "azure": "microsoft-azure", "microsoft": "microsoft", "power bi": "powerbi.microsoft.com",
    "gmail": "gmail", "google mail": "gmail", "google calendar": "google-calendar", "gcal": "google-calendar",
    "google drive": "google-drive", "gdrive": "google-drive", "google docs": "google-docs",
    "google sheets": "google-sheets", "google slides": "google-slides", "google maps": "google-maps",
    "google analytics": "google-analytics", "google photos": "google-photos",
    "google contacts": "google-contacts", "google tasks": "google-tasks", "google chat": "google-chat",
    "google meet": "google-meet", "google cloud": "google-cloud", "google": "google",
    "youtube music": "youtube-music", "youtube": "youtube",
    "slack": "slack", "discord": "discord", "telegram": "telegram", "whatsapp": "whatsapp",
    "signal": "signal", "zoom": "zoom", "imessage": "apple", "apple": "apple", "icloud": "icloud",
    "proton mail": "proton-mail", "protonmail": "proton-mail", "fastmail": "fastmail",
    "dropbox": "dropbox", "box": "box", "nextcloud": "nextcloud",
    "notion": "notion", "obsidian": "obsidian", "evernote": "evernote", "todoist": "todoist",
    "linear": "linear", "asana": "asana", "trello": "atlassian-trello", "clickup": "clickup",
    "monday": "monday.com", "jira": "atlassian-jira", "confluence": "atlassian-confluence",
    "atlassian": "atlassian", "bitbucket": "bitbucket", "airtable": "airtable", "miro": "miro",
    "figma": "figma", "canva": "canva", "calendly": "calendly.com", "cal com": "cal-com",
    "salesforce": "salesforce", "hubspot": "www.hubspot.com", "zendesk": "zendesk",
    "intercom": "www.intercom.com", "freshdesk": "www.freshworks.com", "mailchimp": "mailchimp",
    "shopify": "shopify", "woocommerce": "woocommerce", "stripe": "stripe", "paypal": "paypal",
    "quickbooks": "quickbooks.intuit.com", "xero": "www.xero.com", "wise": "wise-moneytransfer", "coinbase": "www.coinbase.com",
    "twilio": "twilio", "sendgrid": "sendgrid", "zapier": "zapier", "n8n": "n8n",
    "github": "github", "gitlab": "gitlab", "sentry": "sentry", "datadog": "datadog", "grafana": "grafana",
    "prometheus": "prometheus", "posthog": "posthog", "pagerduty": "pagerduty", "jenkins": "jenkins",
    "terraform": "terraform", "ansible": "ansible", "docker": "docker", "kubernetes": "kubernetes",
    "k8s": "kubernetes", "aws": "aws", "cloudflare": "cloudflare", "netlify": "netlify", "vercel": "vercel",
    "postgres": "postgres", "postgresql": "postgres", "mongodb": "mongodb", "redis": "redis", "mysql": "mysql",
    "mariadb": "mariadb", "sqlite": "sqlite", "supabase": "supabase", "firebase": "firebase",
    "elasticsearch": "elasticsearch", "clickhouse": "clickhouse", "databricks": "databricks",
    "neo4j": "neo4j", "qdrant": "qdrant", "kafka": "kafka", "rabbitmq": "rabbitmq", "snowflake": "www.snowflake.com",
    "bigquery": "cloud.google.com", "duckdb": "duckdb.org", "pinecone": "www.pinecone.io",
    "algolia": "www.algolia.com", "neon": "neon.com",
    "spotify": "spotify", "apple music": "apple-music", "plex": "plex", "jellyfin": "jellyfin",
    "steam": "steam", "twitch": "twitch", "trakt": "trakt", "home assistant": "home-assistant",
    "homeassistant": "home-assistant", "sonos": "sonos", "strava": "strava", "garmin": "garmin",
    "reddit": "reddit", "linkedin": "linkedin", "instagram": "instagram", "facebook": "facebook",
    "tiktok": "tiktok", "twitter": "twitter", "bluesky": "bluesky", "mastodon": "mastodon",
    "wordpress": "wordpress", "webflow": "webflow", "ghost": "ghost", "medium": "medium",
    "substack": "substack.com", "wikipedia": "wikipedia", "zotero": "zotero", "anki": "anki",
    "amazon": "amazon", "ebay": "ebay", "duckduckgo": "duckduckgo", "brave": "brave", "kagi": "kagi",
    "perplexity": "perplexity", "openai": "openai", "hugging face": "hugging-face", "huggingface": "hugging-face",
    "playwright": "playwright.dev", "puppeteer": "pptr.dev", "selenium": "selenium", "firecrawl": "www.firecrawl.dev",
    "tavily": "www.tavily.com", "exa": "exa.ai", "apify": "apify.com",
}
# Names that are also plain words, so they count only where nothing but the usual filler is beside
# them: "Zoom into logs" is not Zoom.
_WORDS = {"signal", "zoom", "box", "notion", "linear", "monday", "intercom", "wise", "neon", "steam",
          "ghost", "medium", "brave", "excel", "exa", "apple", "sentry", "amazon", "garmin", "miro",
          "anki", "aws", "plex"}
# Outlook is so often a mail skill's name that only these beside it say it is the plain word.
_FORECAST = {"economic", "economy", "market", "markets", "financial", "price", "demand", "industry", "sector",
             "weather", "energy", "world", "global", "stock", "earnings"}
# A maker of many products, so a product of theirs in the same name goes first.
_MAKERS = {"microsoft", "google", "apple", "amazon", "atlassian"}
_FILLER = {"mcp", "server", "servers", "api", "app", "for", "by", "the", "to", "and", "with", "official", "remote",
           "cloud", "connector", "integration", "agent", "tools", "tool", "client", "assistant", "manager",
           "automation", "cli", "emails", "personal", "business",
           "microsoft", "ms", "office", "365", "classic", "mail", "email", "calendar", "inbox", "contacts",
           "search", "docs", "messages", "messenger", "notes", "music", "tasks", "projects", "meetings", "browser",
           "messaging", "chat", "bot", "pro", "lite", "plus", "read", "write", "only", "readonly", "local", "simple"}


def product(name: str) -> str:
    """The picture of the product a listing's name says it works with, or nothing."""
    # What follows "by" is who made it.
    words = re.findall(r"[a-z0-9]+", re.split(r"\sby\s", name.lower())[0])
    maker = ""
    for size in (3, 2, 1):
        for at in range(len(words) - size + 1):
            said = " ".join(words[at:at + size])
            found = _PRODUCTS.get(said)
            if not found or (said in _WORDS and not set(words[:at] + words[at + size:]) <= _FILLER):
                continue
            if said == "outlook" and _FORECAST & set(words):
                continue
            if said not in _MAKERS:
                return found
            maker = maker or found
    return maker


class _Links(HTMLParser):
    """The icons a page names in its head."""

    def __init__(self) -> None:
        super().__init__()
        self.found: List[Tuple[int, str]] = []

    def handle_starttag(self, tag: str, attrs: List[Tuple[str, Any]]) -> None:
        said = {k: v or "" for k, v in attrs}
        rel = said.get("rel", "").lower().split()
        if tag != "link" or not said.get("href"):
            return
        if "apple-touch-icon" in rel or "apple-touch-icon-precomposed" in rel:
            size = 180
        elif "icon" in rel:
            sizes = [int(n) for n in re.findall(r"(\d+)x\d+", said.get("sizes", "").lower())]
            size = 170 if "svg" in said.get("type", "") or said["href"].split("?")[0].endswith(".svg") else max(sizes or [0])
        else:
            return
        self.found.append((size, said["href"]))


# An icon smaller than this is a smudge at the size a row draws it.
SHARP = 48


def named_icons(page: str, url: str) -> List[str]:
    """The addresses of a page's sharp enough icons, the best first."""
    links = _Links()
    links.feed(page[:400_000])
    ranked = sorted((one for one in links.found if one[0] >= SHARP), key=lambda one: -one[0])
    found = [urllib.parse.urljoin(url, href) for _size, href in ranked]
    return [one for one in found if one.startswith("https://")]


def site_icons(url: str) -> Iterator[str]:
    """A site's icons, the best first, with one read of its page."""
    from . import shelf

    try:
        body, _kind = shelf.fetch(url)
        yield from named_icons(body.decode("utf-8", "replace"), url)[:2]
    except shelf.ShelfError:
        pass
    yield urllib.parse.urljoin(url, "/apple-touch-icon.png")


# Pages that hold everyone's projects: their icon says nothing about a listing.
_SHARED = ("github.com", "github.io", "gitlab.com", "npmjs.com", "pypi.org", "vercel.app", "netlify.app",
           "workers.dev", "pages.dev", "railway.app", "onrender.com", "fly.dev", "run.app", "smithery.ai")


def own_site(*addresses: str) -> str:
    """The first of a listing's addresses that is a site of its publisher's own."""
    for url in addresses:
        host = urllib.parse.urlsplit(url).hostname or ""
        if url.startswith("https://") and "." in host and not any(
            host == one or host.endswith("." + one) for one in _SHARED
        ):
            return url
    return ""


def addresses(own: str, logo: str, site: str, owner: str) -> Iterator[str]:
    """Where a listing's picture may be, in the order they are tried. A step asks only when reached."""
    # Only a listing with no icon of its own, or one Gots keeps, is given a logo.
    if logo and "." not in logo:
        yield f"{LOGOS}/{logo}.png"
    elif logo:
        yield from site_icons(f"https://{logo}/")
    if own:
        yield own
    if site:
        yield from site_icons(site)
    if re.match(r"^[A-Za-z0-9-]+$", owner):
        yield f"https://github.com/{owner}.png?size=160"
