"""The marketplace's own short list: what its shelves named by use hold, and plain words for them.

No source says "start here" or "make something", the MCP Registry has no shelves at all and no
popularity to make one from, and a catalogue's description is written for its maintainers. So Gots
keeps this list, and only this one: each row is a listing one of the sources really has, under the
name and line a reader needs. A skill or plugin the host's own catalogue no longer has is dropped
from its shelf when the shelf is read (``market.py``), so a stale row disappears rather than failing.

``mark`` names the brand whose logo the app draws. It is given here and nowhere else: a name in a
registry proves nothing about who a server speaks for, so a listing that merely calls itself Notion
wears Notion's logo only as a borrowed one, with its publisher named beside it (``market_icons.py``).

Checked against the MCP Registry and Hermes main 764e5cc on 2026-12-23.
"""

from __future__ import annotations

from typing import Any, Dict, List, Tuple


def _row(name: str, does: str, mark: str = "", **more: Any) -> Dict[str, Any]:
    return {"name": name, "does": does, **({"mark": mark} if mark else {}), **more}


# Servers, by the name the registry's own proof of ownership gives them. ``url`` is where the
# registry says each answers, kept so a server the bot already has is recognised with no request.
SERVERS: Dict[str, Dict[str, Any]] = {
    "com.notion/mcp": _row(
        "Notion", "Searches, reads and updates your workspace", "notion", url="https://mcp.notion.com/mcp"
    ),
    "app.linear/linear": _row(
        "Linear", "Finds and manages issues, projects and documents", "linear", url="https://mcp.linear.app/mcp"
    ),
    "net.todoist/mcp": _row(
        "Todoist", "Manages your tasks and projects", "todoist", url="https://ai.todoist.net/mcp"
    ),
    "com.airtable/mcp": _row(
        "Airtable", "Reads and changes bases, tables and records", "airtable", url="https://mcp.airtable.com/mcp"
    ),
    "com.atlassian/atlassian-mcp-server": _row(
        "Atlassian", "Works in Jira, Confluence and Loom", "atlassian", url="https://mcp.atlassian.com/v2/mcp"
    ),
    "com.figma.mcp/mcp": _row(
        "Figma", "Brings design context into the work", "figma", url="https://mcp.figma.com/mcp"
    ),
    "com.canva.mcp/mcp": _row("Canva", "Finds, makes and exports designs", url="https://mcp.canva.com/mcp"),
    "com.zapier/mcp": _row(
        "Zapier", "Runs actions in the apps you connect there", url="https://mcp.zapier.com/api/v1/connect"
    ),
    "io.github.github/github-mcp-server": _row(
        "GitHub",
        "Manages repositories, issues and pull requests",
        "github",
        url="https://api.githubcopilot.com/mcp/",
        # Its own sign-in only takes clients GitHub knows, so it is a token here.
        key="GitHub token",
    ),
    "io.github.getsentry/sentry-mcp": _row(
        "Sentry", "Tracks errors and helps debug them", "sentry", url="https://mcp.sentry.dev/mcp"
    ),
    "com.supabase/mcp": _row(
        "Supabase", "Works with your database and projects", "supabase", url="https://mcp.supabase.com/mcp"
    ),
    "io.github.upstash/context7": _row(
        "Context7", "Looks up current docs for a library", "upstash", url="https://mcp.context7.com/mcp"
    ),
    "com.cloudflare.mcp/mcp": _row(
        "Cloudflare", "Reads Cloudflare’s docs", "cloudflare", url="https://docs.mcp.cloudflare.com/mcp"
    ),
    "com.stripe/mcp": _row(
        "Stripe", "Looks up customers, products and payments", "stripe", url="https://mcp.stripe.com"
    ),
    "com.neon/mcp": _row("Neon", "Works with your Postgres databases", url="https://mcp.neon.tech/mcp"),
    "co.huggingface/hf-mcp-server": _row(
        "Hugging Face", "Finds models, datasets and papers", url="https://huggingface.co/mcp?login"
    ),
    "io.github.microsoft/playwright-mcp": _row("Playwright", "Drives a browser for you"),
    "com.microsoft/microsoft-learn-mcp": _row(
        "Microsoft Learn", "Looks up Microsoft’s docs", url="https://learn.microsoft.com/api/mcp"
    ),
    "ai.exa/exa": _row("Exa", "Searches the web and reads what it finds", url="https://mcp.exa.ai/mcp"),
}

