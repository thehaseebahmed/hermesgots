/**
 * A run that waits on the user: a question the agent asked, or a command that needs approval. On
 * Hermes 0.22.5 each is a prompt in the run's status (`pending_controls`) and an event, answered
 * through Hermes's own `POST /v1/runs/{id}/{approval,clarify}` with exactly `{request_id,
 * execution_generation, choice | answer}`. A device that follows the run sees the request arrive on
 * its events; one that only watches finds it on the status, a read that is not a subscription.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { toast } from "sonner"

import { fakeHost, type Ask, type Series } from "./chat-next-host.ts"
import {
  deviceDatabase,
  eventually,
  openDevice,
  sendFrom,
  showsEverything,
  turn,
  wait,
  type Device,
  type Host,
  withDevice,
} from "./chat-next-devices.tsx"
import { WAITING_ON_ANSWER } from "@/lib/format"
import { AppPrompt } from "@/chat-next/app-view"
import { storeFor } from "@/chat-next/store"
import type { SessionDb } from "@/lib/db"
import { pagesRow } from "./component-kit.tsx"

const TEA: Ask = {
  question: "Which do you prefer?",
  choices: ["tea", "coffee"],
  multi_select: false,
}
const asking = { text: "Which do you prefer?", choices: ["tea", "coffee"] }

const setUp = (name: string) => {
  const host = fakeHost(`gots-waiting-${name}`, { plugin: true })
  return host
}

/**
 * A host that keeps no replay of a prompt's request: it goes only to the subscribers there when it
 * was made, so a device that opens the chat afterwards has the run's status to read it from — what
 * a phone coming back to a waiting run meets.
 */
const withholding = (name: string) =>
  fakeHost(`gots-withheld-${name}`, { plugin: true, withhold: true })

/** Another device answering: a request straight to the host, with no screen of ours involved. */
const answerElsewhere = (run: string, prompt_id: string, answer: string) =>
  fetch(`http://hermes.test/v1/runs/${run}/clarify`, {
    method: "POST",
    body: JSON.stringify({ request_id: prompt_id, execution_generation: 1, answer }),
  })

/** Another device stopping it: the run ends as cancelled and its stream closes. */
const stopElsewhere = (run: string) =>
  fetch(`http://hermes.test/v1/runs/${run}/stop`, { method: "POST" })

const questionOf = (device: Device) => device.waiting().question

/** An open chat's pace between turns: slow enough that a poll cannot take back what a test is looking at. */
const SLOW = { pollMs: 5_000, idleMs: 5_000 }

const waitingOn = async (host: Host, device: Device) => {
  await eventually(
    () => assert.deepEqual(questionOf(device), asking),
    "the question, and its form",
    200,
  )
  await eventually(
    () => assert.ok(host.asked.eventReads > 0),
    "the run's events are being read",
    200,
  )
}

