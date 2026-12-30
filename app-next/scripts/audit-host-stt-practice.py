#!/usr/bin/env python3
"""Measure Host STT practice in a running Storybook and save screenshots.

Usage: python3 scripts/audit-host-stt-practice.py --base http://127.0.0.1:6006 \
    --chromium /tmp/chromium --out /tmp/host-stt-practice-audit
Requires Python Playwright and an installed headless Chromium. No real recording
or provider is used: the interactive stories simulate it with actual UI controls.
"""
import argparse
import json
import re
from pathlib import Path
from urllib.parse import urlencode

from playwright.sync_api import sync_playwright

SIZES = [(360, 740), (390, 844), (768, 1024), (1024, 768),
         (1280, 800), (1536, 960)]
TARGETS = {"mic": "host-stt-mic", "listening": "host-stt-stop",
           "live": "host-stt-stop", "processing": None,
           "heard": "host-stt-text", "failed": "host-stt-retry"}
AUDIT = """(anchor) => {
  const box = el => el?.getBoundingClientRect().toJSON() ?? null;
  const tip = document.querySelector('[data-host-stt-tip]');
  const card = document.querySelector('[data-setup-anchor="host-stt-draft"]');
  const target = anchor && document.querySelector('[data-setup-anchor="' + anchor + '"]');
  const overlay = document.querySelector('[data-host-stt-spotlight]');
  const hole = overlay?.querySelector('rect[stroke="currentColor"]');
  const edge = hole && {
    x: Number(hole.getAttribute('x')) + overlay.getBoundingClientRect().left,
    y: Number(hole.getAttribute('y')) + overlay.getBoundingClientRect().top,
    width: Number(hole.getAttribute('width')),
    height: Number(hole.getAttribute('height')),
  };
  const rect = box(target);
  const hit = target && document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
  const bodyId = tip?.querySelector('p')?.id;
  const described = [...document.querySelectorAll('[data-setup-anchor][aria-describedby]')]
    .filter(el => el.getAttribute('aria-describedby').split(' ').includes(bodyId))
    .map(el => el.getAttribute('data-setup-anchor'));
  const actions = [...tip.querySelectorAll('button:not([aria-label="Exit setup guide"])')]
    .map(button => {
      const css = getComputedStyle(button);
      const text = document.createRange();
      text.selectNodeContents(button);
      return {
        label: button.textContent.trim(), box: box(button), text: text.getBoundingClientRect().toJSON(),
        paddingLeft: parseFloat(css.paddingLeft), paddingRight: parseFloat(css.paddingRight),
        primary: button.classList.contains('bg-primary'), button: button.dataset.slot === 'button',
      };
    });
  const vw = window.visualViewport;
  return {
    card: box(card), tip: box(tip), target: rect, hole: edge,
    viewport: {x: vw?.offsetLeft || 0, y: vw?.offsetTop || 0,
               width: vw?.width || innerWidth, height: vw?.height || innerHeight},
    scrollHeight: tip.scrollHeight, clientHeight: tip.clientHeight,
    scrollWidth: tip.scrollWidth, clientWidth: tip.clientWidth,
    mode: document.documentElement.classList.contains('dark') ? 'dark' : 'light',
    overlayPointer: overlay && getComputedStyle(overlay).pointerEvents,
    targetHit: target ? !!hit && target.contains(hit) : null,
    described, actions,
    duplicateTarget: anchor ? document.querySelectorAll('[data-setup-anchor="' + anchor + '"]').length : 0,
    dune: !!document.querySelector('[data-slot="local-dictation"]'),
    stopDisabled: !!document.querySelector('[data-setup-anchor="host-stt-stop"]')?.disabled,
    batchClock: document.querySelector('[data-slot="voice-bar"] .tabular-nums')?.textContent,
    meter: [...document.querySelectorAll('[data-slot="voice-bar"] [aria-live="polite"] > span')]
      .map(el => el.getBoundingClientRect().height),
  };
}"""


