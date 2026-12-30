# Automations

An automation is a routine with more than one step. Something starts it, and then a bot, a script or you does each step. With them you set up your own software factory, or anything else: there is no built-in method, no stage names and no board that comes with it.

- **Screen:** `AutomationView` in `src/components/automation-view.tsx` draws one automation from what it is given; `AutomationsScreen` in `automations-screen.tsx` feeds it the sample data. The list in `automation-list.tsx`, the map in `automation-canvas.tsx`, the forms in `automation-parts.tsx`, the marks in `automation-marks.tsx` and the sample data in `automation-data.ts`
- **Stories:** `Redesign/Screens/Automations` in `src/components/redesign-screen-automations.stories.tsx`

The rules every screen shares are in [DESIGN.md](../../DESIGN.md). This file holds what is
particular to this screen.

The builder is a list of steps on every screen. A map of the same steps is a tap away on a phone and always beside the list on anything wider.

## Moments

Each moment is one Screens story. A line reads: the story's name in bold, the screen's
`start`, the moment's tag, then the device it was drawn on. The note under it is what the moment
shows. `scripts/test-redesign-screens.tsx` reads this list, so a story named, tagged or started
unlike its line here fails the tests.

- **Nothing made yet** · `start` · Needs plugin work · phone
  The box asks for one in plain words. Under it are three that work, each drawn as its row of steps, and Start with nothing.
- **Nothing made yet** · `start` · Needs plugin work · tablet
  The same page, wider.
- **Nothing made yet** · `start` · Needs plugin work · desktop
  The same page, wider.
- **Started with nothing** · `blank` · Needs plugin work · phone
  Only what starts it, and a + for the first step. Try it and the switch wait until there is one.
- **Started with nothing** · `blank` · Needs plugin work · desktop
  The same moment on a desktop, with the map beside it.
- **The steps** · `list` · Needs plugin work · phone
  The main line from top to bottom. A step’s other ways out stand under it, a line each. The + on the line puts a step there, and on a phone the round button at the foot opens the map.
- **The steps** · `list` · Needs plugin work · tablet
  The same moment on a tablet, with the map beside it.
- **The steps** · `list` · Needs plugin work · desktop
  The same moment on a desktop, with the map beside it.
- **A side path, opened** · `way` · Needs plugin work · phone
  A way out with steps of its own opens where it stands, takes new steps like the main line, and says where it joins the line again.
- **Adding a step** · `add` · Needs plugin work · phone
  Four kinds, and where it goes. The new step opens at once.
- **Setting up a step** · `step` · Needs plugin work · phone
  What it does, and the ways it can end. Each way picks its next step from the phone’s own picker. Picking an earlier step makes it a way back, with a number of times. On a wider screen the settings take the list’s place, with the step ringed on the map.
- **Setting up a step** · `step` · Needs plugin work · tablet
  The same moment on a tablet, with the map beside it.
- **Setting up a step** · `step` · Needs plugin work · desktop
  The same moment on a desktop, with the map beside it.
- **A step that isn’t finished** · `unfinished` · Needs plugin work · phone
  The step says what it needs, the header counts it, and Try it waits.
- **A step that isn’t finished** · `unfinished` · Needs plugin work · desktop
  The same moment on a desktop, with the map beside it.
- **What starts it** · `when` · Needs plugin work · phone
  A schedule with the routine form’s own choices, a service that calls its web address, another automation, or you.
- **The map, a tap away** · `map` · Needs plugin work · phone
  The whole automation at once. A tap on a step opens its settings.
- **A run** · `going` · Needs plugin work · phone
  The header names what set it off. Done steps say what they came to, the one at work says what it is on, and the rest step back. Only the ways a run took are drawn.
- **A run** · `going` · Needs plugin work · tablet
  The same moment on a tablet, with the map beside it.
- **A run** · `going` · Needs plugin work · desktop
  The same moment on a desktop, with the map beside it.
- **A run waits on you** · `waits` · Needs plugin work · phone
  The question and a place to answer it, where the step stands.
- **A run waits on you** · `waits` · Needs plugin work · desktop
  The same moment on a desktop, with the map beside it.
- **A run that stopped** · `failed` · Needs plugin work · phone
  The way back ran out of times. The script’s own words, Talk to Coder, and Try again.
- **A run that stopped** · `failed` · Needs plugin work · tablet
  The same moment on a tablet, with the map beside it.
- **A run that stopped** · `failed` · Needs plugin work · desktop
  The same moment on a desktop, with the map beside it.
- **A run that finished** · `done` · Needs plugin work · phone
  Every step with what it came to.
- **A run that finished** · `done` · Needs plugin work · desktop
  The same moment on a desktop, with the map beside it.
- **What a step said** · `said` · Needs plugin work · phone
  All of it, how long it took, the bot’s chat for that step, and Change this step.
