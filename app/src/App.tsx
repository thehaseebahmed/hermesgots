import { lazy, Suspense, useEffect, useRef, useState } from "react"
import { useTheme } from "next-themes"
import { useLiveQuery } from "dexie-react-hooks"
import { Navigate, Route, Routes, useParams, useSearchParams } from "react-router"

import { AppShell } from "@/components/app-shell"
import { Gated } from "@/components/gated"
import { botProfileTabPath, routinesVisit } from "@/lib/bot-tabs"
import { CHATS_PATH, landingOf } from "@/lib/list-screens"
import { useListScreensHidden } from "@/lib/use-list-screens-hidden"
import { useBotMain } from "@/lib/chat-rows"
import { db, getActiveProfile } from "@/lib/db"
import { ShowThoughtsProvider } from "@/lib/show-thoughts-provider"
import { TypingAnimationProvider } from "@/lib/typing-animation-provider"
import { RETURN_PATH } from "@/lib/mcp-access"
import { warmCatalog } from "@/lib/models"
import { useShareReceiver } from "@/lib/share"
import { syncChatsOf, useChatStore } from "@/lib/sync"
import { toHex } from "@/lib/theme"
import { BotDoor } from "@/components/chat/bot-door"
import { NewRoomScreen } from "@/components/room/new-room-screen"
import { ChatPage } from "@/routes/chat"
import { SetupGate } from "@/routes/setup"

// Only a chat is on the startup path; every other screen loads when it's first opened.
/**
 * The app's one list of chats: every enabled bot's, at `/chat`. Off the startup path, like every
 * screen but a chat, since only a chat is what a reader lands on.
 */
const ChatsPage = lazy(() => import("@/routes/chats").then((m) => ({ default: m.ChatsPage })))
const OpenSessionPage = lazy(() =>
  import("@/routes/open-session").then((m) => ({ default: m.OpenSessionPage })),
)
const CodePage = lazy(() => import("@/routes/code").then((m) => ({ default: m.CodePage })))
/** The app's tree of rooms, agents, projects and chats (ADR 0236). */
const HomePage = lazy(() => import("@/routes/home").then((m) => ({ default: m.HomePage })))
const BrowserPage = lazy(() =>
  import("@/routes/browser").then((m) => ({ default: m.BrowserPage })),
)
const ProjectsPage = lazy(() =>
  import("@/routes/projects").then((m) => ({ default: m.ProjectsPage })),
)
const ProjectPage = lazy(() => import("@/routes/project").then((m) => ({ default: m.ProjectPage })))
const MeetingsPage = lazy(() =>
  import("@/routes/meetings").then((m) => ({ default: m.MeetingsPage })),
)
const CharmRoute = lazy(() => import("@/routes/charm").then((m) => ({ default: m.CharmRoute })))
const MeetingPage = lazy(() =>
  import("@/routes/meetings").then((m) => ({ default: m.MeetingPage })),
)
const TopicPage = lazy(() => import("@/routes/meetings").then((m) => ({ default: m.TopicPage })))
const CanvasPage = lazy(() => import("@/routes/canvas").then((m) => ({ default: m.CanvasPage })))
const CanvasNew = lazy(() => import("@/routes/canvas").then((m) => ({ default: m.CanvasNew })))
const CanvasView = lazy(() => import("@/routes/canvas").then((m) => ({ default: m.CanvasView })))
const CanvasEdit = lazy(() => import("@/routes/canvas").then((m) => ({ default: m.CanvasEdit })))
const ResearchPage = lazy(() =>
  import("@/routes/research").then((m) => ({ default: m.ResearchPage })),
)
const MissionPage = lazy(() =>
  import("@/routes/research").then((m) => ({ default: m.MissionPage })),
)
const RoutinePage = lazy(() => import("@/routes/routine").then((m) => ({ default: m.RoutinePage })))
/** One run of a routine, opened from its section or from the notification a delivery pushed. */
const RoutineRunPage = lazy(() =>
  import("@/routes/routine-run").then((m) => ({ default: m.RoutineRunPage })),
)
/** The app's one list of routines, every enabled bot's, at `/routines`. */
const RoutinesScreen = lazy(() =>
  import("@/routes/routines").then((m) => ({ default: m.RoutinesScreen })),
)
/** One routine's page, beside that list where there is room (ADR 0242). */
const RoutineScreen = lazy(() =>
  import("@/routes/routines").then((m) => ({ default: m.RoutineScreen })),
)
const SharePage = lazy(() => import("@/routes/share").then((m) => ({ default: m.SharePage })))
const SettingsPage = lazy(() =>
  import("@/routes/settings").then((m) => ({ default: m.SettingsPage })),
)
/** Settings > Community > Edit name: the screen a phone pushes to change its name on the board. */
const CommunityNamePage = lazy(() =>
  import("@/routes/community-name").then((m) => ({ default: m.CommunityNamePage })),
)
const ChatNextPage = lazy(() =>
  import("@/chat-next/page").then((m) => ({ default: m.ChatNextPage })),
)
const NewStartScreen = lazy(() =>
  import("@/components/new-start-screen").then((m) => ({ default: m.NewStartScreen })),
)
const MarkdownDemoPage = lazy(() =>
  import("@/routes/demos/markdown").then((m) => ({ default: m.MarkdownDemoPage })),
)
const OpenUIReferencePage = lazy(() =>
  import("@/routes/docs/open-ui").then((m) => ({ default: m.OpenUIReferencePage })),
)
// A provider's return lands in a browser that may hold no bot at all, so this page is the one route
// outside setup — and off the startup path, since only a grant in progress opens it.
const McpCallbackPage = lazy(() =>
  import("@/routes/mcp-callback").then((m) => ({ default: m.McpCallbackPage })),
)

