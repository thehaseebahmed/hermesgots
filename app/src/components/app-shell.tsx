import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  type ReactNode,
  type RefObject,
} from "react"
import { Outlet, matchPath, useLocation, useNavigationType } from "react-router"

import { ConversationList } from "@/components/conversation-list"
import { BreakReminderProvider } from "@/components/break-reminder-provider"
import { CrashBoundary } from "@/components/crash-screen"
import { KeyboardShortcuts } from "@/components/keyboard-shortcuts"
import { DrawerContext } from "@/components/drawer-context"
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet"
import { useBubbleMirror, useBubbleTakeaways } from "@/lib/bubble"
import { useForgetOpenCanvas } from "@/lib/canvas-open"
import { standsAlone } from "@/lib/canvas-shortcut"
import { CHATS_PATH } from "@/lib/list-screens"
import { useDrawer } from "@/lib/drawer"
import { prefersReducedMotion, useLarge, useWide } from "@/lib/media"
import { depth, useNav } from "@/lib/nav"
import {
  useCanvasPane,
  useChatsPane,
  useCodePane,
  useHomePane,
  useMeetingsPane,
  useProjectsPane,
  useResearchPane,
  useRoutinesPane,
} from "@/lib/pane"
import { setHomeReturn } from "@/lib/native"
import { useRoutineDotPass } from "@/lib/routine-dot"
import { useSidebarCollapsed } from "@/lib/sidebar"
import { MODE_REVEAL } from "@/lib/motion"
import { cn } from "@/lib/utils"
import { onChatSwap, type HoldSlot } from "@/lib/chat-hold"
import { PaneTransition } from "@/components/pane-transition"

/**
 * A list kept on screen beside what it opened: the app's one Chat list beside the chat it opened,
 * or Code's sessions, the projects, the meetings, or research missions beside one (where `useSplit`
 * says there is room). `screen` is the list's own path.
 */
interface ListPane {
  screen: string
  open: boolean
  node: ReactNode
  /** The item open beside the list: when it changes, the item left fades out over the next. */
  itemKey?: string
}

/** A list lane: Material 3's 412px, as in Settings, and the item sliding in beside it. */
const LIST_LANE = "w-103"

/**
 * From `lg` Settings' sections open beside its menu, and a list and what it opened beside it, so
 * each counts as one screen.
 */
function screenOf(path: string, large: boolean, pane: ListPane | undefined) {
  if (pane) return pane.screen
  return large && path.startsWith("/settings") ? "/settings" : path
}

const RoutinesPane = lazy(() =>
  import("@/routes/routines").then((m) => ({ default: m.RoutinesPane })),
)
const MeetingsPane = lazy(() =>
  import("@/routes/meetings").then((m) => ({ default: m.MeetingsPane })),
)
const ResearchPane = lazy(() =>
  import("@/routes/research").then((m) => ({ default: m.ResearchPane })),
)
const CodePane = lazy(() => import("@/routes/code").then((m) => ({ default: m.CodePane })))
const ProjectsPane = lazy(() =>
  import("@/routes/projects").then((m) => ({ default: m.ProjectsPane })),
)
const ChatsPane = lazy(() => import("@/routes/chats").then((m) => ({ default: m.ChatsPane })))
const HomePane = lazy(() => import("@/routes/home").then((m) => ({ default: m.HomePane })))
const CanvasPane = lazy(() => import("@/routes/canvas").then((m) => ({ default: m.CanvasPane })))

function chatOf(screen: string) {
  const chat = matchPath("/c/:id", screen)?.params.id
  if (chat) return chat
  return screen === "/" ? "" : undefined
}

function isChatSwitch(from: string, to: string) {
  const before = chatOf(from)
  const after = chatOf(to)
  return before !== undefined && after !== undefined && before !== after
}

const EASE = "cubic-bezier(0.2, 0, 0, 1)"
const EASE_CLASS = "ease-[cubic-bezier(0.2,0,0,1)]"
const FADE_MS = 200
const FADE: Keyframe[] = [{ opacity: 0 }, { opacity: 1 }]

/**
 * Animates the main pane in when the screen changes: from the right when it was opened on top of
 * the last one, from the left when going back to it, and a fade when it took the last one's place.
 */
