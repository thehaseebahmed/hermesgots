/**
 * A place left and come back to before its host answered asks again at once. The first ask was
 * called off with the page, so waiting on it left the list on its skeleton until the next round, a
 * minute later.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { act, useState } from "react"

import { useHostList, type ListCache } from "@/screens/host-list"
import { click, find, mount, settle, until } from "./component-kit"

const host = { baseUrl: "https://h.invalid/v1", apiKey: "k" }
const cache: ListCache<string, never> = new Map()
const answers: ((items: string[]) => void)[] = []

function Place() {
  const [onScreen, setOnScreen] = useState(true)
  const list = useHostList<string, never>(host, cache, {
    onScreen,
    busy: () => false,
    step: async () => {
      const items = await new Promise<string[]>((resolve) => answers.push(resolve))
      return (was) => ({ ...was, items })
    },
  })
  return <button onClick={() => setOnScreen(!onScreen)}>{list.held?.items?.join()}</button>
}

test("a place come back to before its host answered reads its list again", async () => {
  await mount(<Place />, async () => {
    await until(() => answers.length === 1, "the place asks as it opens")
    await click(find("button")) // left
    await click(find("button")) // and come back to
    await until(() => answers.length === 2, "coming back asks again at once")
    await act(async () => answers[0](["old"]))
    await act(async () => answers[1](["new"]))
    await settle()
    assert.equal(document.body.textContent, "new")
  })
})