/** Keeps the browser/OS chrome colour in step with the active theme. */
function ThemeColor() {
  const { resolvedTheme } = useTheme()
  useEffect(() => {
    const color = toHex(getComputedStyle(document.body).backgroundColor)
    document
      .querySelectorAll('meta[name="theme-color"]')
      .forEach((meta) => meta.setAttribute("content", color))
  }, [resolvedTheme])
  return null
}

export function Home() {
  // The app lands on its tree of rooms, agents, projects and chats (ADR 0236).
  return (
    <Suspense fallback={null}>
      <HomePage />
    </Suspense>
  )
}

/**
 * A bot's entry. It is a doorway rather than a screen: it lands on the bot's **Main** chat, taking
 * that chat's address in this entry's place so that back from Main is the app rather than this
 * address again.
 *
 * A bot whose Main this device does not hold is asked for once: the app reads that bot's chat list
 * from its plugin, which is the read that makes the plugin mint a Main (the plugin is Main's only
 * writer, so nothing is ever made here), and opens the Main it answers. A host that answers with
 * none leaves this door where it is and draws the bot's chat anyway — its bar, its face, its name,
 * and the sentence saying why there is no chat over them, with *Try again* to ask the host once more
 * (ADR 0221). The reader pressed a bot on their way into a conversation, so a conversation's shape is
 * what they get, and its bar is what opens the bot's profile. A bot the last chat-list pass could not
 * reach is not asked on the way in — it is away, not Mainless, and standing the door blank for the
 * merge's own bound would only delay the same screen — but *Try again* asks it all the same.
 *
 * A door that finds no chat still opens none (ADR 0211). Nothing is ever made here: a chat of the
 * app's own would not be the bot's chat, and a press that quietly made one would leave the reader
 * talking in a thread their bot never sees as its own.
 *
 * The door draws from the press rather than from its answer: the bot's own row is one read of this
 * device, and from then on the door's chat-shaped screen stands where the chat would be, saying it is
 * asking while the Main and the host are still to answer (ADR 0222). A pane that stood empty until
 * both had answered was the screen the reader lost, not the one they pressed.
 */
function BotMain() {
  const { profileId } = useParams()
  if (!profileId) return <Navigate to="/" replace />
  // Keyed by the bot: this doorway asks its host once per visit, and a changed id is a new visit —
  // without the key, a second bot's door in the same mount would draw without ever asking its host.
  return <BotMainOrList key={profileId} profileId={profileId} />
}

