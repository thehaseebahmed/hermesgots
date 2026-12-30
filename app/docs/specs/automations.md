# Automations

An automation is a routine with more than one step. Something starts it, and then each step runs a tool, asks a bot, runs code, or chooses the way. With them you set up your own software factory, or anything else: there is no built-in method, no stage names and no board that comes with it.

- **Screen:** `AutomationView` in `src/components/automation-view.tsx` draws one automation from what it is given; `AutomationsScreen` in `automations-screen.tsx` feeds it the sample data. The list in `automation-list.tsx`, the map in `automation-canvas.tsx`, the forms in `automation-parts.tsx` and `automation-inputs.tsx`, the tool picker in `automation-tools.tsx`, the marks in `automation-marks.tsx` and the sample data in `automation-data.ts`. The wire shapes and the rules are in `src/lib/automation-plan.ts`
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
  A name for it, and Start with nothing.
- **Nothing made yet** · `start` · Needs plugin work · tablet
  The same page, wider.
- **Nothing made yet** · `start` · Needs plugin work · desktop
  The same page, wider.
- **Started with nothing** · `blank` · Needs plugin work · phone
  Only the Manual trigger, and a + for the first step. Try it and the switch wait until there is one.
- **Started with nothing** · `blank` · Needs plugin work · desktop
  The same moment on a desktop.
- **The steps** · `list` · Needs plugin work · phone
  The main line from top to bottom. An If’s other side and a loop’s body stand under their step, a line each. The + on the line puts a step there, and on a phone the round button at the foot opens the map.
- **The steps** · `list` · Needs plugin work · tablet
  The same moment on a tablet.
- **The steps** · `list` · Needs plugin work · desktop
  The same moment on a desktop.
- **A loop, opened** · `way` · Needs plugin work · phone
  The steps a loop goes round, under its step, ending with the way back to it.
- **A loop, opened** · `way` · Needs plugin work · desktop
  The same moment on a desktop.
- **Adding a step** · `add` · Needs plugin work · phone
  Six kinds, and where it goes.
- **Adding a step** · `add` · Needs plugin work · desktop
  The same moment on a desktop.
- **Picking a tool** · `tools` · Needs plugin work · phone
  Every switched-on tool, searchable, grouped by bot and then by MCP server or Built-in. A server not read yet or that failed says so, with Load tools.
- **Picking a tool** · `tools` · Needs plugin work · desktop
  The same moment on a desktop.
- **Setting up a tool** · `step` · Needs plugin work · phone
  The tool, a field for each of its arguments with the required ones marked, where each value comes from, and where the step goes next.
- **Setting up a tool** · `step` · Needs plugin work · tablet
  The same moment on a tablet.
- **Setting up a tool** · `step` · Needs plugin work · desktop
  The same moment on a desktop.
- **An input from an earlier step** · `input` · Needs plugin work · phone
  A fixed value, an earlier step’s result with a field of it, or inside For each, the current item.
- **An input from an earlier step** · `input` · Needs plugin work · desktop
  The same moment on a desktop.
- **Asking a bot** · `ask` · Needs plugin work · phone
  Which bot, what to ask, and what to add to it by name.
- **Asking a bot** · `ask` · Needs plugin work · desktop
  The same moment on a desktop.
- **Running code** · `code` · Needs plugin work · phone
  JavaScript with its named inputs.
- **Running code** · `code` · Needs plugin work · desktop
  The same moment on a desktop.
- **A host that can’t run code** · `nocode` · Needs plugin work · phone
  The editor is off and the step says why.
- **A host that can’t run code** · `nocode` · Needs plugin work · desktop
  The same moment on a desktop.
- **An If** · `if` · Needs plugin work · phone
  One test, and where Yes and No go.
- **An If** · `if` · Needs plugin work · desktop
  The same moment on a desktop.
- **For each item** · `each` · Needs plugin work · phone
  The list it goes through, 100 at most.
- **For each item** · `each` · Needs plugin work · desktop
  The same moment on a desktop.
- **Repeat until** · `repeat` · Needs plugin work · phone
  One test, checked after each round, and how many rounds at most.
- **Repeat until** · `repeat` · Needs plugin work · desktop
  The same moment on a desktop.
- **A step that isn’t finished** · `unfinished` · Needs plugin work · phone
  The step names what it needs, the header counts it, and Try it waits.
