#!/usr/bin/env python3
"""Measure the real Host STT coaching controls in running Storybook and save screenshots.

Usage: python3 scripts/audit-host-stt-setup.py --base http://127.0.0.1:6006 \
    --chromium /tmp/chromium --out /tmp/host-stt-setup-audit
Requires Python Playwright, Chromium and the static or dev Storybook. No real provider
or microphone is accessed. Also drills into one, two and four actual model rows.
"""
import argparse
import json
from pathlib import Path
from urllib.parse import urlencode

from playwright.sync_api import sync_playwright

SIZES = [(360, 740), (390, 844), (768, 1024), (1024, 768), (1280, 800), (1536, 960)]
STATES = ["intro", "route", "add-provider", "providers", "existing-key", "new-key", "return",
          "model", "picker", "picker-one", "picker-two", "picker-many", "picker-loading",
          "picker-empty", "refresh", "enable", "practice"]
AUDIT = """() => {
  const box = el => el?.getBoundingClientRect().toJSON() ?? null;
  const tip = document.querySelector('[data-host-stt-tip]');
  const id = tip?.querySelector('p')?.id;
  const target = [...document.querySelectorAll('[data-setup-anchor][aria-describedby]')]
      .find(el => el.getAttribute('aria-describedby').split(' ').includes(id));
  const svg = document.querySelector('[data-host-stt-spotlight]');
  const outline = svg?.querySelector('rect[stroke="currentColor"]');
  const hole = outline && {
    x: Number(outline.getAttribute('x')) + svg.getBoundingClientRect().left,
    y: Number(outline.getAttribute('y')) + svg.getBoundingClientRect().top,
    width: Number(outline.getAttribute('width')),
    height: Number(outline.getAttribute('height')),
  };
  if (hole) {hole.right = hole.x + hole.width; hole.bottom = hole.y + hole.height;}
  const t = box(target);
  const clip = box(target?.closest('[data-setup-clip]'));
  const cs = tip && getComputedStyle(tip);
  const children = [...(target?.children ?? [])].map(box).filter(r => r.height > 0);
  const actions = [...(tip?.querySelectorAll('button[data-slot="button"]:not([aria-label="Exit setup guide"])') ?? [])]
    .map(el => {
      const s=getComputedStyle(el);
      return {text: el.textContent.trim(), box:box(el), slot:el.dataset.slot,
        pl: parseFloat(s.paddingLeft), pr:parseFloat(s.paddingRight), grow:parseFloat(s.flexGrow),
        parent:box(el.parentElement), overflow:el.scrollWidth>el.clientWidth+1};
    });
  const point = t && document.elementFromPoint(t.x + t.width / 2, t.y + t.height / 2);
  return {tip:box(tip), target:t, anchor:target?.dataset.setupAnchor, tag:target?.tagName,
    hole, svg:box(svg), dialog:box(target?.closest('[role="dialog"]')), clip, children, actions, card:box(document.querySelector('[data-setup-anchor="host-stt-dictation-card"]')),
    slot:tip?.parentElement?.dataset.setupTipSlot ?? null, scrollHeight:tip?.scrollHeight, clientHeight:tip?.clientHeight,
    topPadding:parseFloat(cs?.paddingTop), bottomPadding:parseFloat(cs?.paddingBottom),
    leftPadding:parseFloat(cs?.paddingLeft), rightPadding:parseFloat(cs?.paddingRight),
    pointer:svg && getComputedStyle(svg).pointerEvents, targetHit:!!point && target?.contains(point),
    width:innerWidth,height:innerHeight,horizontalOverflow:document.documentElement.scrollWidth>innerWidth+1};
}"""


def near(a, b, delta=1.5):
    return abs(a-b) <= delta