function BotMainOrList({ profileId }: { profileId: string }) {
  const main = useBotMain(profileId)
  // The bot this door is of: `undefined` while its row is being read, `null` where this device holds
  // none, which a deleted bot's kept address is.
  const bot = useLiveQuery(async () => (await db.profiles.get(profileId)) ?? null, [profileId])
  // What this device's last chat-list pass answered for the bot: the whole evidence behind whether it is
  // worth asking on the way in.
  const store = useChatStore(profileId)
  // This ask, and whether it has answered. The ref is what keeps it to one per attempt: the pass
  // writes the bot's store answer while it runs, so a guard on a piece of state would ask again.
  const asked = useRef(false)
  const [settled, setSettled] = useState(false)
  // How many times the reader asked the host again from the door, and whether the ask that answer
  // belongs to is still out. The first visit is not an attempt: it is the ask the entry itself makes.
  const [attempt, setAttempt] = useState(0)
  const [asking, setAsking] = useState(false)

  useEffect(() => {
    if (main !== null || asked.current) return
    asked.current = true
    // A bot the last pass found away is answered already, and the ask it would have made is the one
    // that would have settled it. A reader who presses *Try again* asks it all the same: they are
    // saying the host may be back.
    if (store === "unreachable" && attempt === 0) {
      setSettled(true)
      return
    }
    setAsking(true)
    void (async () => {
      await syncChatsOf([profileId])
      // The ask is what makes the plugin mint a Main, so what it left is the whole answer: a Main it
      // answered lands on the render below, and anything else is the chat the door draws in place.
      setSettled(true)
      setAsking(false)
    })()
  }, [main, store, profileId, attempt])

  /**
   * *Try again*: the host is asked once more, and its answer is where this door lands. The door keeps
   * standing while that ask is out — a retry that unmounted it would hand the reader a blank pane for
   * as long as the host takes to answer — so the press is only said on its own card.
   */
  const retry = () => {
    if (asking) return
    asked.current = false
    setAttempt((count) => count + 1)
  }

  // A Main is the whole answer, and the chat it names does not wait on this door's reading of the bot.
  if (main) return <Navigate to={`/c/${main}`} replace />
  // The door draws the bot itself, so it waits for that row; one this device no longer holds has no
  // door at all, and the settings menu is the screen that can say so.
  if (bot === undefined) return null
  if (bot === null) return <Navigate to="/settings" replace />
  // And it draws from the press, not from its answer: a pane that stood empty while the Main was read
  // and the host asked would be the screen the reader lost rather than the one they pressed, so the
  // door's own chat-shaped screen stands there meanwhile, saying it is asking (ADR 0222).
  return <BotDoor profile={bot} retry={retry} asking={asking || !settled} />
}

/** A bot's old list address: the app draws one Chat list now, or the tree where it is hidden. */
function MovedSideChats() {
  // Developer's **Hide Chat, Projects and Code**: a hidden Chat list lands the tree (ADR 0240).
  const screensHidden = useListScreensHidden()
  if (screensHidden === undefined) return null
  return <Navigate to={landingOf(CHATS_PATH, screensHidden)} replace />
}

/** A project's old address, from before projects had a place of their own. */
function MovedProject() {
  const { profileId, projectId } = useParams()
  return <Navigate to={`/projects/${profileId}/${projectId}`} replace />
}

/** The Charm's old address, from before the screen took its true name. */
function MovedCharm() {
  return <Navigate to="/charm" replace />
}

/**
 * The browser's address. A browser is one bot's, so the bot rides the address (`?bot=`) — the way in
 * is that bot's Browser tab, which lists the sessions the browser was opened for (ADR 0226). An
 * address naming no bot lands the active bot's tab, and the chat list where this device holds none.
 */
function BrowserRoute() {
  const [params] = useSearchParams()
  const botId = params.get("bot") ?? ""
  // The user's own Chrome, through WebBridge, where the address names it: `chrome=` and the task's
  // row, or nothing for the newest task (ADR 0244).
  const chrome = params.get("chrome")
  if (botId)
    return (
      <Suspense fallback={null}>
        <BrowserPage botId={botId} chrome={chrome} />
      </Suspense>
    )
  return <MovedBrowser />
}

/** Where an old `/browser` link lands: the bot whose browser it would have opened. */
function MovedBrowser() {
  const profile = useLiveQuery(() => getActiveProfile(), [])
  // The fallback is the Chat list, which a device may hide: it lands the tree there (ADR 0240).
  const screensHidden = useListScreensHidden()
  // The answers are still out on the first read, so nothing is drawn until they land.
  if (profile === undefined || screensHidden === undefined) return null
  return (
    <Navigate
      to={profile ? botProfileTabPath(profile.id, "browser") : landingOf(CHATS_PATH, screensHidden)}
      replace
    />
  )
}

/**
 * A bot's routines address. It is a doorway rather than a screen: routines are every bot's on one
 * screen now, so the address lands that screen in its own place with the bot's pill on for the
 * visit. The bot rides navigation state, never the address, so a kept or reloaded link does not
 * keep a one-visit filter.
 */
export function BotRoutinesRoute() {
  const { profileId } = useParams()
  return <Navigate to="/routines" replace state={profileId ? routinesVisit(profileId) : null} />
}

