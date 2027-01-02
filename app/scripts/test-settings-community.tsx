/**
 * Settings › Community: a signed-in account joins from Settings, draws its standing rows, edits a
 * minted board name through the board's name route and can switch to the GitHub login proved for it.
 * Signed out, Settings draws no Community row or page.
 */
import assert from "node:assert/strict"
import test, { afterEach } from "node:test"
import { act } from "react"

import type { Me } from "@/lib/community"
import { refreshAccount, startAccountSession } from "@/lib/account-session"
import { SettingsList, SettingsPage } from "@/screens/settings-place"
import { click, find, leave, mount, settle, until } from "./component-kit"

const realFetch = globalThis.fetch

interface Call {
  url: string
  method: string
  body: unknown
}

interface Server {
  calls: Call[]
  me: Me
  refuseName: boolean
  /** The public board; undefined is a site that can't answer. */
  board?: unknown
}

const b64 = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url")

const TOKEN = [
  b64({ alg: "HS256" }),
  b64({
    sub: "u1",
    email: "ada@example.com",
    exp: Math.floor(Date.now() / 1000) + 3600,
    user_metadata: { full_name: "Ada Lovelace" },
    app_metadata: { provider: "github" },
  }),
  "sig",
].join(".")

function clearCookie() {
  document.cookie = "nf_jwt=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT"
  document.cookie = "nf_refresh=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT"
}

function signedInCookie() {
  document.cookie = `nf_jwt=${encodeURIComponent(TOKEN)}; path=/`
}

function server(me: Me): Server {
  const state: Server = { calls: [], me, refuseName: false }
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { "Content-Type": "application/json" },
    })
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    const method = (init?.method ?? "GET").toUpperCase()
    let body: unknown
    if (typeof init?.body === "string") {
      try {
        body = JSON.parse(init.body)
      } catch {
        body = init.body
      }
    }
    state.calls.push({ url, method, body })
    const route = new URL(url, "http://localhost").searchParams.get("route") ?? ""
    if (url.includes("/.netlify/identity/settings")) return json({ external: { github: true } })
    if (url.includes("/.netlify/identity/user"))
      return json({
        id: "u1",
        email: "ada@example.com",
        user_metadata: { full_name: "Ada Lovelace" },
        app_metadata: { provider: "github" },
      })
    if (url.includes("/.netlify/functions/account") && route === "owner")
      return json({ owner: "acc-1" })
    if (url.includes("/.netlify/functions/community")) {
      if (route === "me" && method === "GET") return json(state.me)
      if (route === "board")
        return state.board ? json(state.board) : json({ error: "No board" }, 503)
      if (route === "join" && method === "POST") {
        state.me = {
          joined: true,
          login: "ada",
          via: "github",
          totals: { today: 1200, week: 3400, month: 9900 },
        }
        return json(state.me)
      }
      if (route === "leave" && method === "POST") {
        state.me = { joined: false }
        return json(state.me)
      }
      if (route === "name" && method === "POST") {
        if (state.refuseName) return json({ error: "That name is taken" }, 409)
        const login = (body as { login?: string })?.login ?? ""
        state.me =
          state.me.joined === true
            ? {
                ...state.me,
                login,
                via: login === state.me.github ? "github" : state.me.via,
              }
            : state.me
        return json(state.me)
      }
    }
    return json({})
  }) as typeof fetch
  return state
}

async function clearDevice() {
  localStorage.clear()
  clearCookie()
  await act(async () => undefined)
}

afterEach(async () => {
  globalThis.fetch = realFetch
  await clearDevice()
})

async function settleAccount() {
  startAccountSession()
  await act(async () => {
    await refreshAccount()
  })
  await settle()
}

const exactly = (words: string) =>
  [...document.querySelectorAll("button")].filter((b) => b.textContent?.trim() === words)
/** The page's own row: Join for a visitor, Manage for a member. */
const joinRow = () => exactly("Join")[0] ?? null
const placeRow = () => exactly("Manage")[0] ?? null

async function joinBoard() {
  await click(joinRow())
  assert.match(
    find('[role="dialog"]')?.textContent ?? "",
    /Never shared: messages, prompts, files, repos, projects, session titles or your email\./,
    "what joining shares is said before it joins",
  )
  await click(exactly("Join").at(-1) ?? null)
  await until(() => Boolean(placeRow()), "the row becomes the member's place")
  await leave()
}

async function typeInto(input: Element | null, text: string) {
  assert.ok(input, "the Name field is on screen")
  const field = input as HTMLInputElement
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(field, text)
    field.dispatchEvent(new Event("input", { bubbles: true }))
  })
  await settle()
}

