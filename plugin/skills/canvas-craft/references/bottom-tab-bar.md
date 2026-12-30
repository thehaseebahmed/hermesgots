# Bottom tab bar

Destinations along the foot of the page: three to five of them, one current. Material's navigation bar,
in the tokens a canvas is given.

Copy the three blocks whole. Change the labels, the keys and the panels; never the classes, the hooks or
the states.

## When it is the one to reach for

Three to five top-level destinations that stay put while the page shows one of them. Not a filter, not
a segmented control, not a bar over five — a bar past five is a list with icons.

## What it promises

- 64px of bar plus the home bar's own inset, a 24px icon and a 12px label in each destination, and
  every one of them 64px tall to press.
- The current destination is `aria-current="page"` and nothing else: the label and icon take
  `--primary`, and a 64×32 pill sits behind the icon at 14% of it (22% in the dark, where 14% would
  vanish). No class carries the state, so a script cannot invent one.
- A dot on a destination is the app's 8px mark for something new, and it carries no words.
- The bar reserves the foot of the page it is pasted into with `body:has(.gots-tabbar)`, so the last row
  of a long page is never behind it.
- The icons are lucide's. The block asks for the library itself with an empty
  `<script data-canvas-lib="icons"></script>`, because a canvas's host fills that ask where it stands
  and a request made at run time arrives too late. A page that keeps the ask but not the script still
  reads, by its labels.

## What you write

| In the page | What it does |
| --- | --- |
| `<nav class="gots-tabbar" aria-label="…">` | the bar, and what it is called |
| `<button class="gots-tabbar__item" data-gots-tab="today" aria-current="page">` | one destination, and its key |
| `gots-tabbar__label`, `gots-tabbar__dot` | its words, and the mark for something new |
| `<section data-gots-panel="today">` | what that key reveals; add `hidden` to the ones it is not showing |
| `aria-label` on a destination with a dot | what a reader hears instead of the dot |

The current destination is held in a variable in the page. A tab is not something a canvas stores: no
`canvas.data`, no key, nothing to migrate.

## Its style

```css
/* The block reserves the foot of the page it is pasted into, so a page never tucks its last row
   under the bar; a page with no bar in it is untouched. */
body:has(.gots-tabbar) { padding-bottom: calc(5.5rem + env(safe-area-inset-bottom)); }

.gots-tabbar {
  position: fixed;
  inset: auto 0 0 0;
  z-index: 20;
  display: flex;
  justify-content: center;
  background: var(--background);
  border-top: 1px solid var(--border);
  padding-bottom: env(safe-area-inset-bottom);
}
.gots-tabbar__items { display: grid; grid-auto-flow: column; grid-auto-columns: 1fr; width: 100%; max-width: 672px; }
.gots-tabbar__item {
  position: relative;
  display: grid;
  justify-items: center;
  align-content: center;
  gap: 4px;
  min-height: 64px;
  padding: 8px 4px 10px;
  border: 0;
  background: none;
  color: var(--muted-foreground);
  font: inherit;
  font-size: 12px;
  font-weight: 500;
  line-height: 1.33;
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
}
/* The active indicator is Material's 64x32 pill, spent on the app's accent at 14%: --secondary and
   --muted both sit within three points of the page in the light mode, so a grey container would be
   a pill nobody can see. */
.gots-tabbar__item::before {
  content: "";
  position: absolute;
  top: 6px;
  left: 50%;
  width: 64px;
  height: 32px;
  margin-left: -32px;
  border-radius: 9999px;
  background: transparent;
  transition: background-color 200ms cubic-bezier(0.2, 0, 0, 1);
}
.gots-tabbar__item[aria-current="page"] { color: var(--primary); }
.gots-tabbar__item[aria-current="page"]::before { background: color-mix(in oklab, var(--primary) 14%, transparent); }
/* The dark page is near black, so the same 14% of the accent would be a pill nobody sees: the app's
   own dark mode is the `.dark` class it puts on <html>, which is what this asks for. */
.dark .gots-tabbar__item[aria-current="page"]::before { background: color-mix(in oklab, var(--primary) 22%, transparent); }
.gots-tabbar__item:focus-visible { outline: none; }
.gots-tabbar__item:focus-visible::before { outline: 2px solid var(--primary); outline-offset: 2px; }
.gots-tabbar__icon { position: relative; width: 24px; height: 24px; }
.gots-tabbar__item > svg { position: relative; width: 24px; height: 24px; }
.gots-tabbar__label { position: relative; }
.gots-tabbar__dot {
  position: absolute;
  top: 8px;
  left: calc(50% + 8px);
  width: 8px;
  height: 8px;
  border-radius: 9999px;
  background: var(--primary);
  box-shadow: 0 0 0 2px var(--background);
}

@media (prefers-reduced-motion: reduce) {
  .gots-tabbar__item::before { transition-duration: 1ms; }
}
```

## Its markup

```html
<nav class="gots-tabbar" aria-label="Sections" data-gots-tabbar>
  <div class="gots-tabbar__items">
    <button class="gots-tabbar__item" type="button" data-gots-tab="today" aria-current="page">
      <span class="gots-tabbar__icon" data-lucide="calendar-days" aria-hidden="true"></span>
      <span class="gots-tabbar__label">Today</span>
    </button>
    <button class="gots-tabbar__item" type="button" data-gots-tab="notes" aria-label="Notes, new">
      <span class="gots-tabbar__icon" data-lucide="notebook-text" aria-hidden="true"></span>
      <span class="gots-tabbar__dot" aria-hidden="true"></span>
      <span class="gots-tabbar__label">Notes</span>
    </button>
    <button class="gots-tabbar__item" type="button" data-gots-tab="you">
      <span class="gots-tabbar__icon" data-lucide="user-round" aria-hidden="true"></span>
      <span class="gots-tabbar__label">You</span>
    </button>
  </div>
</nav>
```

## Its script

```html
<script data-canvas-lib="icons"></script>
<script>
(() => {
  const bar = document.querySelector("[data-gots-tabbar]");
  if (!bar) return;

  const panels = [...document.querySelectorAll("[data-gots-panel]")];
  let current = bar.querySelector('[aria-current="page"]')?.dataset.gotsTab ?? null;

  const show = (key) => {
    if (!key || key === current) return;
    for (const tab of bar.querySelectorAll("[data-gots-tab]")) {
      if (tab.dataset.gotsTab === key) tab.setAttribute("aria-current", "page");
      else tab.removeAttribute("aria-current");
    }
    for (const panel of panels) panel.hidden = panel.dataset.gotsPanel !== key;
    current = key;
  };

  bar.addEventListener("click", (event) => {
    const tab = event.target.closest("[data-gots-tab]");
    if (tab) show(tab.dataset.gotsTab);
  });

  // The icons are lucide's, asked for above: a page that strips that ask keeps its labels.
  if (window.lucide) lucide.createIcons();
})();
</script>
```
