# The motion bench

What a switch costs the page it runs on: frame pacing, DOM growth and JS heap, measured on a fixed
fixture and compared with a committed baseline. It exists so a change to a transition cannot quietly
turn a whole-list slide into a stutter or leave a pane mounted after it lands.

## Run it

From `app-next/`:

```bash
pnpm bench:motion
```

The command builds `bench/motion.html`, serves it, drives Chromium over the DevTools protocol, warms
the page, then records the Hermes ↔ Scout bot switch, the Settings list ↔ Appearance step and the sidebar's
top-level place and Settings changes. It reads
`bench/motion/baseline.json` and fails on a structural regression or a large pacing/heap regression.
The bot switch is driven through the real Roster, not by changing the URL; the Settings step asserts
that the sidebar is still there and that the page snapshots are clipped, so a reverse slide cannot
paint over it.

A first run, or one after an intentional change:

```bash
pnpm bench:motion --write-baseline
```

`--json` prints the whole record; `--no-check` measures without comparing. `--baseline PATH` reads
or writes a baseline other than the committed one, so a before/after pair can live side by side.
The script finds Chromium at `CHROME_PATH` or the usual local paths; set `CHROME_PATH` when it can't.

## What it measures

For each scenario, over both directions:

| Number | What it is |
| --- | --- |
| `p95`, `max`, `dropped` | rAF intervals through the switch; dropped counts frames over 25 ms |
| `nodesBefore → nodesMax → nodesAfter` | DOM elements at rest, at the peak of the slide, and after it lands |
| `cycleGrowth` | DOM growth after eight further switches — a pane, listener or observer left behind |
| `heapGrowth` | JS heap growth over those switches, after a forced GC |

The fixture is `bench/motion.ts`: sixty deterministic threads, fourteen of them today, enough for All
to overflow both the Threads page and the sidebar, plus two bots for the Roster switch. It stubs the
host reads, so no network is in the measurement.

## Reading a failure

The structural checks, bounded node and heap growth and, for Settings and the sidebar's places, the
sidebar staying put, are the hard ones. Frame pacing is a machine comparison and is deliberately loose: p95 may be 50% slower plus
4 ms, and four extra frames over 25 ms are tolerated. A regression on those means the room is gone,
not that a single noisy frame happened. The point is to compare like for like, on one machine, before
and after a change; it is not a phone's frame budget.