test.describe("a question the agent asked", () => {
  test("the device that sent the turn sees it arrive, answers it, and the run carries on", async () => {
    const host = setUp("q-here")
    await withDevice(openDevice(host), async (phone) => {
      const run = await sendFrom(phone, host, "go")
      const prompt_id = run.ask(TEA)
      await eventually(
        () => assert.deepEqual(questionOf(phone), asking),
        "the question, with its choices",
      )
      await phone.choose("tea")
      await eventually(
        () =>
          assert.deepEqual(host.answers, [
            { run: host.latest.id, prompt_id, generation: 1, answer: "tea" },
          ]),
        "the host was given the answer in the shape it takes",
      )
      await eventually(
        () => assert.equal(questionOf(phone), undefined),
        "the card goes once answered",
      )
      run.say("\n\nTea it is.")
      run.finish("Tea it is.")
      await showsEverything(phone, host, "the turn, with the question and its answer")
    })
  })

  test("a second question after the first replaces the card", async () => {
    const host = setUp("q-two")
    await withDevice(openDevice(host), async (phone) => {
      const run = await sendFrom(phone, host, "go")
      run.ask(TEA)
      await eventually(() => assert.deepEqual(questionOf(phone), asking), "the first question")
      await phone.choose("tea")
      await eventually(() => assert.equal(questionOf(phone), undefined), "the first card goes")
      run.ask({ question: "Sugar?", choices: ["yes", "no"], multi_select: false })
      await eventually(
        () => assert.deepEqual(questionOf(phone), { text: "Sugar?", choices: ["yes", "no"] }),
        "the second question, as its own card",
      )
      await phone.choose("no")
      run.finish("Tea, no sugar.")
      await showsEverything(phone, host, "both questions and their answers")
    })
  })

  test("a device that only watches finds it on the run's status and can answer it", async () => {
    const host = setUp("q-watch")
    const run = host.startElsewhere("from the laptop")
    run.ask(TEA)
    await withDevice(openDevice(host), async (phone) => {
      await eventually(
        () => assert.deepEqual(questionOf(phone), asking),
        "the question, read from status",
      )
      await phone.choose("coffee")
      await eventually(() => assert.equal(host.answers.length, 1), "the host was given the answer")
      run.finish("Coffee it is.")
      await showsEverything(phone, host, "the turn, with the question and its answer")
    })
  })

  test("a device that was away finds the question waiting when it comes back", async () => {
    const host = setUp("q-away")
    await withDevice(openDevice(host), async (phone) => {
      const run = host.startElsewhere("while away")
      run.ask(TEA)
      await phone.returns()
      await eventually(() => assert.deepEqual(questionOf(phone), asking), "the question")
    })
  })

  test("a device reloaded while the run waits shows the question again", async () => {
    const host = setUp("q-reload")
    await withDevice(openDevice(host), async (before) => {
      const run = await sendFrom(before, host, "go")
      run.ask(TEA)
      await eventually(() => assert.deepEqual(questionOf(before), asking), "the question first")
    })
    await withDevice(openDevice(host), async (after) => {
      await eventually(() => assert.deepEqual(questionOf(after), asking), "the question again")
    })
  })

  test("a question another device answered goes from the screen without being answered here", async () => {
    const host = setUp("q-taken")
    const run = host.startElsewhere("from the laptop")
    const prompt_id = run.ask(TEA)
    await withDevice(openDevice(host), async (phone) => {
      await eventually(() => assert.deepEqual(questionOf(phone), asking), "the question")
      await answerElsewhere(host.latest.id!, prompt_id, "tea")
      await eventually(() => assert.equal(questionOf(phone), undefined), "the card goes")
      run.finish("Tea it is.")
      await showsEverything(phone, host, "the turn, with the answer the other device gave")
    })
  })
})

