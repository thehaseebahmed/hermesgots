/**
 * How a device is notified, as a rule: which transports a build offers, which is in use, what the
 * app must hold before ntfy can be turned on, and where an ntfy notification's link goes.
 */
import assert from "node:assert/strict"
import test from "node:test"

import { PUSH_CATEGORIES, linkedPush } from "../src/lib/push-kinds.ts"
import {
  PUSH_TRANSPORTS,
  activeTransport,
  canChooseDelivery,
  mintTopic,
  ntfyTokenOk,
  ntfyPriorities,
  ntfyServer,
  ntfyTopicOk,
  transportsFor,
} from "../src/lib/push-transport.ts"
import { body, read } from "./push-source.mjs"

const apk = { native: true, firebase: true, web: false, signedIn: true }
const bare = { native: true, firebase: false, web: false, signedIn: true }
const page = { native: false, firebase: false, web: true, signedIn: false }

test("an APK without Firebase offers ntfy and nothing else", () => {
  assert.deepEqual(transportsFor(bare), ["ntfy"])
  assert.equal(activeTransport(bare), "ntfy")
  assert.equal(
    activeTransport(bare, "firebase"),
    "ntfy",
    "a pick this build can't carry falls to ntfy",
  )
})

test("a signed-out APK with Firebase offers ntfy alone", () => {
  const signedOut = { ...apk, signedIn: false }
  assert.deepEqual(transportsFor(signedOut), ["ntfy"])
  assert.equal(activeTransport(signedOut), "ntfy")
  assert.equal(
    activeTransport(signedOut, "firebase"),
    "ntfy",
    "a pick made before signing out falls to ntfy",
  )
})

test("a signed-in APK with Firebase offers Firebase first", () => {
  assert.deepEqual(transportsFor(apk), ["firebase", "ntfy"])
  assert.equal(activeTransport(apk), "firebase", "an install that predates the pick keeps Firebase")
  assert.equal(activeTransport(apk, "ntfy"), "ntfy")
})

test("the Delivery selector shows only for a signed-in APK with Firebase and ntfy", () => {
  assert.equal(canChooseDelivery(apk), true, "a signed-in Firebase APK can pick either")
  assert.equal(canChooseDelivery({ ...apk, signedIn: false }), false, "signed out has no selector")
  assert.equal(canChooseDelivery(bare), false, "a build without Firebase offers ntfy alone")
  assert.equal(canChooseDelivery(page), false, "a browser has no Firebase/ntfy choice")
  assert.equal(canChooseDelivery({ ...page, signedIn: true }), false)
})

test("a browser has Web Push or nothing", () => {
  assert.deepEqual(transportsFor(page), ["webpush"])
  assert.equal(activeTransport(page, "ntfy"), "webpush")
  assert.deepEqual(transportsFor({ ...page, signedIn: true }), ["webpush"])
  assert.deepEqual(transportsFor({ ...page, web: false }), [])
  assert.equal(activeTransport({ ...page, web: false }), undefined)
})

test("Settings reads the signed-in state for the delivery choice", () => {
  const push = read("push.ts")
  const settings = read("../screens/settings-place.tsx")
  assert.match(
    push,
    /useSyncExternalStore\(subscribeAccount, isSignedIn, isSignedIn\)/,
    "the transport hook follows signing in and out",
  )
  assert.match(
    push,
    /canChoose: canChooseDelivery\(env\)/,
    "the hook asks the delivery rule whether the selector shows",
  )
  assert.match(
    settings,
    /\{canChoose && <DeliveryRow transport=\{info\} offered=\{offered\} \/>\}/,
    "only a signed-in APK with both transports shows the delivery selector",
  )
})

test("signing out resets Firebase to ntfy and revokes its tokens", () => {
  const stop = body("stopFirebaseOnSignOut")
  assert.ok(stop, "stopFirebaseOnSignOut is in push.ts")
  const reset = stop.indexOf('pushTransport !== "ntfy"')
  const saved = stop.indexOf('saveSettings({ pushTransport: "ntfy" })')
  const disable = stop.indexOf("await disableNative(removeRecord)")
  assert.ok(reset >= 0, "sign-out checks the stored delivery choice")
  assert.ok(saved > reset, "and saves ntfy as the delivery choice")
  assert.ok(disable > saved, "then disables and revokes Firebase")
  const disableBody = body("disableNative")
  assert.ok(disableBody, "disableNative is in push.ts")
  assert.match(disableBody, /saveSettings\(\{ fcm: \{ \.\.\.fcm, on: false \} \}\)/)
  assert.match(disableBody, /unregisterNoticeKey/, "bots forget this phone's notice key")
  assert.match(disableBody, /push\.unregister\(\)/, "the local Firebase registration is removed")
  const session = read("account-session.ts")
  assert.match(session, /signOutSignedInDevice\(fcm\?\.device\)/, "the server removes the push record")
  assert.match(session, /stopFirebaseOnSignOut\(false\)/, "sign-out runs the local Firebase reset")
})

