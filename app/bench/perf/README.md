# The perf bench

What the app costs a phone, measured on a fixed fixture (`bench/perf.ts`: one bot, two chats and a code
session with whole turns, and a host that answers from memory). It exists so a change can report what it
did to startup, to opening a chat and to typing, with numbers taken the same way every time, and so
anything a visit leaves behind fails the run.

## Run it

From `app-next/`:

```bash
pnpm bench:perf                    # measure, print beside the baseline, fail on a leak
pnpm bench:perf --write-baseline   # record this run as bench/perf/baseline.json
pnpm bench:perf --baseline PATH    # read or write another baseline, for a before/after pair
pnpm bench:perf --json             # also print the whole record
```

The bench builds `bench/perf.html` and refuses a build that isn't that page. It serves the page and drives
Chromium over the DevTools protocol. If it can't find Chromium, set `CHROME_PATH`.

## What it measures

| Number      | How                                                                                                                                            |
| ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| startup     | 390 px wide, CPU slowed 4x: time from navigation until the thread list is drawn, the script time, and the longest task                         |
| open a chat | the same page: time from a tap on a chat until its last reply is drawn, the script time, and the longest task                                  |
| type        | the same chat: main-thread work and script time per key typed into the composer                                                                |
| chat visits | 1440 px wide, full speed: three chats opened and left 15 times after one warm-up round, then the DOM nodes, event listeners and heap left over |

Only something left behind fails a run: a DOM node or an event listener still there after the visits.
Those are counts, so they don't change between runs. Timings and heap change with the machine and with
whatever else it is doing. They are printed beside the baseline's values and never fail a run. To compare
before and after, take both on the same machine, one right after the other.