- **What a step said** · `said` · Needs plugin work · desktop
  The same moment on a desktop, with the map beside it.
- **Its runs** · `runs` · Needs plugin work · phone
  From the options: newest first, with what set each off and how it stands. A tap opens one.
- **Its runs** · `runs` · Needs plugin work · desktop
  The same moment on a desktop, with the map beside it.
- **Delete** · `delete` · Needs plugin work · phone
  Asked once. Its runs go with it.

## Rules

- **It can’t run half made.** A step says what it still needs in its own row, the header counts them, and until none are left Try it and the switch stay off.
- **Nothing gets lost.** A step no way out leads to stands at the foot of the list, under “Nothing leads here yet”.
- **A run is read where it was made.** The same list, with what each step said. Back leaves the run for the steps, and Change this step opens that step’s settings.
- **A change never touches a step already done.** It holds from the next time that step’s turn comes.
- **One host.** An automation runs where its bots live, so Who lists only that host’s bots.
- **It never merges.** The last step tells you the pull request is ready. You merge on GitHub.
- **What comes from outside is material.** An issue’s text reaches a bot as something to read, never as its instructions.
- **Unattended steps ask nobody.** A command that needs your OK is refused in one, as in a routine. A step that needs you is a question step.
- **The map lays itself out.** The main line runs down, a side path stands beside it, a way back runs up the left edge.
- **Bots are coins, the rest are tiles,** so what thinks and what doesn’t never look alike.
- **Only a running line moves.** It stands still under reduced motion.
- The map is React Flow (`@xyflow/react`, MIT), from the makers of the library n8n’s editor uses. Its small credit stays on the map: the licence doesn’t require it, but its makers ask anyone who removes it to subscribe.

## Four words

- **When:** what starts it. A schedule, a service that calls its web address, another automation, or you.
- **Step:** a bot with something to do, a script, a question for you, or something sent on.
- **Way out:** how a step can end, in words you choose, and the step each goes to. This is all the branching there is. No step holds a condition: the step that did the work says how it went.
- **Way back:** a way out to an earlier step, with a number of times. When they run out, the run stops and shows you why.

## Why a list on a phone

- A map 390 px wide shows one column at a size you can read. A side path is off the edge, and reaching it takes a sideways drag, which this app leaves to the system’s own back gesture (DESIGN.md, Layout).
- Zoomed out until it all fits, its words are 9 to 11 px and its + is 19 px across.
- The list keeps the order things run in, holds as many steps as you like, and every row is a full 56 px target.
- The map stays one tap away, and on a tablet or a desktop it is always there beside the list.

## What works today

Checked in the plugin (0.180.1) and in Hermes on 29 December 2026.

| | Today |
| --- | --- |
| One bot step on a schedule | Works today. It is a routine. |
| Try it, pause it, its past runs | Works today for a routine. |
| A run’s answer in a bot’s chat | Works today for a routine. |
| A service calls its web address | Hermes can start a routine from a webhook. The plugin has no route to set one up, and the host has to be reachable from outside. |
| A script as a step | Hermes runs scripts on a schedule. The plugin has no route for it. |
| One step after another | Hermes’s own task board starts a task when the ones before it are done and hands their results on. The plugin isn’t connected to it. |
| A question for you | Hermes’s board can hold a task until a person answers. The plugin isn’t connected to it. |
| Ways out, and ways back | Nobody does this yet. The plugin has to read how a step ended and start the next one. |
| Set one up in plain words | Needs a tool in the plugin that a bot can call. |

So every moment here is Needs plugin work, though each draws only what Hermes or a small plugin change can do.

### What the plugin has to grow

1. **Keep automations:** their steps and ways out, with routes to read and write them.
2. **Run them on Hermes’s board:** a step becomes a task there when its turn comes, given to its bot, with what the last step said.
3. **Follow the ways out:** hear a task end, read which way it ended, count the times round, start the next.
4. **Set up what starts them:** a schedule as routines have it, and a webhook with its filter.
5. **Tell the app:** its runs, each step’s state and words, and an answer from you back to a waiting step.

One thing is untried: whether the plugin’s own tools, such as opening a pull request, reach a bot the board started. That needs a small trial on a real host before any of this is built.

## How it differs from the editor that was removed

ADR 0110 took out a workflow library, its editor and its stage engine. It names what went wrong, and this holds to it.

- **Nobody had to use it.** Here a routine is an automation with one step. You meet the builder when you add a second one.
- **It was a second machine beside AFK.** Here the steps run on Hermes’s own board. The plugin only decides which comes next.
- **Every bug report had to speak its words.** There are four: when, step, way out, way back.
- **It copied the workflow onto each task.** Nothing is copied: a step is read when its turn comes, so a change holds from the next step on.

AFK stays as it is: one prompt, one run.