test.describe("a run already waiting when the chat opens", () => {
  test("a question the events never carried is read off the run's status", async () => {
    const host = withholding("q-status")
    const run = host.startElsewhere("from the laptop")
    run.ask(TEA)
    await withDevice(openDevice(host), async (phone) => {
      await eventually(
        () => assert.deepEqual(questionOf(phone), asking),
        "the question, read from the run's status",
        200,
      )
      await phone.choose("coffee")
      await eventually(() => assert.equal(host.answers.length, 1), "the host was given the answer")
      run.finish("Coffee it is.")
      await showsEverything(phone, host, "the turn, with the question and its answer")
    })
  })

  test("an approval the events never carried is read off the run's status", async () => {
    const host = withholding("a-status")
    const run = host.startElsewhere("from the laptop")
    run.requestApproval("rm -rf /tmp/x", "delete in root path")
    await withDevice(openDevice(host), async (phone) => {
      await eventually(
        () =>
          assert.deepEqual(phone.waiting().approval, {
            command: "rm -rf /tmp/x",
            choices: ["once", "deny", "session", "always"],
          }),
        "the command, read from the run's status",
        200,
      )
      await phone.approve("deny")
      await eventually(
        () => assert.equal(host.approvals.length, 1),
        "the host was given the choice",
      )
      run.finish("It was denied.")
      await showsEverything(phone, host, "the turn, the denied call counted")
    })
  })

  test("a wait is read a few times at most, however long it stands", async () => {
    const host = setUp("q-quiet")
    const run = host.startElsewhere("from the laptop")
    run.ask(TEA)
    await withDevice(openDevice(host), async (phone) => {
      await eventually(() => assert.deepEqual(questionOf(phone), asking), "the question's form")
      const read = host.asked.transcript
      await wait(1_000)
      const asked = host.asked.transcript - read
      assert.ok(asked >= 1, "the wait is read for its rows")
      // The read when the wait was learned and its four tries; the baseline can be taken before the
      // first of them has landed on a loaded runner, so all five can fall inside the second.
      assert.ok(asked <= 5, `and a few times over while they are owed (${asked} reads)`)
      assert.deepEqual(questionOf(phone), asking, "and the form stands")
    })
  })

  /**
   * A reply this device watched that stops on a question still says what it cost, under the reply:
   * the read that lands the waiting turn's rows must not take the measurement with it.
   */
  test("a reply that asks a question keeps what it cost", async () => {
    const host = setUp("q-cost")
    await withDevice(openDevice(host), async (phone) => {
      const run = await sendFrom(phone, host, "how much room is /var/log taking?")
      run.tool("terminal", "du -sh /var/log", '{"exit_code": 0}')
      run.ask(TEA)
      await eventually(() => assert.deepEqual(questionOf(phone), asking), "the question's form")
      await phone.choose("tea")
      run.finish("Tea it is.")
      await showsEverything(phone, host, "the turn, with the question and its answer")
      const store = storeFor(phone.database, host.session)
      await store.loaded()
      assert.equal(
        Object.keys(store.get().stats ?? {}).length,
        1,
        "the reply's cost is kept for the row that opened the turn",
      )
    })
  })

  /** The link fails the read the open makes, so the turn can only arrive on a later one. */
  test("a read that failed at open still lands the turn that asked", async () => {
    const host = setUp("q-stale")
    const database = await withDevice(openDevice(host), async (before) => {
      await turn(
        before,
        host,
        "how much room is /var/log taking?",
        "Here's where the space is going.",
        6,
      )
      await showsEverything(before, host, "the first turn, as the device saw it")
      return before.database
    })

    const run = host.startElsewhere("ask me which logs count as old")
    run.tool("terminal", "du -sh /var/log/*", '{"exit_code": 0}')
    run.ask(TEA)

    const broken = host.fail(0)
    await withDevice(openDevice(host, { database }), async (phone) => {
      await eventually(() => assert.deepEqual(questionOf(phone), asking), "the question's form")
      broken.fix()
      await showsEverything(phone, host, "the turn that asked, drawn beside the question")
    })
  })

  // The follow ends without the run ending: a phone asleep, a host dropping a slow subscriber, a
  // network that goes. The question is the run's to settle, so the form must outlive the socket.
  test("the stream dies with the question still owed, and the form stays up", async () => {
    const host = withholding("q-drop")
    const run = host.startElsewhere("from the laptop")
    run.ask(TEA)
    await withDevice(openDevice(host, SLOW), async (phone) => {
      await waitingOn(host, phone)
      const read = host.asked.eventReads
      host.dropConnections()
      await wait(300)
      assert.deepEqual(questionOf(phone), asking, "the form outlives the stream that brought it")
      assert.equal(phone.alert(), undefined, "and nothing says the page failed")
      await eventually(
        () => assert.ok(host.asked.eventReads > read),
        "the page rejoins the run once its poll comes round",
        1_000,
      )
    })
  })

  test("a stream that breaks mid-read leaves the form up too", async () => {
    const host = withholding("q-break")
    const run = host.startElsewhere("from the laptop")
    run.ask(TEA)
    await withDevice(openDevice(host, SLOW), async (phone) => {
      await waitingOn(host, phone)
      host.breakConnections()
      await wait(300)
      assert.deepEqual(questionOf(phone), asking, "a read that died settles nothing")
    })
  })

  test("a run stopped while the stream is gone takes the form with it", async () => {
    const host = withholding("q-stopped")
    const run = host.startElsewhere("from the laptop")
    run.ask(TEA)
    await withDevice(openDevice(host), async (phone) => {
      await waitingOn(host, phone)
      host.dropConnections()
      await stopElsewhere(host.latest.id!)
      await eventually(
        () => assert.equal(questionOf(phone), undefined),
        "the form goes once the host holds no run",
        1_000,
      )
    })
  })

  test("a message sent while the prompt waits is turned down in the app's own words", async () => {
    const host = withholding("q-send")
    const run = host.startElsewhere("from the laptop")
    run.ask(TEA)
    await withDevice(openDevice(host, SLOW), async (phone) => {
      await waitingOn(host, phone)
      const started = host.asked.runs
      await phone.send("never mind")
      await eventually(
        () => assert.equal(phone.unsent()[0]?.reason, WAITING_ON_ANSWER),
        "the row says what the refusal means",
        200,
      )
      assert.equal(phone.alert(), undefined, "and nothing above the thread repeats it")
      assert.equal(host.asked.runs, started, "no turn was started")
      assert.equal(phone.draft(), "", "nothing is handed back to the field")
      assert.deepEqual(
        phone.unsent().map((row) => row.text),
        ["never mind"],
        "the message stays where it was sent, marked not sent",
      )
      assert.deepEqual(questionOf(phone), asking, "the form is still there to answer")
    })
  })
})