const buttonIncluding = (words: string) =>
  [...document.querySelectorAll("button")].find((one) => one.textContent?.includes(words)) ?? null

test("Community joins from Settings and draws the standing rows", async () => {
  await clearDevice()
  signedInCookie()
  const state = server({ joined: false })
  await settleAccount()

  const opened: string[] = []
  await mount(<SettingsList onOpen={(id) => opened.push(id)} />, async () => {
    await until(
      () => Boolean(buttonIncluding("Community")),
      "Settings lists Community while signed in",
    )
    await click(buttonIncluding("Community"))
    assert.deepEqual(opened, ["community"])
  })

  await mount(
    <SettingsPage section="community" onOpen={() => undefined} onBack={() => undefined} />,
    async () => {
      await until(() => Boolean(joinRow()), "the Community page offers Join")
      const openBoard = find('a[aria-label="Open the leaderboard"]')
      assert.ok(openBoard, "the Community header carries a link icon to the leaderboard")
      assert.equal(openBoard?.getAttribute("href"), "https://hermesgots.dev/community")
      assert.equal(openBoard?.getAttribute("target"), "_blank")
      await click(joinRow())
      assert.ok(!state.calls.some((one) => one.url.includes("route=join")), "asking joins nothing")
      await click(buttonIncluding("Cancel"))
      await leave()
      await joinBoard()
      await until(() => (document.body.textContent ?? "").includes("1.2K"), "the standing draws")
      const text = document.body.textContent ?? ""
      assert.match(text, /Today/)
      assert.match(text, /7 days/)
      assert.match(text, /30 days/)
      assert.match(text, /3\.4K/)
      assert.match(text, /9\.9K/)
      assert.match(text, /@ada/)
      assert.doesNotMatch(text, /Never shared:/, "sharing notes give way to the standing")
      assert.ok(
        state.calls.some(
          (one) =>
            one.method === "POST" &&
            one.url.includes("/community") &&
            one.url.includes("route=join"),
        ),
        "joining asks the board",
      )
    },
  )
})

test("a minted board name saves through Settings", async () => {
  await clearDevice()
  signedInCookie()
  const state = server({
    joined: true,
    login: "gots-abc123",
    via: "google",
    minted: true,
    totals: { today: 10, week: 20, month: 30 },
  })
  state.board = boardWith(["grace", 9_000])
  await settleAccount()

  await mount(
    <SettingsPage section="community" onOpen={() => undefined} onBack={() => undefined} />,
    async () => {
      await until(() => Boolean(placeRow()), "the reader's place draws")
      await click(placeRow())
      assert.match(document.body.textContent ?? "", /@gots-abc123/)
      await click(buttonIncluding("Name on the board"))
      await until(
        () => Boolean(document.querySelector('input[aria-label="Name"]')),
        "the name form opens",
      )
      state.refuseName = true
      await typeInto(document.querySelector('input[aria-label="Name"]'), "ada")
      await click(buttonIncluding("Save"))
      await until(
        () => find('[role="alert"]')?.textContent === "That name is taken",
        "the board's refusal stands beside the form",
      )
      state.refuseName = false
      await click(buttonIncluding("Save"))
      await leave()
      assert.match(document.body.textContent ?? "", /@ada/)
      assert.equal(
        document.querySelector('input[aria-label="Name"]'),
        null,
        "a saved name closes the form",
      )
    },
  )
  assert.ok(
    state.calls.some(
      (one) =>
        one.method === "POST" &&
        one.url.includes("/community") &&
        one.url.includes("route=name") &&
        (one.body as { login?: string })?.login === "ada",
    ),
    "saving posts the board's name route",
  )
})

test("Community stays hidden while signed out", async () => {
  await clearDevice()
  const state = server({ joined: false })
  await settleAccount()

  await mount(<SettingsList onOpen={() => undefined} />, async () => {
    await settle()
    assert.equal(buttonIncluding("Community"), null, "signed out Settings lists no Community row")
  })
  await mount(
    <SettingsPage section="community" onOpen={() => undefined} onBack={() => undefined} />,
    async () => {
      await settle()
      assert.equal(joinRow(), null, "the Community page offers nothing signed out")
      assert.equal(placeRow(), null)
    },
  )
  assert.equal(
    state.calls.some((one) => one.url.includes("/.netlify/functions/community")),
    false,
    "signed out Community asks the board nothing",
  )
})

const groupTitles = () => {
  const settings = find('section[aria-label="Settings"]')
  assert.ok(settings, "the Settings list is drawn")
  const groups = [...settings.querySelectorAll(":scope > section")]
  return {
    groups,
    titles: groups.map((group) => group.querySelector("h3")?.textContent ?? ""),
    buttons: (group: Element) => [...group.querySelectorAll("button")],
  }
}

