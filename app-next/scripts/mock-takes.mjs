// The Gots plugin's take day (takes.py's `GET /takes?day=` and `POST /takes/header?day=`), for
// the mock Hermes server: three days of takes, each heard and read, with the acts the bot took, the
// one proposal it waits on, and the two sentences the note draws above the day.
// The days are built around the day the mock is running in, by the note's midnight rule, so the
// screen opens on a day with something in it whenever the mock is started.

const pad = (value) => String(value).padStart(2, "0")

/** A calendar date as the note writes one, from a local `Date`. */
const keyOf = (date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`

/** The day a phone at `now` opens on: its own date, since the note's day turns over at midnight. */
function noteDay(now = new Date()) {
  return keyOf(now)
}

/** The day `daysAgo` before the day the note opens on. */
function dayBefore(daysAgo) {
  const [year, month, day] = noteDay().split("-").map(Number)
  // Noon, so a daylight-saving step on the way back cannot land the date on another day.
  const at = new Date(year, month - 1, day - daysAgo, 12)
  return keyOf(at)
}

/** One take at a wall-clock time on a day, on the instant that clock names in this zone. */
function entry(id, day, clock, reading, transcript) {
  const [hours, minutes] = clock.split(":").map(Number)
  const [year, month, date] = day.split("-").map(Number)
  const moment = new Date(year, month - 1, date, hours, minutes)
  const at = Math.floor(moment.getTime() / 1000)
  return {
    id,
    at,
    offset: -moment.getTimezoneOffset(),
    ms: 600,
    stamped: false,
    state: "read",
    transcript,
    reading,
    error: null,
    created_at: at * 1000,
    updated_at: at * 1000,
  }
}

/** The three days, oldest first within each: what the screenshot and the flow have to draw. */
export function takeDays() {
  const today = noteDay()
  const yesterday = dayBefore(1)
  const earlier = dayBefore(2)
  return {
    [earlier]: [
      entry(
        "r_coffee",
        earlier,
        "09:12",
        {
          title: "Coffee and the Ethiopian",
          gist: "You are down to the last of the beans, and you want the Ethiopian again rather than the supermarket bag.",
          acts: [
            // A reading stored before the kinds split: a plain `todo` keeps no answer, so its card
            // can only say that nothing added it.
            { kind: "todo", text: "Order the Ethiopian beans" },
            { kind: "note", title: "Coffee order", text: "Ethiopian, 1 kg, the same roast as last time" },
          ],
        },
        "Down to the last of the coffee. Order the Ethiopian again, not the supermarket one.",
      ),
      entry(
        "r_evening",
        earlier,
        "23:40",
        {
          title: "The Lisbon idea",
          gist: "A long weekend in Lisbon in March keeps coming back, and the first week looks free.",
          acts: [{ kind: "draft", chat: "c_lisbon", text: "Does the first week of March work for Lisbon?" }],
        },
        "A long weekend in Lisbon in March, maybe the first week. Ask if that works.",
      ),
    ],
    [yesterday]: [
      entry(
        "r_landlord",
        yesterday,
        "20:10",
        {
          title: "The radiator",
          gist: "The radiator in the back room is still knocking, and the landlord has not answered the email from last week.",
          acts: [
            // A user to-do the bot added as the take was read: the card says where it went, over
            // the item's own title and description, and opens it in that app.
            {
              kind: "user_todo",
              text: "Ring the landlord about the radiator",
              state: "added",
              where: "Things",
              title: "Ring the landlord about the radiator",
              description: "The back room still knocks, and last week's email went nowhere.",
              id: "t_radiator",
              url: "https://things.example/todo/t_radiator",
            },
          ],
        },
        "The radiator is still knocking. Ring the landlord tomorrow, the email went nowhere.",
      ),
      entry(
        "r_errands",
        yesterday,
        "09:05",
        {
          title: "Two errands",
          gist: "One errand is on its way into your list, and one the bot could not file.",
          acts: [
            { kind: "user_todo", text: "Book the dentist", state: "adding" },
            {
              kind: "user_todo",
              text: "Pick up the parcel",
              state: "failed",
              error: "Things couldn't be reached. Nothing was added.",
            },
          ],
        },
        "Dentist appointment, and the parcel is still at the shop. One of those is easier to book.",
      ),
    ],
    [today]: [
      entry(
        "r_beta",
        today,
        "07:30",
        {
          title: "Beta on Thursday",
          gist: "You want the beta out on Thursday with a freeze on Tuesday, and the Android build still has not been tried on a real phone.",
          acts: [
            { kind: "note", title: "Beta plan", text: "Freeze Tuesday, ship Thursday; Android needs two testers first" },
            {
              kind: "mission",
              text: "Which Firebase testing plan fits two Android testers for a week?",
              waiting: true,
            },
          ],
        },
        "Beta Thursday, freeze Tuesday. Android still not on a real phone, someone has to try it. Which Firebase plan do we need for a week of testing?",
      ),
      entry(
        "r_cafe",
        today,
        "11:40",
        {
          title: "Tonight",
          gist: "You want somewhere open late, near the station, that takes a walk-in.",
          acts: [
            // A bot to-do waits for the one tap that opens its session.
            { kind: "bot_todo", text: "Find a good cafe open late tonight", waiting: true },
          ],
        },
        "Find a cafe open late tonight, somewhere near the station. I don't want to book.",
      ),
      entry(
        "r_work",
        today,
        "15:05",
        {
          title: "Four things the bot is on",
          gist: "Four bot to-dos, each in a different place: one working, one asking you something, one done, one stopped.",
          acts: [
            // The four words the card draws, each derived from its own session on this read.
            {
              kind: "bot_todo",
              text: "Compare the two train fares to Leeds",
              session: "take-r_work-0",
              state: "working",
            },
            {
              kind: "bot_todo",
              text: "Book a table somewhere quiet",
              session: "take-r_work-1",
              state: "waiting",
            },
            {
              kind: "bot_todo",
              text: "Order the Ethiopian beans",
              session: "take-r_work-2",
              state: "done",
            },
            {
              kind: "bot_todo",
              text: "Find a plumber for the radiator",
              session: "take-r_work-3",
              state: "stopped",
            },
          ],
        },
        "Four things I don't want to do myself: the fares, a table, the beans, and the plumber.",
      ),
      entry(
        "r_pasta",
        today,
        "12:05",
        {
          title: "Dinner, and a call",
          gist: "You are cooking the pasta with the tomatoes tonight, and you owe your sister a call back.",
          acts: [
            { kind: "todo", text: "Call your sister back" },
            { kind: "note", title: "Dinner", text: "Pasta with the tomatoes, no shopping needed" },
          ],
        },
        "Pasta with the tomatoes tonight, nothing to buy. And call my sister back, I keep forgetting.",
      ),
    ],
  }
}

/**
 * The two sentences the mock's bot writes over a day, one per day it serves: the dev host has no
 * model, so the day's header is written here the way its gists are.
 */
const HEADERS = {
  earlier:
    "A day of coffee and a plan that would not leave you alone: Lisbon, the first week of March. The beans are down to the last of the bag.",
  yesterday:
    "The radiator in the back room is still knocking, and last week's email went nowhere. It is a day for ringing the landlord rather than writing again.",
  today:
    "A beta on Thursday with the freeze on Tuesday, on a phone nobody has tried it on yet. Dinner is already in the fridge, and your sister is still owed a call.",
}

/** The header one day of the mock's three holds, or none for a day it has nothing on. */
function headerOf(day) {
  if (day === noteDay()) return HEADERS.today
  if (day === dayBefore(1)) return HEADERS.yesterday
  if (day === dayBefore(2)) return HEADERS.earlier
  return null
}

/**
 * The day's two routes: `GET /takes?day=<key>`, answered oldest first with that day's entries, and
 * `POST /takes/header?day=<key>`, answered with the two sentences the note draws above them. A
 * request with no day answers the day the note opens on, so the mock is never asked a question it
 * can't put a date to.
 */
export function handleTake(req, res, pathname, { json }) {
  if (pathname !== "/api/plugins/gots/takes" && pathname !== "/api/plugins/gots/takes/header")
    return false
  const url = new URL(req.url, `http://${req.headers.host ?? "mock"}`)
  const day = url.searchParams.get("day") || noteDay()
  if (pathname === "/api/plugins/gots/takes/header") {
    if (req.method !== "POST") return false
    json(res, 200, { object: "gots.takes.header", day, header: headerOf(day) })
    return true
  }
  if (req.method !== "GET") return false
  const days = takeDays()
  json(res, 200, {
    object: "gots.takes.day",
    day,
    entries: (days[day] ?? []).slice().sort((one, other) => one.at - other.at),
  })
  return true
}