test("an answer the host refuses leaves the app's question card answerable again", async () => {
  const host = setUp("q-refused")
  await withDevice(openDevice(host, { Prompt: AppPrompt }), async (phone) => {
    const real = globalThis.fetch
    let refusals = 1
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) =>
      new URL(String(input)).pathname.endsWith("/clarify") && refusals-- > 0
        ? new Response(JSON.stringify({ error: { message: "Try again." } }), { status: 500 })
        : real(input, init)) as typeof fetch
    try {
      const run = await sendFrom(phone, host, "go")
      const prompt_id = run.ask(TEA)
      await eventually(() => assert.ok(phone.button("tea")), "the app's card asks")
      await phone.press("tea")
      await phone.press("Send")
      await eventually(
        () => assert.equal(phone.button("Send")?.disabled, false),
        "a refused answer can be sent again",
        200,
      )
      assert.deepEqual(host.answers, [], "the host took nothing")
      await phone.press("Send")
      await eventually(
        () =>
          assert.deepEqual(host.answers, [
            { run: host.latest.id, prompt_id, generation: 1, answer: "tea" },
          ]),
        "and the second press lands",
      )
    } finally {
      globalThis.fetch = real
    }
  })
})

test("a refusal that is not a waiting bot draws the host's own words", async () => {
  const host = setUp("q-blocked")
  await withDevice(openDevice(host, SLOW), async (phone) => {
    const answer = globalThis.fetch
    const said: string[] = []
    const original = toast.error
    toast.error = ((message: unknown) => {
      said.push(String(message))
    }) as typeof toast.error
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) =>
      new URL(String(input)).pathname === "/v1/runs" && init?.method === "POST"
        ? new Response(
            JSON.stringify({
              error: { message: "This workspace is blocked.", code: "workspace_blocked" },
            }),
            { status: 409 },
          )
        : answer(input, init)) as typeof fetch
    try {
      await phone.send("never mind")
      await eventually(
        () => assert.equal(phone.unsent()[0]?.reason, "This workspace is blocked."),
        "the host's own reason is what the row says",
        200,
      )
      assert.equal(phone.alert(), undefined, "and nothing above the thread repeats it")
      assert.deepEqual(said, [], "and nothing said in passing")
      assert.equal(phone.waiting().clarify, undefined, "and no form was put up for it")
    } finally {
      globalThis.fetch = answer
      toast.error = original
    }
  })
})