test("a phone that left ntfy asks the hosts that missed it again until each answers", () => {
  const leave = body("leaveNtfy")
  assert.ok(leave, "leaveNtfy is in push.ts")
  assert.match(leave, /unregisterNtfy\(bot, fcm\.device\)/, "each bot is told this phone left")
  assert.match(leave, /missed\.push\(connectionKey\(bot\)\)/, "a host that is away is kept")
  assert.match(leave, /saveSettings\(\{ ntfyLeaving: missed\.length \? missed : undefined \}\)/)
  assert.match(body("disableNtfy"), /await leaveNtfy\(\)/, "turning ntfy off leaves every bot")
  const sync = body("syncNtfy")
  const off = sync.indexOf('!== "ntfy")')
  const retry = sync.indexOf("await leaveNtfy(ntfyLeaving)")
  assert.ok(off >= 0 && retry > off, "a sync off ntfy asks the missed hosts again")
  const enable = body("enableNtfy")
  const failed = enable.indexOf("if (!taken)")
  const cleared = enable.indexOf("saveSettings({ ntfyLeaving: undefined })")
  assert.ok(
    failed >= 0 && cleared > failed,
    "the missed list is cleared only once a host took the phone",
  )
})

test("a cold launch reruns the native pass when sign-in lands", () => {
  const push = read("push.ts")
  const native = push.match(/function startNative\(\)[\s\S]*?\n\}/)?.[0] ?? ""
  assert.ok(native, "startNative is in push.ts")
  assert.match(native, /let signedIn = isSignedIn\(\)/)
  assert.match(native, /subscribeAccount\(\(\) => \{[\s\S]*?pass\(\)/)
})

test("enabling Firebase hands each linked host its credential before registering", () => {
  const push = read("push.ts")
  const enable = push.match(/async function enableNative\(\)[\s\S]*?\n\}/)?.[0] ?? ""
  assert.ok(enable, "enableNative is in push.ts")
  const gave = enable.indexOf("giveLinkedHostCredentials()")
  const relay = enable.indexOf("relayAvailable()")
  const register = enable.indexOf("push.register()")
  assert.ok(gave >= 0, "enabling gives each linked host its credential")
  assert.ok(relay > gave, "then checks the host can relay")
  assert.ok(register > relay, "then registers this device with the account")
})

test("only Firebase leaves a category's switch to the phone", () => {
  assert.equal(PUSH_TRANSPORTS.firebase.categories, "system")
  assert.equal(PUSH_TRANSPORTS.ntfy.categories, "app")
  assert.equal(PUSH_TRANSPORTS.webpush.categories, "app")
})

test("any web address is a server, with or without the scheme typed", () => {
  assert.equal(ntfyServer("ntfy.sh"), "https://ntfy.sh")
  assert.equal(ntfyServer(" https://ntfy.example.com/ "), "https://ntfy.example.com")
  assert.equal(ntfyServer("https://example.com/ntfy/"), "https://example.com/ntfy")
  // Whether the bot's host can reach it is the host's business, so a LAN or plain-http one is taken.
  assert.equal(ntfyServer("http://192.168.1.5:2586"), "http://192.168.1.5:2586")
  assert.equal(ntfyServer("http://localhost"), "http://localhost")
  assert.equal(ntfyServer("ntfy"), "https://ntfy")
  for (const refused of ["", "ftp://ntfy.sh", "https://u:p@ntfy.sh", "https://ntfy.sh/?x=1"])
    assert.equal(ntfyServer(refused), undefined, refused)
})

test("a minted topic is one ntfy takes and nobody guesses", () => {
  const random = (count) => crypto.getRandomValues(new Uint8Array(count))
  const topic = mintTopic(random)
  assert.match(topic, /^gots-[A-Za-z0-9]{22}$/)
  assert.ok(ntfyTopicOk(topic))
  assert.notEqual(topic, mintTopic(random))
  // A source that only ever answers bytes past the even range is drawn again, never folded in.
  let calls = 0
  const skewed = (count) => new Uint8Array(count).fill(calls++ ? 7 : 255)
  assert.equal(mintTopic(skewed), `gots-${"h".repeat(22)}`)
  for (const refused of ["", "a b", "a/b", "x".repeat(65)])
    assert.equal(ntfyTopicOk(refused), false)
})

test("a token is what a header can carry", () => {
  assert.ok(ntfyTokenOk("tk_abc"))
  for (const refused of ["", "two words", "x".repeat(513)])
    assert.equal(ntfyTokenOk(refused), false)
})

test("a category's importance is its ntfy priority", () => {
  const priorities = ntfyPriorities(PUSH_CATEGORIES)
  assert.equal(priorities.chat_input, 4, "what waits on the user peeks")
  assert.equal(priorities.code_run_failed, 3)
  assert.equal(priorities.research_done, 3, "and news that does not wait stays a sound")
  assert.equal(Object.keys(priorities).length, PUSH_CATEGORIES.length)
})

test("an ntfy notification's link lands where any other tap would", () => {
  assert.equal(linkedPush("gots://open?kind=question&id=gots-1"), "/s/gots-1")
  assert.equal(linkedPush("gots://open?kind=room_input&id=room-1"), "/c/room-1")
  assert.equal(linkedPush("gots://open?kind=research_done&id=m%2F1"), "/research/m%2F1")
  assert.equal(linkedPush("gots://open?kind=routine_failed&id=job"), "/routines")
  assert.equal(linkedPush("gots://auth#token"), null, "the sign-in link is not a notification's")
  assert.equal(linkedPush("https://open?kind=question&id=1"), null)
  assert.equal(linkedPush("not a url"), null)
  assert.equal(linkedPush("gots://open?kind=question"), null, "a link naming nothing opens nothing")
})
