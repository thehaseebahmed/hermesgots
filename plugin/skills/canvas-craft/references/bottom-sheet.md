# Bottom sheet

A surface that opens over the page from the foot: a filter, a short list of choices, one more step.
Material's modal bottom sheet, in the tokens a canvas is given.

Copy the three blocks whole. Change the words and the rows inside; never the classes, the hooks or the
states.

## When it is the one to reach for

One surface opened from a control on the page, holding a short list or one decision. Not a
confirmation, not a second page, not a pick anchored to its button.

## What it promises

- A phone gets the sheet, 28px top corners. From 768px it is centred and 640px at most. From 1024px
  the same content is a side drawer on the right, a third of the viewport wide and never under 412px,
  with a close button where the handle was.
- The scrim is the dialog's `::backdrop`, so the page behind is inert, Escape closes the sheet, and
  focus returns to what opened it. Nothing in the page has to arrange that.
- Dragging the handle down past a quarter of the sheet, or flicking it, closes it; anything shorter
  springs back. A tap on the handle closes it as well: it is the sheet's Close button as much as its
  grip, so it answers a press, Enter and Space like any other. That quarter and that flick speed are
  the block's own numbers, tuned by hand — change them in the script if the sheet feels wrong.
- The list scrolls inside the sheet and the two actions stay at its foot, so a long list never takes
  the thing the reader came to press off the screen.
- The last row stands clear of the home bar, and motion all but stops where the reader asked it to.
- **The surface is `--card`, not `--popover`.** `DESIGN.md` names the popover for the app, which has
  one; a canvas is given eighteen names and `--popover` is not among them, so that line draws a
  transparent panel here.
- Black is the only colour written by hand: the scrim at 32%, the lift at 18%. Everything else is a
  token, so the dark mode follows without a second rule.

## What you write

| In the page | What it does |
| --- | --- |
| `<button data-gots-open="filters">Filters</button>` | opens the sheet whose `id` is `filters` |
| `<dialog class="gots-sheet" id="filters" aria-labelledby="…">` | the sheet itself |
| `id` on `gots-sheet__title`, named by `aria-labelledby` | what a reader hears the sheet called |
| `<button data-gots-sheet-close>` anywhere inside | closes it |

One sheet per id. Two on a page work the same way, each with its own id.

## Its style

