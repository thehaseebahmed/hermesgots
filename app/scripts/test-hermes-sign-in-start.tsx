/** What `main.tsx` does first with a sign-in's return, apart since it starts the whole app. */
import assert from "node:assert/strict"
import test from "node:test"

test("the code leaves the address bar before anything else at start-up", async () => {
  history.replaceState(null, "", `/link/return#code=${"c".repeat(43)}&state=s&url=u`)
  document.body.innerHTML = '<div id="root"></div>'
  globalThis.fetch = async () => new Response("{}", { status: 404 })
  // Everything `main.tsx` imports, loaded first, so only what its own lines do is watched.
  for (const module of [
    "@/App",
    "@/lib/account-session",
    "@/lib/boot",
    "@/lib/chat-sync",
    "@/lib/desktop",
    "@/lib/hermes-sign-in",
    "@/lib/local",
    "@/lib/native",
    "@/lib/platform",
    "@/lib/press",
    "@/lib/push",
    "@/lib/reach",
    "@/lib/shared-records",
    "@/lib/sync",
    "@/lib/theme",
    "next-themes",
    "react-dom/client",
    "sonner",
  ])
    await import(module)

  /** The address's fragment at each thing start-up does: a timer, a listener, a read, a request. */
  const seen: string[] = []
  const watched = [
    [globalThis, "setTimeout"],
    [globalThis, "fetch"],
    [window, "addEventListener"],
    [Object.getPrototypeOf(localStorage), "getItem"],
  ] as [Record<string, (...args: unknown[]) => unknown>, string][]
  for (const [owner, name] of watched) {
    const real = owner[name]
    owner[name] = function (this: unknown, ...args: unknown[]) {
      seen.push(location.hash)
      return real.apply(this, args)
    }
  }

  await import("@/main")

  assert.ok(seen.length > 0, "start-up was watched")
  assert.deepEqual(seen.filter(Boolean), [])
  assert.equal(location.hash, "")
})