test.describe("a command that needs approval", () => {
  const COMMAND = "rm -rf /tmp/gots-approval-fixture-does-not-exist"
  const asked = { command: COMMAND, choices: ["once", "deny", "session", "always"] }

  test("the device that sent the turn sees it, denies it, and the run carries on", async () => {
    const host = setUp("a-here")
    await withDevice(openDevice(host), async (phone) => {
      const run = await sendFrom(phone, host, "go")
      run.requestApproval(COMMAND, "delete in root path")
      await eventually(
        () => assert.deepEqual(phone.waiting().approval, asked),
        "the command and its choices",
      )
      await phone.approve("deny")
      await eventually(
        () => assert.deepEqual(host.approvals, [{ run: host.latest.id, choice: "deny" }]),
        "the host was given the answer in the shape it takes",
      )
      await eventually(() => assert.equal(phone.waiting().approval, undefined), "the card goes")
      run.finish("It was denied.")
      await showsEverything(phone, host, "the turn, the denied call counted")
    })
  })

  test("a device that only watches finds it on the run's status and can answer it", async () => {
    const host = setUp("a-watch")
    const run = host.startElsewhere("from the laptop")
    run.requestApproval(COMMAND, "delete in root path")
    await withDevice(openDevice(host), async (phone) => {
      await eventually(
        () => assert.deepEqual(phone.waiting().approval, asked),
        "the command, read from status",
      )
      await phone.approve("once")
      await eventually(
        () => assert.equal(host.approvals.length, 1),
        "the host was given the answer",
      )
      run.finish("It ran.")
      await showsEverything(phone, host, "the turn, with the approved call counted")
    })
  })

  test("a device reloaded while the run waits shows the approval again", async () => {
    const host = setUp("a-reload")
    await withDevice(openDevice(host), async (before) => {
      const run = await sendFrom(before, host, "go")
      run.requestApproval(COMMAND, "delete in root path")
      await eventually(
        () => assert.deepEqual(before.waiting().approval, asked),
        "the command first",
      )
    })
    await withDevice(openDevice(host), async (after) => {
      await eventually(() => assert.deepEqual(after.waiting().approval, asked), "the command again")
    })
  })
})

test.describe("a call's questions, and the chat left while it asks them", () => {
  const CALL: Ask[] = [
    {
      question: "Which environment should this run against?",
      choices: ["staging", "production"],
      multi_select: false,
    },
    { question: "Which services are in scope?", choices: ["api", "web"], multi_select: false },
  ]

  /** The form the device keeps for a session, once the host's answer to it has been taken. */
  const keptForm = async (database: SessionDb, session: string) => {
    for (let tries = 0; tries < 20; tries++) {
      const record = await database.sessionStates.get(session)
      if (record?.clarifyForm?.delivered) return record.clarifyForm
      await wait(25)
    }
    return undefined
  }

  test("the answers given ahead go in after the chat is left and opened again", async () => {
    const host = setUp("q-call-kept")
    const database = deviceDatabase()
    let series: Series | undefined
    await withDevice(openDevice(host, { database, Prompt: AppPrompt }), async (before) => {
      const run = await sendFrom(before, host, "ask two")
      series = run.askSeries(CALL)
      await eventually(() => assert.ok(before.button("staging")), "the call's first question")
      await before.press("staging")
      await eventually(() => assert.ok(before.button("Next")), "the card's next page")
      pagesRow()
      await before.press("Next")
      await eventually(() => assert.ok(before.button("Next") === null), "the card's last page")
      await before.press("api")
      await eventually(() => assert.ok(before.button("Send")), "the card's send")
      await before.press("Send")
      await eventually(() => assert.equal(host.answers.length, 1), "the host took the first answer")
      // What the reader gave ahead is on the device — the form, and the marker the host's own answer
      // confirmed, never the send that was in flight when the page went.
      const kept = await keptForm(database, host.session)
      assert.ok(kept, "the form is kept on the device")
      assert.equal(kept.delivered, "q0", "with the question the host took")
      assert.equal(kept.taken.answeredPrompt, undefined, "and no unconfirmed marker beside it")
    })

    // The host thinks about the call's next question with the chat closed: the phone stepped out.
    series!.next()

    await withDevice(openDevice(host, { database, Prompt: AppPrompt }), async (after) => {
      await eventually(
        () =>
          assert.deepEqual(
            host.answers.map((one) => one.answer),
            ["staging", "api"],
            "the answer given ahead goes in with no tap",
          ),
        "the call's second answer",
      )
      await eventually(() => assert.equal(after.button("Send"), null), "nothing is left to press")
    })
    host.latest.run!.finish("Staging, api.")
  })
})
