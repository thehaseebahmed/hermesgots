import { Browser } from "@capacitor/browser"
import { useLiveQuery } from "dexie-react-hooks"
import { lazy, Suspense, useEffect, useLayoutEffect } from "react"
import { Route, Routes, useLocation, useNavigate } from "react-router"

import { AppSounds } from "@/components/app-sounds"
import { ContinuousTalkProvider } from "@/components/continuous-talk-provider"
import { HubShell } from "@/components/hub"
import { Mark } from "@/components/mark"
import { CanvasShortcutLinks } from "@/components/canvas-shortcut-links"
import { db } from "@/lib/db"
import { isDesktop } from "@/lib/desktop"
import { completeLocalHostMigration, localHostState } from "@/lib/desktop-local-host"
import { noteHistoryLocation } from "@/lib/history-motion"
import { layoutNow } from "@/lib/layout-choice"
import { LINK_RETURN_PATH, receiveSignInReturn } from "@/lib/hermes-sign-in"
import { LINK_CONFIRM_PATH, receiveHostLink } from "@/lib/host-link-confirm"
import { linkHostFromEntry, useSyncServer } from "@/lib/link-host-runtime"
import { RETURN_PATH, handedOver } from "@/lib/mcp-access"
import { onAppLink } from "@/lib/native"
import { isNative } from "@/lib/platform"
import { onOpenPush } from "@/lib/push"
import { useAllProfiles } from "@/lib/shared-records"
import { listenForShares, receiveShare } from "@/lib/share"
import { HubMovesContext, useHubMoves } from "@/lib/hub-navigation"
import { BotHubScreen, OpenLastBot } from "@/screens/bot-hub"
import { SearchOver } from "@/screens/search-over"

const Setup = lazy(() => import("@/components/setup/setup").then((m) => ({ default: m.Setup })))
const LegacyLink = lazy(() =>
  import("@/screens/legacy-links").then((m) => ({ default: m.LegacyLink })),
)
const ShareScreen = lazy(() =>
  import("@/screens/share-screen").then((m) => ({ default: m.ShareScreen })),
)

const McpReturn = lazy(() => import("@/screens/mcp-return").then((m) => ({ default: m.McpReturn })))
const HermesReturn = lazy(() =>
  import("@/screens/hermes-return").then((m) => ({ default: m.HermesReturn })),
)
const HostLinkConfirm = lazy(() =>
  import("@/screens/host-link-confirm").then((m) => ({ default: m.HostLinkConfirm })),
)

/** Addresses from links made by earlier versions, which pushes still carry, each answered here. */
const LEGACY = [
  "/c/:id",
  "/s/:id",
  ...["routines", "projects", "meetings", "research", "code", "rooms", "canvas"].flatMap((p) => [
    `/${p}`,
    `/${p}/*`,
  ]),
]

const lineupHub = () => import("@/screens/lineup-hub")
const LineupScreen = lazy(() => lineupHub().then((m) => ({ default: m.LineupScreen })))
// A device that opens on Lineup asks for it as soon as it is known to have bots to line up, rather
// than once the screen that needs it draws. One with a single bot stays in Spotlight and never does.
if (layoutNow() === "lineup")
  void db.profiles
    .filter((bot) => !bot.disabled)
    .count()
    .then((bots) => (bots > 1 ? lineupHub() : undefined))
    .catch(() => undefined)

/**
 * Once setup is done: each bot's hub at its own address, Lineup's pages under `/all`, and anything
 * else on the last bot, or on Lineup where that is the layout.
 */
function Hubs() {
  const moves = useHubMoves()
  return (
    <HubMovesContext value={moves}>
      <ContinuousTalkProvider>
        <HubShell over={<SearchOver />}>
          <Suspense fallback={<Mark />}>
            <Routes>
              <Route path="/bot/:botId/*" element={<BotHubScreen />} />
              <Route path="/all/*" element={<LineupScreen />} />
              <Route path="/share" element={<ShareScreen />} />
              {LEGACY.map((path) => (
                <Route key={path} path={path} element={<LegacyLink />} />
              ))}
              <Route path="*" element={<OpenLastBot />} />
            </Routes>
          </Suspense>
        </HubShell>
      </ContinuousTalkProvider>
    </HubMovesContext>
  )
}

