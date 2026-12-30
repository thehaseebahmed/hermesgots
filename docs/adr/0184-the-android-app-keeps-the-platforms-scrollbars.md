# The Android app keeps the platform's scrollbars

The app draws its own scrollbar on the web: an 8px rail whose thumb is the ink mixed to 18%, stepped
up under the pointer and taken away 800ms after a scroll (`app/src/index.css`,
`app/src/lib/scroll-quiet.ts`). It was written for a browser, where the OS's 15px rail is wider than
the app's surfaces and its colours belong to the OS. The Android app loads the same stylesheet —
`vite build --mode native` turns off the service worker and the manifest link, and changes nothing
in the stylesheet — so the same rail is drawn inside the WebView, where a bar is Android's to draw.

**A WebView's bar is an overlay bar.** Android draws it over the content, thin, only while a screen
scrolls, and it fades on its own. An authored rail is a different thing: it takes width from the
screen, it is there before anything has scrolled, and an engine paints it in the app's colours
rather than the phone's. A reader who knows Android sees a scrollbar that does not behave like one.

**Decision.** `lib/platform.ts`'s `markNativeScrollbars` puts `data-native` on `<html>` before the
app's first render when Capacitor answers that this is the native app, and every scrollbar rule in
`index.css` is scoped to `:root:not([data-native])`: the web's rail, its hover step and the idle
mark. The Android app therefore styles no scrollbar at all, and the platform's own bar is the only
one a reader meets. `startScrollQuiet()` is not started there either — there is no drawn bar for the
800ms to take away. The web is unchanged.

**A strip of pills draws no bar on any engine.** A row of chips is chrome rather than content, and a
bar under it is noise: eight sideways strips already hid theirs, half of them with `scrollbar-width`
alone. `scrollbar-width` reached Chromium 121, so an older WebView ignores it and draws the app's
`::-webkit-scrollbar` rail instead. Those eight now carry the `no-scrollbar` utility that shadcn's
stylesheet already defines — the standard property and the WebKit twin together — so an engine
reading only one of the two still draws nothing. Two strips had no opt-out at all, the research
screen's mission types and its output formats, and the sidebar's scroller is new to the rule too:
rows of pills, every one of them.

## Considered options

- **Leaving the rail on Android and recolouring it to the phone's.** The bar would still take width,
  still stand there before the first scroll, and still not be the bar the rest of the phone draws.
- **Hiding every bar on Android.** A long list with no bar at all reads as broken when a reader
  scrolls it; the platform's overlay bar is the affordance a phone expects.
- **A user-agent test in CSS.** Nothing in CSS can read the WebView from its user agent, and the
  app's own answer — Capacitor's — is what the rest of the app asks.
- **Drawing the web's rail only above a width.** A phone in a browser kept the OS bar before this
  change and a tablet at 1024px kept the drawn one; the split is the platform's, not the width's.

## Consequences

The web keeps the bar it had. On Android a screen's right gutter is the screen's own until the
platform paints a bar over it, so `THREAD_GUTTER` (which measures the scroller's own width) meets
the header exactly as ADR 0166 said an overlay bar would. A strip of pills loses its bar on the web
too, including the sidebar's rows at a laptop's width; a bar there is a second class on that one
element if a long sidebar ever needs one back.

The bar Android draws cannot be photographed here, since neither jsdom nor this image's headless
Chromium paints one: `app/scripts/test-native-scrollbars.tsx` pins the marker and the strips' word,
and the platform's bar is the device's check (ADR 0019).