function usePageTransition(ref: RefObject<HTMLElement | null>, pane: ListPane | undefined) {
  const location = useLocation()
  const type = useNavigationType()
  const large = useLarge()
  const screen = screenOf(location.pathname, large, pane)
  const last = useRef({ screen, idx: depth(), key: location.key })
  const faded = useRef(new Map<HoldSlot, string>())

  useLayoutEffect(() => {
    const previous = last.current
    last.current = { screen, idx: depth(), key: location.key }
    if (last.current.screen === previous.screen) return
    // A session found to belong to a project once it loads: it was animated as it opened.
    if (location.key === previous.key) return
    // A new chat taking its id once the first message is sent stays the same screen.
    if (type === "REPLACE" && (location.state as { quiet?: boolean } | null)?.quiet) return
    if (isChatSwitch(previous.screen, screen)) return
    if (prefersReducedMotion()) return
    const step = Math.sign(last.current.idx - previous.idx)
    ref.current?.animate(
      step
        ? [
            { opacity: 0, transform: `translateX(${step * 24}px)` },
            { opacity: 1, transform: "none" },
          ]
        : FADE,
      { duration: step ? 260 : FADE_MS, easing: EASE },
    )
  }, [location, type, screen, ref])

  useLayoutEffect(
    () =>
      onChatSwap((slot) => {
        if (faded.current.get(slot) === location.key) return
        faded.current.set(slot, location.key)
        if (prefersReducedMotion()) return
        document.querySelector<HTMLElement>(`[data-pane="${slot}"]`)?.animate(FADE, {
          duration: FADE_MS,
          easing: EASE,
        })
      }),
    [location.key],
  )
}

/**
 * A list and the item open beside it: the list narrows to its lane and the item arrives at its
 * right, sliding in as the list narrows. Both stay mounted while items are swapped, so an item
 * leaving fades out over the one landing (`PaneTransition`) and the chrome they share never blinks.
 */
function Panes({ pane, children }: { pane: ListPane | undefined; children: ReactNode }) {
  const session = useRef<HTMLDivElement>(null)
  const open = Boolean(pane?.open)
  // The entrance is the lane's opening, and only that: a list already open — a chat switched in the
  // item pane beside it — must not replay the slide, so `open` alone is the dependency.
  useLayoutEffect(() => {
    if (!open || prefersReducedMotion()) return
    session.current?.animate(
      [
        { opacity: 0, transform: "translateX(48px)" },
        { opacity: 1, transform: "none" },
      ],
      { duration: 300, easing: EASE },
    )
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `open` alone, as above
  }, [open])

  return (
    <div className="relative flex min-h-0 flex-1">
      {pane && (
        <div
          data-slot="list-lane"
          // Over the item it opened, so the edge moving is the item being taken in — and painted,
          // so the item it is covering is never drawn in the same pixels as the list's own words.
          // The page's own colour, so nothing moves when it lands.
          className={cn(
            "relative z-10 flex min-h-0 flex-none flex-col bg-background",
            `transition-[width] ${EASE_CLASS} motion-reduce:transition-none`,
            open ? cn(LIST_LANE, "border-r") : "w-full",
          )}
        >
          <Suspense fallback={null}>{pane.node}</Suspense>
        </div>
      )}
      <div ref={session} data-slot="item-lane" className="flex min-w-0 flex-1 flex-col">
        {/* A list's own route has nothing to add beside it. */}
        {!pane || open ? (
          <PaneTransition item={pane?.itemKey}>
            <Suspense fallback={null}>{children}</Suspense>
          </PaneTransition>
        ) : null}
      </div>
    </div>
  )
}

