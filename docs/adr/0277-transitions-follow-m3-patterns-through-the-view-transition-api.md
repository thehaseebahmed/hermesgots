---
status: accepted
---

# Transitions follow Material 3's six patterns through the View Transition API

App-next picks a transition by the relationship between the two states: top-level destinations
fade through, drill-downs slide forward and back, peers slide in unison, a shallow card morphs into
its detail, overlays enter and exit from their edge, and a list waiting on a host read shows
skeleton rows. Page-level changes and shared-element morphs use the browser's View Transition API
with every `view-transition-name` scoped to the swap in progress, while overlays keep the
class-based animations `Presence` already owns, so their exits and focus handling stay as they are.
Timing comes from Material 3's legacy easing and duration tokens, not the Expressive spring system,
because M3 defines these transition patterns on the legacy system.

- **Reduced motion fades instead of stopping.** M3 asks for subtle short fades in place of slides,
  scales and morphs. This reverses the earlier app rule that reduced motion stops all motion;
  decorative state motion, such as coins, the hold ring, carets and spinners, still keeps still.
- **Skeleton rows replace text waits.** A list or detail that waits on a host read draws pulsing
  placeholders shaped like its rows or cards, then fades the content in. Inline action spinners
  stay as spinners because they show work, not a page load.
- **A WebView without `startViewTransition` changes at once.** The app keeps that feature-detected
  path instead of duplicating every transition in CSS.
- **Rejected: springs, a motion library or FLIP code.** The browser API and CSS keyframes cover the
  six patterns, and the app carries no motion dependency. Springs belong to M3 Expressive
  components, not these transitions.
- **Rejected: one generic page slide for every change.** A slide states a hierarchy, so it is wrong
  for sibling destinations and for peers, and it says nothing about a shared container.