/** The app's screens behind the setup gate, which is what a test mounts to drive the real routing. */
export function AppRoutes() {
  useShareReceiver()
  // Developer's **Hide Chat, Projects and Code** (`list-screens.ts`): the three list screens are
  // refused together, so a kept link, a redirect or a notification naming one lands the tree. Nothing
  // is decided until the settings row has been read, as every other gate waits.
  const listScreens = useListScreensHidden()
  const listScreensOpen = listScreens === undefined ? undefined : !listScreens
  // The model sheet reads the models.dev catalog on every open, so warm it here: a returning
  // user's facts refresh in the background without the sheet fetching. The scores need no warm of
  // their own — the payload they come from ships with the build.
  useEffect(() => {
    void warmCatalog()
  }, [])
  return (
    <Routes>
      <Route element={<AppShell />}>
        <Route index element={<Home />} />
        {/* A bot's entry opens on its Main; its old list address lands the Chat list. */}
        <Route path="b/:profileId" element={<BotMain />} />
        <Route path="b/:profileId/sidechats" element={<MovedSideChats />} />
        <Route path="b/:profileId/routines" element={<BotRoutinesRoute />} />
        {/* The app's one list of every enabled bot's chats and rooms — behind Developer's switch
            that hides the three list screens (ADR 0240). */}
        <Route
          path="chat"
          element={
            <Gated open={listScreensOpen} to="/">
              <ChatsPage />
            </Gated>
          }
        />
        <Route path="b/:profileId/routines/:jobId" element={<RoutinePage />} />
        <Route path="c/:id" element={<ChatPage slot="route" />} />
        <Route
          path="new"
          element={
            <Suspense fallback={null}>
              <NewStartScreen slot="route" />
            </Suspense>
          }
        />
        {/* The two starts this screen replaced: a kept link lands the one screen that makes either
            (ADR 0237). */}
        <Route path="new-chat" element={<Navigate to="/new" replace />} />
        {/* A room that does not exist yet: its first send makes it (ADR 0125). */}
        <Route path="new-room" element={<NewRoomScreen slot="route" />} />
        <Route path="s/:sessionId" element={<OpenSessionPage />} />
        {/* A session that does not exist yet: its first send makes it (ADR 0110). */}
        {/* An old New session link lands the one screen that makes a chat or a session (ADR 0237). */}
        <Route path="code/new" element={<Navigate to="/new" replace />} />
        <Route
          path="code"
          element={
            <Gated open={listScreensOpen} to="/">
              <CodePage />
            </Gated>
          }
        />
        <Route path="browser" element={<BrowserRoute />} />
        <Route path="code/:profileId/:projectId" element={<MovedProject />} />
        <Route
          path="projects"
          element={
            <Gated open={listScreensOpen} to="/">
              <ProjectsPage />
            </Gated>
          }
        />
        <Route path="projects/:profileId/:projectId" element={<ProjectPage />} />
        <Route path="meetings" element={<MeetingsPage />} />
        <Route path="charm" element={<CharmRoute />} />
        {/* The address the Charm's row opened before the screen took its true name. */}
        <Route path="day" element={<MovedCharm />} />
        <Route path="meetings/:id" element={<MeetingPage />} />
        <Route path="meetings/:id/topics/:topic" element={<TopicPage />} />
        {/* The app's one screen of routines, every enabled bot's — where the sidebar's row lands. */}
        <Route path="routines" element={<RoutinesScreen />} />
        <Route path="routines/run/:runId" element={<RoutineRunPage />} />
        <Route path="routines/:profileId/:jobId" element={<RoutineScreen />} />
        <Route path="canvas" element={<CanvasPage />} />
        {/* The screen that makes one: its list's item, and the third of New chat's family (ADR 0236). */}
        <Route path="canvas/new" element={<CanvasNew />} />
        <Route path="canvas/:id" element={<CanvasView />} />
        <Route path="canvas/:id/edit" element={<CanvasEdit />} />
        <Route path="research" element={<ResearchPage />} />
        <Route path="research/:id" element={<MissionPage />} />
        <Route path="settings/community/name" element={<CommunityNamePage />} />
        <Route path="settings/:section?/:botId?/:tab?/:sub?/:leaf?" element={<SettingsPage />} />
        <Route path="share" element={<SharePage />} />
        <Route path="demos/markdown" element={<MarkdownDemoPage />} />
        <Route path="docs/open-ui" element={<OpenUIReferencePage />} />
        {import.meta.env.DEV ? <Route path="next" element={<ChatNextPage />} /> : null}
        <Route path="*" element={<ChatPage slot="route" />} />
      </Route>
    </Routes>
  )
}

export default function App() {
  return (
    <>
      <ThemeColor />
      <Routes>
        {/* The one address that answers with no bot and no setup: where a Server access flow comes
            back to. Everything else is the app behind its gate. */}
        <Route
          path={`${RETURN_PATH}/:name`}
          element={
            <Suspense fallback={null}>
              <McpCallbackPage />
            </Suspense>
          }
        />
        <Route
          path="*"
          element={
            <SetupGate>
              <ShowThoughtsProvider>
                <TypingAnimationProvider>
                  <AppRoutes />
                </TypingAnimationProvider>
              </ShowThoughtsProvider>
            </SetupGate>
          }
        />
      </Routes>
    </>
  )
}