export function AppShell({ children }: { children?: ReactNode }) {
  const wide = useWide()
  useBubbleMirror()
  useBubbleTakeaways()
  // The Routines row's slow pass runs from the shell, so it is the app being open that arms it at
  // any width — the sidebar's list is only inside a drawer on a phone.
  useRoutineDotPass()
  const drawer = useDrawer()
  const [collapsed, toggleCollapsed] = useSidebarCollapsed()
  const { pathname, search } = useLocation()
  // Home is behind every screen of the app's own layout: the press that nothing in front of it took
  // returns to the tree, and only the press already there is the app's own exit — it never opens the
  // menu (ADR 0260).
  const { root } = useNav()
  // Read at the press rather than closed over: a press that lands the moment the tree has drawn is
  // answered by the address now on screen, not the one it just left.
  const atHome = useRef(pathname === "/")
  useLayoutEffect(() => {
    atHome.current = pathname === "/"
  }, [pathname])
  const returnHome = useCallback(() => {
    if (atHome.current) return false
    root("/")
    return true
  }, [root])
  useEffect(() => setHomeReturn(returnHome), [returnHome])
  // A canvas opened from its own home-screen shortcut stands as an app of its own: the docked sidebar
  // is the app's own chrome, and it draws none of it (ADR 0233, amended 2026-12-09).
  const alone = standsAlone(new URLSearchParams(search))
  useForgetOpenCanvas(pathname)
  const main = useRef<HTMLElement>(null)
  // Home is asked first: its presses carry `home`, and the tree the reader left is the lane that
  // stays beside what it opened rather than the list whose record happens to hold it (ADR 0236).
  // Code is asked after it: a session's address is a chat's too, and where no other list stands the
  // pane it belongs to is Code's (ADR 0115). The Chat list is asked after that: a chat of its rows
  // opens beside the app's one list rather than the list of the bot that holds it.
  const home = useHomePane()
  const code = useCodePane()
  const chats = useChatsPane()
  const projects = useProjectsPane()
  const meetings = useMeetingsPane()
  const research = useResearchPane()
  const canvas = useCanvasPane()
  const routines = useRoutinesPane()
  const pane: ListPane | undefined = home
    ? {
        screen: "/",
        open: home.open,
        itemKey: home.selected,
        node: <HomePane pane={home} />,
      }
    : code
      ? {
          screen: "/code",
          open: code.open,
          itemKey: code.selected,
          node: <CodePane pane={code} />,
        }
      : chats
        ? {
            screen: CHATS_PATH,
            open: chats.open,
            itemKey: chats.selected,
            node: <ChatsPane pane={chats} />,
          }
        : projects
          ? {
              screen: "/projects",
              open: projects.open,
              itemKey: projects.selected,
              node: <ProjectsPane pane={projects} />,
            }
          : meetings
            ? {
                screen: "/meetings",
                open: meetings.open,
                itemKey: meetings.selected,
                node: <MeetingsPane pane={meetings} />,
              }
            : research
              ? {
                  screen: "/research",
                  open: research.open,
                  itemKey: research.selected,
                  node: <ResearchPane pane={research} />,
                }
              : routines
                ? {
                    screen: "/routines",
                    open: routines.open,
                    itemKey: routines.selected,
                    node: <RoutinesPane pane={routines} />,
                  }
                : canvas && {
                    screen: "/canvas",
                    open: canvas.open,
                    // The page and the edit chat are two items of one lane, so switching between them
                    // is a switch and not a step: the key names both.
                    itemKey: canvas.selected ? `${canvas.selected}:${canvas.screen}` : undefined,
                    node: <CanvasPane pane={canvas} />,
                  }
  usePageTransition(main, pane)

  return (
    <BreakReminderProvider>
      <KeyboardShortcuts />
      <DrawerContext.Provider value={drawer.openDrawer}>
        <div className="flex h-dvh overflow-hidden bg-background">
          {/* Not mounted on phones, where the drawer holds the list, so its queries don't run twice —
              and not for a canvas that stands as an app of its own, which draws no chrome of the
              app's at all (ADR 0233, amended 2026-12-09). */}
          {wide && !alone && (
            <aside
              className={cn(
                `shrink-0 border-r bg-sidebar text-sidebar-foreground transition-[width] ${MODE_REVEAL}`,
                collapsed ? "w-20" : "w-72 lg:w-80",
              )}
            >
              <ConversationList collapsed={collapsed} onToggleCollapsed={toggleCollapsed} />
            </aside>
          )}
          <Sheet
            open={drawer.open}
            onOpenChange={(next) => (next ? drawer.openDrawer() : drawer.close())}
          >
            <SheetContent side="left" className="w-[85vw] max-w-80 p-0" showCloseButton={false}>
              <SheetTitle className="sr-only">Conversations</SheetTitle>
              <ConversationList onNavigate={drawer.dismiss} />
            </SheetContent>
          </Sheet>
          <main ref={main} className="flex min-w-0 flex-1 flex-col overflow-x-clip">
            <CrashBoundary resetKey={pathname} menu>
              <Panes pane={pane}>{children ?? <Outlet />}</Panes>
            </CrashBoundary>
          </main>
        </div>
      </DrawerContext.Provider>
    </BreakReminderProvider>
  )
}