```css
.gots-sheet {
  position: fixed;
  inset: 0;
  z-index: 40;
  display: none;
  width: 100%;
  max-width: none;
  height: 100%;
  max-height: none;
  margin: 0;
  padding: 0;
  border: 0;
  background: transparent;
  overscroll-behavior: contain;
  /* `allow-discrete` is what lets a closed dialog finish its 250ms exit instead of vanishing: the
     `display` flip waits for the transition, and `overlay` holds it above the page while it goes. */
  transition: display 250ms allow-discrete, overlay 250ms allow-discrete;
  /* Where the panel sits is not an `[open]` state. A dialog that is closing keeps `display: flex`
     for the length of that transition, so an alignment declared only while open falls back to the
     dialog's start on the exit's first frame — the panel stretches to its `max-height` as it
     leaves, and the drawer jumps from one edge to the other. It lives here, where it holds for the
     whole way out. */
  align-items: flex-end;
  justify-content: center;
}
.gots-sheet[open] { display: flex; }
.gots-sheet::backdrop {
  /* Black at 32% is the one colour this control writes as a literal: a scrim mixed from
     --foreground turns white in the dark, and there is no token for "between the page and me". */
  background: rgb(0 0 0 / 0.32);
  opacity: 0;
  transition: opacity 200ms cubic-bezier(0.2, 0, 0, 1), display 200ms allow-discrete, overlay 200ms allow-discrete;
}
.gots-sheet[open]::backdrop { opacity: 1; }
@starting-style { .gots-sheet[open]::backdrop { opacity: 0; } }

.gots-sheet__panel {
  --gots-sheet-enter: translateY(100%);
  position: relative;
  display: flex;
  flex-direction: column;
  width: 100%;
  max-width: 640px;
  max-height: 85dvh;
  background: var(--card);
  color: var(--card-foreground);
  border-radius: 28px 28px 0 0;
  box-shadow: 0 -8px 32px rgb(0 0 0 / 0.18);
  padding-bottom: max(1.5rem, env(safe-area-inset-bottom));
  transform: var(--gots-sheet-enter);
  transition: transform 250ms cubic-bezier(0.2, 0, 0, 1);
}
.gots-sheet[open] .gots-sheet__panel { transform: none; transition-duration: 300ms; }
@starting-style { .gots-sheet[open] .gots-sheet__panel { transform: var(--gots-sheet-enter); } }

.gots-sheet__handle {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 4rem;
  height: 3rem;
  margin: 0 auto;
  padding: 0;
  border: 0;
  background: none;
  cursor: grab;
  touch-action: none;
}
.gots-sheet__handle > span {
  display: block;
  width: 2rem;
  height: 0.25rem;
  border-radius: 9999px;
  background: color-mix(in oklab, var(--muted-foreground) 60%, transparent);
}
.gots-sheet__handle:active { cursor: grabbing; }
.gots-sheet__title {
  margin: 0 0 0.5rem;
  padding: 0 1rem;
  font-size: 20px;
  font-weight: 600;
  line-height: 1.25;
  letter-spacing: -0.025em;
  text-align: center;
}
.gots-sheet__body {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  padding: 0 1rem;
}
.gots-sheet__close {
  position: absolute;
  top: 0.625rem;
  right: 0.25rem;
  display: none;
  align-items: center;
  justify-content: center;
  width: 44px;
  height: 44px;
  border: 0;
  border-radius: 9999px;
  background: none;
  color: var(--muted-foreground);
  cursor: pointer;
}

/* The list and the two actions are the sheet's content, and the shape the design system already
   promises: rows in one group whose hairline shows between them, actions in a single muted pill. */
.gots-sheet__list { display: flex; flex-direction: column; gap: 1px; background: var(--border); border-radius: 24px; overflow: hidden; }
.gots-sheet__row {
  display: flex;
  align-items: center;
  gap: 12px;
  min-height: 56px;
  padding: 0 16px;
  border: 0;
  background: var(--card);
  color: inherit;
  font: inherit;
  font-size: 16px;
  text-align: left;
  cursor: pointer;
}
.gots-sheet__check {
  display: grid;
  place-items: center;
  flex: none;
  width: 20px;
  height: 20px;
  border: 1.5px solid var(--border);
  border-radius: 9999px;
  color: transparent;
}
.gots-sheet__check svg { width: 12px; height: 12px; }
.gots-sheet__row[aria-pressed="true"] .gots-sheet__check {
  border-color: var(--primary);
  background: var(--primary);
  color: var(--primary-foreground);
}
.gots-sheet__actions {
  display: flex;
  flex: none;
  gap: 1px;
  margin: 1rem 1rem 0;
  background: var(--border);
  border-radius: 9999px;
  overflow: hidden;
}
.gots-sheet__action {
  flex: 1;
  min-height: 44px;
  border: 0;
  background: var(--muted);
  color: var(--foreground);
  font: inherit;
  font-size: 14px;
  cursor: pointer;
}
.gots-sheet__action[data-primary] { color: var(--primary); font-weight: 500; }
/* The pill's own ends, so each action's ring follows the shape it is drawn in. */
.gots-sheet__action:first-child { border-radius: 9999px 0 0 9999px; }
.gots-sheet__action:last-child { border-radius: 0 9999px 9999px 0; }

/* One ring for every part of the sheet that takes focus, drawn inside the part because the actions
   sit in a pill that clips its children. A row is edge to edge in its group, so its ring is inset too. */
.gots-sheet__handle:focus-visible,
.gots-sheet__close:focus-visible,
.gots-sheet__row:focus-visible,
.gots-sheet__action:focus-visible { outline: 2px solid var(--primary); outline-offset: -2px; }

@media (min-width: 1024px) {
  /* The same sheet, from 1024px, is the app's side drawer: full height against the window's right
     edge, a third of the viewport wide, rounded where it faces the page. Alignment sits on the
     dialog, not on `[open]`, so the drawer leaves from the edge it rests against. */
  .gots-sheet { align-items: stretch; justify-content: flex-end; }
  .gots-sheet__panel {
    --gots-sheet-enter: translateX(100%);
    width: clamp(412px, 33.33vw, 549px);
    max-width: calc(100vw - 3.5rem);
    max-height: none;
    height: 100dvh;
    border-radius: 16px 0 0 16px;
    box-shadow: -8px 0 32px rgb(0 0 0 / 0.18);
    padding-bottom: 1.5rem;
  }
  .gots-sheet__handle { display: none; }
  .gots-sheet__title { margin-top: 1.25rem; text-align: left; }
  .gots-sheet__close { display: flex; }
}

@media (prefers-reduced-motion: reduce) {
  .gots-sheet, .gots-sheet::backdrop, .gots-sheet__panel,
  .gots-sheet[open] .gots-sheet__panel { transition-duration: 1ms; }
}
```

