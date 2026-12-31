# A canvas build's method is its guide, and its craft is a bundled skill

**Amends [ADR 0122](0122-a-canvas-is-designed-by-its-user-first.md)** (2026-11-19; not built yet).

**Amended by [ADR 0357](0357-a-canvas-carries-the-words-for-its-routine.md)** (2026-12-30): the skill also
holds the block a canvas copies when it needs a routine.

The canvas guide spent its 4,000 characters on what a page may and may not do, and none on how to
work. **The guide section becomes the user's design first, the floor, and the method every build
follows** — file a plan, break the work into slices, write to the draft, test, read the screenshots,
keep the memory, end on a summary — while the coding practices it holds today move into a bundled
canvas-craft skill, registered beside the three design skills and named by the guide. A section is
frozen when a session starts, and a session per build (ADR 0170) is what makes the method current on
every build rather than on every canvas.

## Considered and rejected

- **The method in each run's `instructions`.** Current every turn, but it splits what a build is told
  across two places and is sent with every turn rather than once.
- **The whole guide as a skill.** A skill is loaded when the agent chooses; the method must not be.

## Consequences

- The section still shares the host's 4,000-character cap, over which it is dropped whole and Canvas
  hides.

**Amended (2026-12-21):** the split is complete: the guide's duplicated document rules, library
catalogue sentence, full `canvas.data` contract and exhaustive sandbox refusals moved to
`canvas-craft` (`SKILL.md`, `data.md`, generated `libraries.md`). The guide keeps the method, the
user's design, the floor, the skill names, the two sandbox UX rules and compact tested fallbacks, at
2,800 characters (1,180 headroom under the 3,980 gate).

**Amended (2026-12-24):** the memory and the summary now come before the check. The host checks the
draft once the run ends, and a clean check of a change publishes it with no further turn
([ADR 0327](0327-a-clean-check-publishes-a-canvas-change.md)).