SKILLS: Dict[str, Dict[str, Any]] = {
    "obra/superpowers/brainstorming": _row("Brainstorming", "Finds out what you want before building it"),
    "anthropics/skills/frontend-design": _row(
        "Frontend design", "Gives new UI a deliberate visual direction", "anthropic"
    ),
    "anthropics/skills/pdf": _row("PDF", "Reads, fills, merges and makes PDF files", "anthropic"),
    "vercel-labs/agent-skills/vercel-react-best-practices": _row(
        "React best practices", "Writes React the way Vercel does", "vercel"
    ),
    "vercel-labs/skills/find-skills": _row("Find skills", "Looks for a skill that fits the task at hand", "vercel"),
    "official/creative/excalidraw": _row("Excalidraw", "Draws hand-made looking diagrams", "excalidraw"),
    "official/creative/draw-your-font": _row("Draw your font", "Turns your handwriting into a font"),
    "official/creative/pixel-art": _row("Pixel art", "Turns pictures into pixel art"),
    "official/creative/concept-diagrams": _row(
        "Concept diagrams", "Draws flat, simple pictures that teach an idea"
    ),
    "official/creative/creative-ideation": _row("Creative ideation", "Comes up with ideas by named methods"),
    "official/creative/ai-presenter-video": _row("AI presenter video", "Makes a video with a presenter in it"),
    "official/creative/simple-english": _row("Simple English", "Rewrites text in Simplified Technical English"),
    "official/health/fitness-nutrition": _row("Fitness and nutrition", "Plans workouts, macros and body metrics"),
    "official/productivity/memento-flashcards": _row(
        "Memento flashcards", "Makes cards, then quizzes you when they’re due"
    ),
    "official/productivity/live-dashboard": _row("Live dashboard", "Builds dashboards that update themselves"),
    "official/finance/stocks": _row("Stocks", "Quotes, history and comparisons from Yahoo"),
    "official/security/unbroker": _row("Unbroker", "Takes your details off data-broker sites"),
    "official/social-media/reddit-reading": _row("Reddit reading", "Reads subreddits, threads and searches", "reddit"),
    "official/research/rss-feeds": _row("RSS feeds", "Reads feeds and finds the one behind a page"),
    "official/research/llm-wiki": _row("LLM wiki", "Keeps a linked Markdown knowledge base"),
    "official/research/research-paper-writing": _row(
        "Research paper writing", "Takes an ML paper from design to submission"
    ),
    "official/devops/docker-management": _row(
        "Docker management", "Runs containers, images and Compose stacks", "docker"
    ),
    "official/software-development/python-debugpy": _row(
        "Python debugger", "Steps through Python with pdb and debugpy"
    ),
}

