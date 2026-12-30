import { serve } from "@hono/node-server"
import type { Agent } from "../agents/types.ts"
import { DEFAULT_BIND_HOST, hostsForBind } from "../model/bind.ts"
import { SYSTEM_CLOCK, type Clock } from "../model/runs.ts"
import { ProjectStore } from "../projects/store.ts"
import { PushService } from "../push/service.ts"
import { RoutineScheduler, type RoutineSchedulerOptions } from "../routines/scheduler.ts"
import { RunStore } from "../runs/store.ts"
import { RunSupervisor } from "../runs/supervisor.ts"
import { acquireServiceLock } from "../store/fs.ts"
import { HostStore } from "../store/host-store.ts"
import { accessLogPath, lockPath } from "../store/paths.ts"
import { AccessLog } from "./access-log.ts"
import { createApp } from "./app.ts"
import type { SpeakFn } from "../speech/tts.ts"

export interface RunningServer {
  port: number
  /** The address the server bound: `127.0.0.1` unless `GOTS_SERVE_HOST` named another. */
  hostname: string
  pruneOldEvents(): Promise<number>
  tickRoutines(): Promise<void>
  waitForRoutines(): Promise<void>
  close(): Promise<void>
}

export async function startServer(options: {
  store: HostStore
  port?: number
  /** The address to bind; loopback unless `GOTS_SERVE_HOST` named another. */
  hostname?: string
  agents?: Partial<Record<"claude" | "codex", Agent>>
  keepaliveMs?: number
  clock?: Clock
  maxRunningAgents?: number
  maxOpenStreams?: number
  maxClientQueue?: number
  routineTimezone?: string
  routineTickMs?: number
  routineApprovalTimeoutMs?: number
  afterRoutineClaim?: RoutineSchedulerOptions["afterClaimHook"]
  /** Set false to keep no request log. */
  accessLog?: boolean
  /** Claude Code's config folder, whose skills a Claude profile lists; `~/.claude` by default. */
  claudeConfigDir?: string
  /** What notifications are sent with: the global `fetch` unless a test hands its own. */
  fetch?: typeof fetch
  /** How notifications resolve a push service's name: the system resolver unless a test hands one. */
  lookup?: (host: string) => Promise<string[]>
  /** The worktree branch name generator: the short random pair unless a test hands its own. */
  branchName?: () => string
  /** The voice that speaks a reply block; this machine's own OS voice by default. */
  speak?: SpeakFn
}): Promise<RunningServer> {
  const releaseLock = await acquireServiceLock(lockPath(options.store.home))
  const clock = options.clock ?? SYSTEM_CLOCK
  const runStore = new RunStore(options.store.home, clock)
  const projectStore = new ProjectStore(options.store.home, clock, options.branchName)
  const push = new PushService({
    home: options.store.home,
    readChats: (profile) => options.store.readChats(profile),
    sessionTitle: async (profile, sessionId) =>
      (await runStore.readSessionMeta(profile, sessionId))?.title,
    ...(options.fetch ? { fetch: options.fetch } : {}),
    ...(options.lookup ? { lookup: options.lookup } : {}),
  })
  const supervisor = new RunSupervisor({
    hostStore: options.store,
    runStore,
    projectStore,
    agents: options.agents ?? {},
    clock,
    maxRunningAgents: options.maxRunningAgents,
    maxOpenStreams: options.maxOpenStreams,
    maxClientQueue: options.maxClientQueue,
    onNotice: ({ profile, sessionId, kind, body, project }) => {
      void push.notify(profile, kind, sessionId, { ...(body ? { body } : {}), project })
    },
  })
  const scheduler = new RoutineScheduler({
    home: options.store.home,
    hostStore: options.store,
    supervisor,
    clock,
    timeZone: options.routineTimezone,
    tickMs: options.routineTickMs,
    approvalTimeoutMs: options.routineApprovalTimeoutMs,
    afterClaimHook: options.afterRoutineClaim,
    onRunFailed: ({ profile, jobId, name }) => {
      void push.notify(profile, "routine_failed", jobId, name ? { title: name } : {})
    },
  })
  projectStore.setBusyCheck((profile, sessionId) => supervisor.isSessionActive(profile, sessionId))

  try {
    await supervisor.recoverOnStartup()
    await scheduler.recoverOnStartup()
    const cfg = await options.store.readConfig()
    const profiles = cfg && cfg.profiles.length > 0 ? cfg.profiles.map((p) => p.name) : ["default"]
    await projectStore.resumeCloses(profiles)
  } catch (err) {
    await releaseLock()
    throw err
  }

  scheduler.start()

  const accessLog =
    options.accessLog === false ? undefined : new AccessLog(accessLogPath(options.store.home))
  const hostname = options.hostname ?? DEFAULT_BIND_HOST
  const app = createApp({
    store: options.store,
    supervisor,
    projectStore,
    scheduler,
    push,
    keepaliveMs: options.keepaliveMs,
    accessLog,
    claudeConfigDir: options.claudeConfigDir,
    speak: options.speak,
    // A widened bind answers on addresses that reach this machine directly, which the Host guard
    // admits by name; a loopback bind admits nothing beyond loopback.
    allowedHosts: hostsForBind(hostname),
  })
  const port = options.port ?? 8765

  let httpServer: ReturnType<typeof serve>
  try {
    httpServer = await new Promise<ReturnType<typeof serve>>((resolve, reject) => {
      const server = serve(
        {
          fetch: app.fetch,
          hostname,
          port,
        },
        () => resolve(server),
      )
      server.once("error", reject)
    })
  } catch (err) {
    scheduler.stop()
    await supervisor.shutdown()
    await scheduler.waitForRoutines()
    await projectStore.waitForCloses()
    await releaseLock()
    throw err
  }

  const address = httpServer.address()
  const actualPort = typeof address === "object" && address ? address.port : port
  let closed = false

  return {
    port: actualPort,
    hostname,
    pruneOldEvents: () => supervisor.pruneOldEvents(),
    tickRoutines: () => scheduler.tick(),
    waitForRoutines: () => scheduler.waitForRoutines(),
    async close() {
      if (closed) return
      closed = true
      scheduler.stop()
      await supervisor.shutdown()
      await scheduler.waitForRoutines()
      await projectStore.waitForCloses()
      await push.drain()
      await new Promise<void>((resolve) => {
        httpServer.close(() => resolve())
      })
      await accessLog?.flush()
      await releaseLock()
    },
  }
}