## Its markup

```html
<dialog class="gots-sheet" id="filters" aria-labelledby="filters-title">
  <div class="gots-sheet__panel">
    <button class="gots-sheet__handle" type="button" aria-label="Close"><span aria-hidden="true"></span></button>
    <button class="gots-sheet__close" type="button" data-gots-sheet-close aria-label="Close">
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>
    </button>
    <h2 class="gots-sheet__title" id="filters-title">Filters</h2>
    <div class="gots-sheet__body">
      <div class="gots-sheet__list">
        <button class="gots-sheet__row" type="button" aria-pressed="true">
          <span class="gots-sheet__check" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg></span>
          Due today
        </button>
        <button class="gots-sheet__row" type="button" aria-pressed="false">
          <span class="gots-sheet__check" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg></span>
          Overdue
        </button>
        <button class="gots-sheet__row" type="button" aria-pressed="false">
          <span class="gots-sheet__check" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg></span>
          Done
        </button>
      </div>
    </div>
    <div class="gots-sheet__actions">
      <button class="gots-sheet__action" type="button" data-gots-sheet-close>Clear</button>
      <button class="gots-sheet__action" type="button" data-gots-sheet-close data-primary>Apply</button>
    </div>
  </div>
</dialog>
```

## Its script

```html
<script>
(() => {
  const sheets = document.querySelectorAll(".gots-sheet");
  if (!sheets.length) return;

  const close = (sheet) => { if (sheet.open) sheet.close(); };

  document.addEventListener("click", (event) => {
    const opener = event.target.closest("[data-gots-open]");
    if (opener) {
      const sheet = document.getElementById(opener.dataset.gotsOpen);
      if (sheet && !sheet.open) sheet.showModal();
      return;
    }
    const closer = event.target.closest("[data-gots-sheet-close]");
    if (closer) {
      const sheet = closer.closest(".gots-sheet");
      if (sheet) close(sheet);
    }
  });

  sheets.forEach((sheet) => {
    const panel = sheet.querySelector(".gots-sheet__panel");
    const handle = sheet.querySelector(".gots-sheet__handle");
    if (!panel) return;

    // A press on the dialog and not on its panel is a press on the scrim.
    sheet.addEventListener("click", (event) => { if (event.target === sheet) close(sheet); });

    // The sheet goes back to its own place when it is closed from anywhere, so a drag that was let
    // go mid-way leaves nothing behind for the next open.
    sheet.addEventListener("close", () => {
      panel.style.removeProperty("transition");
      panel.style.removeProperty("transform");
    });

    if (!handle) return;
    let drag = null;
    let lastY = 0;
    let lastAt = 0;
    let tapped = true;

    handle.addEventListener("pointerdown", (event) => {
      if (event.button !== 0) return;
      drag = { y: event.clientY, moved: 0, speed: 0 };
      lastY = event.clientY;
      lastAt = performance.now();
      tapped = true;
      handle.setPointerCapture(event.pointerId);
      panel.style.transition = "none";
    });

    handle.addEventListener("pointermove", (event) => {
      if (!drag) return;
      const now = performance.now();
      // The last movement, not the gesture's average: a reader who hesitates and then flicks is
      // still flicking, and one slow drag of the whole sheet is not.
      drag.speed = (event.clientY - lastY) / Math.max(1, now - lastAt);
      lastY = event.clientY;
      lastAt = now;
      drag.moved = Math.max(0, event.clientY - drag.y);
      if (drag.moved > 4) tapped = false;
      panel.style.transform = `translateY(${drag.moved}px)`;
    });

    const release = () => {
      if (!drag) return;
      const { moved, speed } = drag;
      drag = null;
      panel.style.removeProperty("transition");
      panel.style.removeProperty("transform");
      if (moved > panel.offsetHeight * 0.25 || (speed > 0.5 && moved > 8)) close(sheet);
    };
    handle.addEventListener("pointerup", release);
    handle.addEventListener("pointercancel", release);

    // The handle is the sheet's Close button as well as its grip: a tap closes, a drag does not.
    handle.addEventListener("click", () => { if (tapped) close(sheet); });
  });
})();
</script>
```