def measure(page, state, mode):
    page.locator('[data-host-stt-tip]').wait_for(state="visible")
    page.evaluate("document.fonts.ready")
    page.wait_for_timeout(350)
    result = page.evaluate(AUDIT, TARGETS[state])
    tip, card, view = result["tip"], result["card"], result["viewport"]
    failures = []
    check = lambda condition, message: failures.append(message) if not condition else None
    close = lambda a, b: abs(a - b) <= 1.5
    check(result["mode"] == mode, "wrong light/dark mode")
    check(tip["top"] >= view["y"] + 10, "coach clipped at viewport top")
    check(tip["bottom"] <= view["y"] + view["height"] - 10, "coach clipped at viewport bottom")
    check(tip["left"] >= view["x"] + 10 and
          tip["right"] <= view["x"] + view["width"] - 10, "coach clipped horizontally")
    check(close(tip["left"], card["left"]) and close(tip["right"], card["right"]),
          "coach width/margins do not match composer card")
    gap = card["top"] - tip["bottom"]
    check(8 <= gap <= 17, f"coach/composer gap not in expected range: {gap:.2f}px")
    check(result["scrollHeight"] <= result["clientHeight"] + 1 and
          result["scrollWidth"] <= result["clientWidth"] + 1, "coach content is clipped or scrolls")
    anchor = TARGETS[state]
    if anchor:
        target, hole = result["target"], result["hole"]
        check(target is not None and hole is not None, "missing spotlight/target")
        if target and hole:
            check(all(close(target[k], hole[k]) for k in ("x", "y", "width", "height")),
                  "spotlight is not the exact live control")
        check(result["overlayPointer"] == "none", "spotlight catches pointer events")
        check(result["targetHit"], "target is covered and can't be pressed")
        check(result["described"] == [anchor], "coach does not describe exactly its current control")
        check(result["duplicateTarget"] == 1, "duplicated control")
    else:
        check(result["hole"] is None and not result["described"], "passive state has a spotlight")
        check(result["stopDisabled"], "Stop should be disabled while writing")
    check(result["dune"] == (state in ("live", "processing")), "wrong recorder surface")
    if state == "listening":
        check(bool(re.fullmatch(r"0:[0-5][0-9]", result.get("batchClock", ""))), "unrealistic batch elapsed clock")
        meter = result.get("meter", [])
        check(len(meter) == 32 and 4 <= min(meter, default=0) <= max(meter, default=0) <= 24.5,
              "batch meter should use normalized real recorder levels")
    actions = result["actions"]
    check(len(actions) == int(state in ("mic", "heard")), "unexpected coach action button")
    for action in actions:
        b, t = action["box"], action["text"]
        check(action["button"] and not action["primary"], "action is not a neutral app Button")
        check(close(b["height"], 36), f'{action["label"]} not default Button height: {b["height"]}')
        check(close(action["paddingLeft"], 12) and close(action["paddingRight"], 12),
              f'{action["label"]} not default Button padding')
        check(close(b["width"], t["width"] + action["paddingLeft"] + action["paddingRight"] + 2),
              f'{action["label"]} is stretched instead of standard intrinsic width')
        check(b["top"] >= tip["top"] + 8 and b["bottom"] <= tip["bottom"] - 8 and
              b["left"] >= tip["left"] + 8 and b["right"] <= tip["right"] - 8,
              f'{action["label"]} lacks safe coach padding')
    return result, failures


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--base", required=True, help="running Storybook URL")
    parser.add_argument("--chromium", help="optional headless Chromium executable")
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--states", nargs="+", choices=TARGETS, default=list(TARGETS))
    parser.add_argument("--static-only", action="store_true")
    args = parser.parse_args()
    args.out.mkdir(parents=True, exist_ok=True)
    all_rows = []
    with sync_playwright() as pw:
        browser = pw.chromium.launch(
            executable_path=args.chromium,
            args=["--no-sandbox", "--disable-dev-shm-usage", "--single-process", "--no-zygote"],
        )
        page = browser.new_page(reduced_motion="reduce")
        for width, height in SIZES:
            page.set_viewport_size({"width": width, "height": height})
            for mode in ("light", "dark"):
                for state in args.states:
                    case = f"{state}-{width}x{height}-{mode}"
                    row = {"case": case, "failures": []}
                    try:
                        url = f"{args.base.rstrip('/')}/iframe.html?" + urlencode({
                            "id": f"redesign-screens-host-stt-practice--{state}",
                            "viewMode": "story", "globals": f"mode:{mode}",
                        })
                        page.goto(url, wait_until="domcontentloaded")
                        row["metrics"], row["failures"] = measure(page, state, mode)
                        page.screenshot(path=str(args.out / f"{case}.png"), animations="disabled")
                        if not args.static_only and state == "mic" and width == 1280:
                            # The composer keeps its width on both desktop layouts, but moves
                            # when the window changes height. Repeatedly prove the real mic moves
                            # with its spotlight, without re-entering the story.
                            row["desktopResizeMetrics"] = []
                            for index in range(3):
                                for w, h in ((1536, 960), (width, height)):
                                    page.set_viewport_size({"width": w, "height": h})
                                    metrics, failures = measure(page, "mic", mode)
                                    row["desktopResizeMetrics"].append(metrics)
                                    row["failures"].extend(f"desktop resize {index + 1} to {w}: {f}" for f in failures)
                        if not args.static_only and state in ("mic", "live", "failed"):
                            page.locator(f'[data-setup-anchor="{TARGETS[state]}"]').click()
                            if state == "mic":
                                row["afterMicMetrics"], failures = measure(page, "listening", mode)
                                row["failures"].extend(f"after mic: {f}" for f in failures)
                                page.locator('[data-setup-anchor="host-stt-stop"]').click()
                            row["heardMetrics"], failures = measure(page, "heard", mode)
                            row["failures"].extend(f"after stop/retry: {f}" for f in failures)
                            if width <= 390 and state == "mic":
                                # Simulate the smaller visible area after a software keyboard
                                # opens. This checks repositioning, not a physical keyboard.
                                page.set_viewport_size({"width": width, "height": 420})
                                try:
                                    row["resizedMetrics"], failures = measure(page, "heard", mode)
                                    row["failures"].extend(f"with smaller viewport: {f}" for f in failures)
                                    if failures:
                                        page.screenshot(path=str(args.out / f"{case}-resized-failure.png"))
                                finally:
                                    page.set_viewport_size({"width": width, "height": height})
                            page.get_by_role("button", name="Done", exact=True).click()
                            page.locator('[data-host-stt-tip]').wait_for(state="detached")
                            if page.locator("form textarea").input_value() != "Help me plan my day.":
                                row["failures"].append("closing guide lost the unsent draft")
                    except Exception as error:
                        row["failures"].append(str(error))
                    all_rows.append(row)
                    print(case, "PASS" if not row["failures"] else row["failures"], flush=True)
        browser.close()
    (args.out / "metrics.json").write_text(json.dumps(all_rows, indent=2))
    failures = sum(bool(row["failures"]) for row in all_rows)
    print(f"{len(all_rows) - failures}/{len(all_rows)} cases passed")
    return int(bool(failures))


if __name__ == "__main__":
    raise SystemExit(main())