- **A step that isn’t finished** · `unfinished` · Needs plugin work · desktop
  The same moment on a desktop.
- **What starts it** · `when` · Needs plugin work · phone
  Manual trigger, or a Timer with the routine form’s own choices.
- **What starts it** · `when` · Needs plugin work · desktop
  The same moment on a desktop.
- **Turning it on** · `allow` · Needs plugin work · phone
  What it allows, bot by bot: servers, built-in tools and questions, with nobody asked.
- **Turning it on** · `allow` · Needs plugin work · desktop
  The same moment on a desktop.
- **The map, a tap away** · `map` · Needs plugin work · phone
  The whole automation at once. A tap on a step opens its settings.
- **A run** · `going` · Needs plugin work · phone
  The header names what set it off. Done steps show what they returned, a loop says which round or how many items, and the rest step back.
- **A run** · `going` · Needs plugin work · tablet
  The same moment on a tablet.
- **A run** · `going` · Needs plugin work · desktop
  The same moment on a desktop.
- **A run that failed** · `failed` · Needs plugin work · phone
  The failed step keeps its error. No later step ran. Try again starts a new run.
- **A run that failed** · `failed` · Needs plugin work · tablet
  The same moment on a tablet.
- **A run that failed** · `failed` · Needs plugin work · desktop
  The same moment on a desktop.
- **A run that finished** · `done` · Needs plugin work · phone
  Every step with what it returned.
- **A run that finished** · `done` · Needs plugin work · desktop
  The same moment on a desktop.
- **What a step returned** · `said` · Needs plugin work · phone
  All of it as text, how long it took, and Change this step. It says so where the host cut it short.
- **What a step returned** · `said` · Needs plugin work · desktop
  The same moment on a desktop.
- **A step in a loop** · `loop` · Needs plugin work · phone
  One result for each item or round, in the order they ran.
- **A step in a loop** · `loop` · Needs plugin work · desktop
  The same moment on a desktop.
- **Its runs** · `runs` · Needs plugin work · phone
  From the options: newest first, with what set each off and how it stands. A tap opens one.
- **Its runs** · `runs` · Needs plugin work · desktop
  The same moment on a desktop.
- **Delete** · `delete` · Needs plugin work · phone
  Asked once. Its runs go with it.

## Rules

- **It can’t run half made.** A step says what it still needs in its own row, the header counts them, and until none are left Try it and the switch stay off.
- **Turning it on is the permission.** It says what the automation may do, for which bots, with nobody asked, before it turns on. Try it on one that is off asks the same first.
- **Nothing gets lost.** A step no way out leads to stands at the foot of the list, under “Nothing leads here yet”.
- **A result is text.** What a step returned is never drawn as HTML or markdown.
- **A run is read where it was made.** The same list, drawing the automation as it ran, with what each step returned. Back leaves the run for the steps, and Change this step opens that step’s settings.
- **A step reads only what has surely run.** It offers the results every way to it has made, and inside For each the current item.
- **A way out never closes a circle.** Only a loop’s body goes back, and only to its loop.
- **A server not read yet, or that failed, has Load tools.** It connects that server once and says it is loading.
- **Unattended steps ask nobody.** A tool that needs your OK fails its step.
- **The map lays itself out.** The main line runs down, a branch or a loop’s body stands beside it, a way back runs up beside it.
- **Bots are coins, the rest are tiles,** so what thinks and what doesn’t never look alike.
- **Only a running line moves.** It stands still under reduced motion.
- The map is React Flow (`@xyflow/react`, MIT), from the makers of the library n8n’s editor uses. Its small credit stays on the map: the licence doesn’t require it, but its makers ask anyone who removes it to subscribe.

## Words

- **When:** what starts it. Manual trigger, or a Timer.
- **Step:** a tool, a question to a bot, a piece of code, an If, For each or Repeat until.
- **Way out:** where a step goes next. Only If, For each and Repeat until have two.
- **Input:** a fixed value, an earlier step’s result, or the current item of For each.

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
- **It was a second machine beside AFK.** Here a step is a tool call, a question to a bot or a piece of code, and nothing has stages.
- **Every bug report had to speak its words.** There are four: when, step, way out, input.
- **It copied the workflow onto each task.** A run keeps the automation as it ran, only to show what happened.

AFK stays as it is: one prompt, one run.
