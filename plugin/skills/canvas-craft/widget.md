# Home-screen widget view

Any canvas may carry an optional **widget view** alongside its full page: an HTML document of its own.
The device that shows it draws it — the app in its lists and previews, and the phone for its home
screen, on its own clock with the app closed — from the widget's HTML and the canvas's data. Tapping
the widget opens the full canvas.

## Tools

- `canvas_widget_write(html, sizes?, default_size?, refresh_minutes?)` — writes the widget document
  (under 128 KB, complete HTML document under the same sandbox rules as the main page).
- `canvas_widget_edit(edits, sizes?, default_size?, refresh_minutes?)` — find-and-replace on the
  widget document.
- `canvas_widget_read()` — reads the current widget draft (or live widget).
- `canvas_widget_remove()` — removes the widget view from the next published version while keeping
  the main page.

## Glanceable surface rules

- **Zero scroll, zero inputs, zero hover.** A home-screen widget is a rendered snapshot: fit cleanly
  inside the viewport (`height: 100vh; overflow: hidden`), never show scrollbars, text fields,
  forms or hover-only states.
- **One focal metric or compact summary.** Lead with the number, status or chart the reader checks
  at a glance; keep secondary context muted and crisp.
- **Follow the theme tokens.** Use `--background`, `--foreground`, `--card`, `--muted-foreground`,
  `--primary`, `--border`, etc. It is drawn in light and in dark.

## Viewports and responsive sizing

The app stamps `data-widget-size` (`"2x2"`, `"4x2"`, or `"4x4"`) on `<html>` before scripts run:

| Size | CSS viewport | Typical layout |
| --- | --- | --- |
| `2x2` | about 170 x 170 | Single KPI, ring, or compact status |
| `4x2` | about 356 x 170 | Wide card: headline metric + sparkline or 2-3 rows |
| `4x4` | about 356 x 356 | Richer breakdown: chart, mini schedule, or checklist |

A home screen gives a widget its launcher's own cell, so the viewport is near these and rarely equal
to them: lay out with percentages, flex and grid rather than fixed pixel sizes.

Adapt density with CSS (`html[data-widget-size="2x2"] ...`) or `document.documentElement.dataset.widgetSize`.

## Live data and `widgetReady()`

While it is drawn, the widget may read:

- `window.canvas.data.list`, `get`, `page`, `count`, `partial`, and `query` (read-only; `put` and
  `remove` are refused).
- `window.canvas.read("usage" | "routines" | "projects" | "sessions", args)` (respecting foreign
  canvas grants).
- `window.canvas.tool.call("<server>.<tool>", args)` for tools already declared on the canvas and
  granted by the user (ungranted tools reject without prompting — render a clean fallback).

When your widget fetches async data or draws a chart, call `window.canvas.widgetReady()` once the
DOM is painted so its picture is taken at once instead of waiting for the idle fallback (10s
ceiling). With the host out of reach only the canvas's own saved data answers, so draw a clean
fallback for anything else.
