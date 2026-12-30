/**
 * The host's own reports are the model's input, never the reader's words.
 *
 * Hermes writes a background process's completion — one process, a batch of them, or the watch
 * machinery's note — as a `user` row in place of the reader. The thread drops those rows, so
 * nothing opens a reply or a turn, and the answer the wake turn wrote draws as a message of its own.
 */
import assert from "node:assert/strict"
import test from "node:test"

import { toMessages } from "@/lib/history"
import type { SessionMessage } from "@/lib/hermes"

const row = (id: number, role: string, content: string | null, extra = {}) =>
  ({ id, role, content, ...extra }) as unknown as SessionMessage

const notice = (what: string) =>
  ({
    "one completion":
      "[IMPORTANT: Background process proc_1b09e4cc2f43 completed normally (exit code 0).\n" +
      "Command: cd ~/apps/penpot && docker compose pull\n" +
      "Output:\na4b15ce15012 Pull complete\n" +
      "]",
    "the gateway's coalesced batch":
      "[IMPORTANT: 2 background processes completed for this session.\n" +
      "Treat these results as one completion batch and send at most one consolidated user-facing response.]",
    "the watch machinery":
      "[IMPORTANT: Watch-pattern overflow: >200 matches in a minute for proc_9c1]",
  })[what] as string

test("a background process's notice draws no message of the user's", () => {
  for (const what of ["one completion", "the gateway's coalesced batch", "the watch machinery"]) {
    const messages = toMessages("c1", "s1", [
      row(1, "user", "pull the images in the background"),
      row(2, "assistant", "Pulling — I'll say when it's done."),
      row(3, "user", notice(what), { display_kind: "internal_notification" }),
      row(4, "assistant", "Pull finished; the exporter image is up to date."),
    ])
    // The reply the wake run wrote joins the reply above it, the way a subagent's delivery does in
    // this screen; what matters is that the host's own words are nowhere in the thread.
    assert.deepEqual(
      messages.map((message) => message.role),
      ["user", "assistant"],
      `${what}: the notice opens no message of its own`,
    )
    assert.equal(messages[0].content, "pull the images in the background", `${what}: the user's own words`)
    assert.match(
      String(messages[1].content),
      /^Pulling — I'll say when it's done\.\n\nPull finished; the exporter image is up to date\.$/,
      `${what}: only the replies draw`,
    )
  }
})

test("a message of the reader's that opens on the same words is still theirs", () => {
  const mine = "[IMPORTANT: my pull keeps dying — read the log before you answer.]"
  const messages = toMessages("c1", "s1", [row(1, "user", mine)])
  assert.deepEqual(
    messages.map((message) => [message.role, message.content]),
    [["user", mine]],
  )
})