PLUGINS: Dict[str, Dict[str, Any]] = {
    "homeassistant": _row(
        "Home Assistant", "Hears your home’s changes and controls its devices", "homeassistant"
    ),
    "spotify": _row("Spotify", "Plays, queues and searches your music", "spotify"),
    "blender": _row("Blender", "Builds and edits scenes in Blender", "blender"),
    "obsidian": _row("Obsidian", "Works with your vault, Bases and Canvas", "obsidian"),
    "snyk": _row("Snyk", "Scans code, dependencies and images", "snyk"),
    "google-meet": _row("Google Meet", "Joins a call you give it and takes part", "googlemeet"),
    "elevenlabs-music": _row(
        "ElevenLabs Music", "Writes and generates songs from a description", "elevenlabs"
    ),
    "elevenlabs-sound-effects": _row("ElevenLabs Sound Effects", "Makes sounds from a description", "elevenlabs"),
    "hermes-security": _row("Security", "Reviews a repository for holes"),
    "accent-picker": _row("Accent picker", "Retints the desktop app from its status bar"),
    "fish-audio": _row("Fish Audio", "Speaks and listens in 80+ languages"),
    "stream-platform": _row("Stream", "Talks to your bot from a Stream voice ring"),
    "tripo": _row("Tripo3D", "Makes 3D models from words or a picture"),
    "cua-spaces": _row("Cua Spaces", "Runs its tools in a separate computer"),
}

KEPT: Dict[str, Dict[str, Any]] = {
    **{f"mcp:{name}": row for name, row in SERVERS.items()},
    **{f"skill:{name}": row for name, row in SKILLS.items()},
    **{f"plugin:{name}": row for name, row in PLUGINS.items()},
}

COVERS: List[str] = ["plugin:homeassistant", "plugin:spotify", "plugin:blender"]

Shelf = Tuple[str, str, List[str]]

# (id, title, listings). The other shelves are the sources' own: skills.sh's most installed, Hermes's
# skill folders and the plugin catalogue's categories.
DISCOVER: List[Shelf] = [
    (
        "start",
        "Start here",
        [
            "mcp:com.notion/mcp",
            "mcp:app.linear/linear",
            "skill:obra/superpowers/brainstorming",
            "mcp:net.todoist/mcp",
            "plugin:obsidian",
            "mcp:io.github.github/github-mcp-server",
        ],
    ),
    (
        "make",
        "Make something",
        [
            "skill:official/creative/excalidraw",
            "skill:official/creative/draw-your-font",
            "plugin:elevenlabs-music",
            "mcp:com.figma.mcp/mcp",
            "plugin:tripo",
            "skill:official/creative/pixel-art",
        ],
    ),
    (
        "life",
        "Look after yourself",
        [
            "skill:official/health/fitness-nutrition",
            "skill:official/productivity/memento-flashcards",
            "skill:official/finance/stocks",
            "skill:official/security/unbroker",
        ],
    ),
    (
        "build",
        "Build software",
        [
            "mcp:io.github.getsentry/sentry-mcp",
            "skill:vercel-labs/agent-skills/vercel-react-best-practices",
            "mcp:io.github.upstash/context7",
            "plugin:snyk",
            "mcp:com.supabase/mcp",
            "skill:official/software-development/python-debugpy",
        ],
    ),
]

MCP: List[Shelf] = [
    (
        "work",
        "Everyday work",
        [
            "mcp:com.notion/mcp",
            "mcp:app.linear/linear",
            "mcp:net.todoist/mcp",
            "mcp:com.airtable/mcp",
            "mcp:com.atlassian/atlassian-mcp-server",
            "mcp:com.figma.mcp/mcp",
            "mcp:com.canva.mcp/mcp",
            "mcp:com.zapier/mcp",
        ],
    ),
    (
        "code",
        "Build software",
        [
            "mcp:io.github.github/github-mcp-server",
            "mcp:io.github.getsentry/sentry-mcp",
            "mcp:com.supabase/mcp",
            "mcp:io.github.upstash/context7",
            "mcp:com.cloudflare.mcp/mcp",
            "mcp:com.stripe/mcp",
            "mcp:com.neon/mcp",
            "mcp:io.github.microsoft/playwright-mcp",
        ],
    ),
    (
        "find",
        "Look things up",
        [
            "mcp:ai.exa/exa",
            "mcp:co.huggingface/hf-mcp-server",
            "mcp:com.microsoft/microsoft-learn-mcp",
        ],
    ),
    ("inside", "In a Hermes plugin", ["plugin:blender", "plugin:snyk"]),
]