def check_state(page, state, w, h, theme):
    if state == "intro":
        dlg = page.get_by_role("alertdialog", name="Set up speech-to-text?")
        dlg.wait_for()
        r = dlg.bounding_box()
        assert r and r["x"] >= 12 and r["y"] >= 12 and r["y"]+r["height"] <= h-12, (state, w, theme, r)
        a = dlg.get_by_role("button", name="Set up myself").bounding_box()
        b = dlg.get_by_role("button", name="Guide me").bounding_box()
        assert near(a["width"], b["width"]) and near(a["y"], b["y"]), (state, a, b)
        return {"dialog":r,"actions":[a,b]}
    page.locator("[data-host-stt-tip]").wait_for()
    d = page.evaluate(AUDIT)
    c, t, hole = d["tip"], d["target"], d["hole"]
    context = (state, w, h, theme)
    assert c and c["width"] > 100 and not d["horizontalOverflow"], (context,d)
    assert c["left"] >= -1 and c["right"] <= w+1 and c["top"] >= -1 and c["bottom"] <= h-12, (context,c)
    assert d["scrollHeight"] <= d["clientHeight"]+1, (context, "clipped text",d)
    assert near(d["topPadding"],16) and near(d["bottomPadding"],16) and near(d["leftPadding"],16) and near(d["rightPadding"],16), (context,"asymmetric coach padding")
    assert t and hole and d["pointer"]=="none", (context,"missing/pointer-intercepting target",d)
    # The coach must not touch the target's outer padded highlight on any tested width.
    gap=max(c["top"]-hole["bottom"], hole["y"]-c["bottom"], c["left"]-hole["right"], hole["x"]-c["right"])
    assert gap >= 7, (context,"overlapping or cramped coach",gap,c,hole)
    if d["dialog"]:
        assert near(d["svg"]["top"],d["dialog"]["top"]) and near(d["svg"]["bottom"],d["dialog"]["bottom"]), (context,"modal dim does not cover current sheet",d["svg"],d["dialog"])
    pad = 8 if d["anchor"]=="host-stt-provider-list" else 3 if d["anchor"]=="host-stt-provider-key" else 6
    sv=d["svg"];cl=d["clip"] or sv
    want=[max(sv["left"],t["left"]-pad,cl["left"]),max(sv["top"],t["top"]-pad,cl["top"]),
          min(sv["right"],t["right"]+pad,cl["right"]), min(sv["bottom"],t["bottom"]+pad,cl["bottom"])]
    assert all(near(a,b) for a,b in zip(want,[hole["x"],hole["y"],hole["right"],hole["bottom"]])), (context,"imprecise spotlight",want,hole)
    if state == "route":
        assert near(c["width"],d["card"]["width"]), (context,"card width")
        a,b=d["actions"]
        assert a["text"]=="Hermes host" and b["text"]=="Cloud provider", (context,d["actions"])
        assert near(a["box"]["width"],b["box"]["width"]) and near(a["box"]["y"],b["box"]["y"]), (context,"unequal route buttons")
    if state == "providers":
        assert d["slot"]=="host-stt-provider-list" and gap >= 10 and h-c["bottom"] >= 15, (context,"provider gap/bottom",d)
        assert near(c["width"],t["width"]), (context,"provider card width")
    if state in ("existing-key","new-key"):
        assert d["tag"]=="INPUT" and d["slot"]=="host-stt-provider-key" and c["top"]>t["bottom"], (context,"input-only slot",d)
    if state=="existing-key":
        [a]=d["actions"]
        assert a["text"]=="Use saved key" and a["slot"]=="button" and not a["overflow"], (context,a)
        assert near(a["box"]["height"],40) and near(a["pl"],16) and near(a["pr"],16) and a["grow"]==0, (context,"not standard Button",a)
        assert a["box"]["width"] < a["parent"]["width"]-16 and near(a["box"]["x"]-a["parent"]["left"],a["parent"]["right"]-a["box"]["right"]), (context,"stretched/off-centre action",a)
    if d["anchor"]=="host-stt-model-list":
        assert d["children"], (context,"empty target")
        assert near(t["top"],min(r["top"] for r in d["children"])) and near(t["bottom"],max(r["bottom"] for r in d["children"])), (context,"arbitrary blank model area",t,d["children"])
    if state.startswith("drilled-") or state=="picker-two":
        assert gap <= 26, (context,"unnecessary blank space after model list",gap)
    if state in ("refresh","picker-empty","picker-loading"):
        assert d["tag"]=="BUTTON" and d["anchor"]=="host-stt-model-refresh", (context,"refresh exact button",d)
    return d


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--base",required=True)
    parser.add_argument("--chromium",required=True)
    parser.add_argument("--out",type=Path,required=True)
    args=parser.parse_args()
    args.out.mkdir(parents=True,exist_ok=True)
    results=[]
    with sync_playwright() as p:
        browser=p.chromium.launch(executable_path=args.chromium,args=["--no-sandbox","--disable-dev-shm-usage","--single-process","--no-zygote"])
        page=browser.new_page()
        page.emulate_media(reduced_motion="reduce")
        for w,h in SIZES:
            page.set_viewport_size({"width":w,"height":h})
            for theme in ["light","dark"]:
                for state in STATES:
                    params=urlencode({"id":f"redesign-screens-host-stt-setup--{state}","viewMode":"story","globals":f"mode:{theme}"})
                    page.goto(f"{args.base}/iframe.html?{params}")
                    if state!="intro":
                        page.locator("[data-host-stt-tip]").wait_for()
                    page.wait_for_timeout(160)
                    metrics=check_state(page,state,w,h,theme)
                    results.append({"width":w,"height":h,"theme":theme,"state":state,"metrics":metrics})
                    page.screenshot(path=str(args.out/f"{theme}-{w}-{state}.png"),animations="disabled")
                # The actual picker drill, not a drawn row count. The story's four providers
                # contain Groq one, ElevenLabs two and Local four models.
                for provider, count in [("Groq",1),("ElevenLabs",2),("Local",4)]:
                    params=urlencode({"id":"redesign-screens-host-stt-setup--picker-many","viewMode":"story","globals":f"mode:{theme}"})
                    page.goto(f"{args.base}/iframe.html?{params}")
                    page.get_by_role("dialog",name="Speech to text").get_by_text(provider,exact=True).click()
                    page.wait_for_timeout(150)
                    metrics=check_state(page,f"drilled-{provider}",w,h,theme)
                    target=page.locator('[data-setup-anchor="host-stt-model-list"]')
                    assert target.get_by_role("button").count()==count, (provider,count,w,theme,target.inner_text())
                    results.append({"width":w,"height":h,"theme":theme,"state":f"drilled-{provider}","metrics":metrics})
                    page.screenshot(path=str(args.out/f"{theme}-{w}-drilled-{provider}.png"),animations="disabled")
                print(w,theme,len(STATES)+3,"passed",flush=True)
        browser.close()
    (args.out/"metrics.json").write_text(json.dumps(results,indent=2))
    print(len(results),"setup visual states passed",flush=True)


if __name__=="__main__":
    main()