test("This device comes first and Account with Community second", async () => {
  await clearDevice()
  signedInCookie()
  server({ joined: false })
  await settleAccount()

  await mount(<SettingsList onOpen={() => undefined} />, async () => {
    await until(
      () => Boolean(buttonIncluding("Community")),
      "Settings lists Community while signed in",
    )
    const { groups, titles, buttons } = groupTitles()
    assert.deepEqual(titles, ["This device", "Account"])
    const signedInText = document.body.textContent ?? ""
    assert.doesNotMatch(
      signedInText,
      /Native Push Notifications|Community Leaderboard|Frequently Asked Questions/,
    )
    const account = buttons(groups[1]).map((one) => one.textContent ?? "")
    assert.equal(account.length, 2, "Account and Community are the account group")
    assert.match(account[0], /^Account/)
    assert.match(account[1], /^Community/)
    const device = buttons(groups[0])
      .map((one) => one.textContent ?? "")
      .join(" | ")
    assert.match(device, /Hosts/)
    assert.match(device, /Appearance/)
    assert.doesNotMatch(device, /Community/)
  })
})

test("signed out Settings shows the Sign in card, never a separate Account row", async () => {
  await clearDevice()
  server({ joined: false })
  await settleAccount()

  await mount(<SettingsList onOpen={() => undefined} />, async () => {
    await until(
      () => Boolean(buttonIncluding("Sign in with GitHub")),
      "Settings offers sign-in inline",
    )
    const { groups, titles, buttons } = groupTitles()
    assert.deepEqual(titles, ["This device", "Sign in", "Frequently Asked Questions"])
    const signIn = buttons(groups[1]).map((one) => one.textContent ?? "")
    assert.deepEqual(signIn, ["Sign in with GitHub"], "one button per enabled provider")
    const card = groups[1].textContent ?? ""
    assert.match(card, /Native Push Notifications/)
    assert.match(card, /Community Leaderboard/)
    assert.doesNotMatch(
      card,
      /Android push while|Opt in to share/,
      "the two extras carry no subtitles",
    )
    const leaderboard = groups[1].querySelector(
      'a[href="https://hermesgots.dev/community"][aria-label="Open the community leaderboard"]',
    )
    assert.ok(leaderboard, "Community Leaderboard carries a link icon to the board")
    assert.equal(leaderboard?.getAttribute("target"), "_blank")
    const faq = groups[2].textContent ?? ""
    assert.match(faq, /Why should I sign in\?/)
    assert.match(faq, /Is my data synced\?/)
    assert.match(faq, /What happens when I sign out\?/)
    assert.match(faq, /Native Push Notifications/)
    assert.equal(buttonIncluding("Account"), null, "signed out has no Account row")
    assert.equal(buttonIncluding("Community"), null, "signed out has no Community row")
  })
})

test("the GitHub name row shows the login GitHub proved", async () => {
  await clearDevice()
  signedInCookie()
  const state = server({
    joined: true,
    login: "gots-abc123",
    via: "google",
    minted: true,
    github: "ada-lovelace",
    totals: { today: 10, week: 20, month: 30 },
  })
  await settleAccount()

  await mount(
    <SettingsPage section="community" onOpen={() => undefined} onBack={() => undefined} />,
    async () => {
      await until(() => Boolean(placeRow()), "the reader's place draws")
      await click(placeRow())
      await until(
        () => Boolean(buttonIncluding("Show your GitHub name instead")),
        "the GitHub name row draws",
      )
      assert.match(document.body.textContent ?? "", /@ada-lovelace/)
      await click(buttonIncluding("Show your GitHub name instead"))
      await until(
        () => !buttonIncluding("Show your GitHub name instead"),
        "the row goes once the board shows that login",
      )
      assert.ok(
        state.calls.some(
          (one) =>
            one.method === "POST" &&
            one.url.includes("/community") &&
            one.url.includes("route=name") &&
            (one.body as { login?: string })?.login === "ada-lovelace",
        ),
        "the row asks for the proved GitHub login",
      )
    },
  )
})

const row = (login: string, total: number) => ({
  login,
  total,
  models: { "claude-opus-5-5": total },
  others: 0,
})

/** A board as the site serves it: the same people in each period, with more tokens in a longer one. */
const boardWith = (...people: [login: string, tokens: number][]) => {
  const period = (times: number) => ({
    topModels: ["claude-opus-5-5"],
    tokens: people.map(([login, n]) => row(login, n * times)).sort((x, y) => y.total - x.total),
  })
  return {
    version: 5,
    updatedAt: 1,
    periods: { today: period(1), week: period(5), month: period(20) },
  }
}