/**
 * What reaches the app from outside it while it runs: a tapped notification, a share from another
 * app, and a home screen shortcut's link. Each opens its screen.
 */
function Arrivals() {
  const navigate = useNavigate()
  useEffect(() => {
    const stopPushes = onOpenPush((path) => void navigate(path))
    const stopShares = listenForShares((share) => {
      receiveShare(share)
      void navigate("/share")
    })
    const stopLinks = onAppLink((url) => {
      // Ahead of the host link: a link with a code never takes the path that asks nothing.
      if (receiveSignInReturn(url)) {
        if (isNative()) void Browser.close().catch(() => undefined)
        void navigate(LINK_RETURN_PATH, { replace: true })
        return true
      }
      if (receiveHostLink(url)) {
        void navigate(LINK_CONFIRM_PATH, { replace: true })
        return true
      }
      // The device's browser ended a server's sign-in and handed its address over.
      const ended = handedOver(url)
      if (ended) {
        void Browser.close().catch(() => undefined)
        void navigate(`${RETURN_PATH}/app?ended=${encodeURIComponent(ended)}`)
        return true
      }
      return false
    })
    return () => {
      stopPushes()
      stopShares()
      stopLinks?.()
    }
  }, [navigate])
  return null
}

/**
 * A launch finishes a migration the shell left awaiting its link, from the last done step, and
 * waits for a resumed run to reach that point.
 */
function useMigrationRecovery() {
  useEffect(() => {
    if (!isDesktop()) return
    let live = true
    let timer: ReturnType<typeof setTimeout> | undefined
    const check = async () => {
      try {
        const state = await localHostState()
        if (!live) return
        const migration = state.migration
        if (!migration) return
        if (migration.status === "awaiting_link" && migration.linked) {
          await completeLocalHostMigration(migration.linked, linkHostFromEntry)
          return
        }
        if (migration.status === "running") timer = setTimeout(() => void check(), 250)
      } catch (error) {
        console.debug("[gots] migration recovery failed", error)
        if (live) timer = setTimeout(() => void check(), 250)
      }
    }
    void check()
    return () => {
      live = false
      if (timer) clearTimeout(timer)
    }
  }, [])
}

function Home() {
  const server = useSyncServer()
  const profiles = useAllProfiles()
  const local = useLiveQuery(
    async () => ({ done: (await db.settings.get("setupDone"))?.value === true }),
    [],
  )
  if (!profiles || (server && !local)) return <Mark />
  if (profiles.some((p) => !p.disabled) && (local?.done || !server)) return <Hubs />
  return (
    <Suspense fallback={<Mark />}>
      <Setup />
    </Suspense>
  )
}

export default function App() {
  const location = useLocation()
  useMigrationRecovery()
  useLayoutEffect(() => {
    noteHistoryLocation(location.pathname + location.search)
  }, [location.key, location.pathname, location.search])
  return (
    <>
      <Arrivals />
      <CanvasShortcutLinks />
      <Routes>
        <Route
          path={`${RETURN_PATH}/:name`}
          element={
            <Suspense fallback={<Mark />}>
              <McpReturn />
            </Suspense>
          }
        />
        <Route
          path={LINK_RETURN_PATH}
          element={
            <Suspense fallback={<Mark />}>
              {/* A second return can arrive while the first one's screen still stands. */}
              <HermesReturn key={location.key} />
            </Suspense>
          }
        />
        <Route
          path={LINK_CONFIRM_PATH}
          element={
            <Suspense fallback={<Mark />}>
              <HostLinkConfirm key={location.key} />
            </Suspense>
          }
        />
        <Route path="*" element={<Home />} />
      </Routes>
      <AppSounds />
    </>
  )
}