const page = <SettingsPage section="community" onOpen={() => undefined} onBack={() => undefined} />
const shownName = () => find('[aria-label="Model breakdown"] h2')?.textContent
const words = () => document.body.textContent ?? ""
const ada = (today: number): Me => ({
  joined: true,
  login: "Ada",
  via: "github",
  totals: { today, week: today * 5, month: today * 20 },
})

test("the Community page opens on you with live towers", async () => {
  await clearDevice()
  signedInCookie()
  const state = server(ada(2_000))
  state.board = boardWith(["grace", 9_000], ["ada", 2_000])
  await settleAccount()
  await mount(page, async () => {
    await until(
      () => shownName() === "You",
      "the board opens on the reader, whatever their name's case",
    )
    assert.equal(document.querySelectorAll("[data-login]").length, 2)
    assert.match(words(), /Rank 2 of 2/)
    await click(buttonIncluding("grace"))
    assert.equal(shownName(), "grace")
    await click(buttonIncluding("Back to me"))
    assert.equal(shownName(), "You")
    assert.equal(find('dl[aria-label="Standing"]'), null, "the tower already says the totals")
    assert.ok(placeRow(), "the way off the board stays on the page")
  })
})

test("someone who hasn't joined explores the board, and leaving takes a member off it", async () => {
  await clearDevice()
  signedInCookie()
  const state = server({ joined: false })
  state.board = boardWith(["grace", 9_000])
  await settleAccount()
  await mount(page, async () => {
    await until(() => shownName() === "grace", "everyone else's towers are drawn")
    assert.equal(buttonIncluding("Back to me"), null)
    state.board = boardWith(["grace", 9_000], ["ada", 200])
    await joinBoard()
    await until(() => shownName() === "You", "joining reads the board again")
    state.board = boardWith(["grace", 9_000])
    await click(placeRow())
    await click(buttonIncluding("Leave the leaderboard"))
    await click(buttonIncluding("Cancel"))
    assert.ok(!state.calls.some((one) => one.url.includes("route=leave")), "Cancel leaves nothing")
    await click(buttonIncluding("Leave the leaderboard"))
    await click(exactly("Leave")[0] ?? null)
    await leave()
    await until(() => shownName() === "grace", "leaving reads it again too")
    assert.ok(joinRow())
  })
})

test("a failed board says so and offers Retry", async () => {
  await clearDevice()
  signedInCookie()
  const state = server(ada(1_200))
  await settleAccount()
  await mount(page, async () => {
    await until(() => words().includes("Couldn’t read the leaderboard."), "the failure is said")
    assert.equal(document.querySelectorAll("[data-login]").length, 0, "no one is made up")
    assert.match(words(), /1\.2K/, "the reader's own totals stay")
    assert.ok(placeRow())
    state.board = boardWith(["ada", 1_200])
    await click(buttonIncluding("Retry"))
    await until(() => shownName() === "You", "Retry reads it")
    assert.match(words(), /You’re the only person in this period/)
  })
})

test("a member with no tower is told why, and never drawn as a zero", async () => {
  const cases: [Me, unknown, RegExp][] = [
    [ada(0), boardWith(["grace", 9_000]), /Awaiting your first report/],
    [ada(10), boardWith(["grace", 9_000]), /Your tower is on its way/],
    [
      ada(10),
      boardWith(...Array.from({ length: 50 }, (_, i): [string, number] => [`p${i}`, 9_000 + i])),
      /You’re below the top 50/,
    ],
    [
      // More than the last of the 50 has: the board is only behind.
      ada(20_000),
      boardWith(...Array.from({ length: 50 }, (_, i): [string, number] => [`p${i}`, 9_000 + i])),
      /Your tower is on its way/,
    ],
    [
      { ...ada(0), totals: { today: 0, week: 0, month: 400 } } as Me,
      boardWith(["grace", 9_000]),
      /Nothing counted for you in the last 7 days/,
    ],
  ]
  for (const [me, board, expected] of cases) {
    await clearDevice()
    signedInCookie()
    const state = server(me)
    state.board = board
    await settleAccount()
    await mount(page, async () => {
      await until(() => expected.test(words()), String(expected))
      assert.equal(find('[data-login="ada"]'), null)
      assert.notEqual(shownName(), "You")
    })
  }
})

test("an empty board says no one has a count", async () => {
  await clearDevice()
  signedInCookie()
  const state = server({ joined: false })
  state.board = boardWith()
  await settleAccount()
  await mount(page, async () => {
    await until(() => /No one has a count in the last 7 days yet/.test(words()), "it is said")
    assert.ok(joinRow())
  })
})
