/**
 * Settings › Developer › Speed test: reads the picked bot's host and drives `SpeedTestView`. The
 * test runs on the host (ADR 0330), so this page only starts, reads back and stops it; a running
 * test is read again every `SPEED_TEST_MS` while the page is open, and nothing else is asked.
 */
import { useEffect, useMemo, useState } from "react"

import { ModelChooser } from "@/components/model-picker"
import { Presence } from "@/components/presence"
import { AskOnce, BottomSheet, SheetRow } from "@/components/sheets"
import { SessionsSheet, SpeedForm, SpeedResults, SpeedTestView } from "@/components/speed-test"
import { SPEED_TEST_MS } from "@/lib/freshness"
import { usePluginInfo } from "@/lib/plugin-info"
import { useAllProfiles } from "@/lib/shared-records"
import {
  readSpeedTest,
  readSpeedTests,
  removeSpeedTest,
  speedTestBot,
  startSpeedTest,
  stopSpeedTest,
} from "@/lib/speed-test-host"
import {
  addModel,
  draftOf,
  EMPTY_DRAFT,
  pickModel,
  SPEED_TEST_FEATURE,
  type SpeedDraft,
  testTitle,
  type SpeedTest,
} from "@/lib/speed-test"
import { useModelMenu } from "@/lib/use-model-menu"

const words = (error: unknown) => (error instanceof Error ? error.message : "Something went wrong.")

export function SpeedTestSettings() {
  const profiles = useAllProfiles()
  const bots = useMemo(() => (profiles ?? []).filter((one) => !one.disabled), [profiles])
  const [botId, setBotId] = useState<string>()
  const bot = bots.find((one) => one.id === botId) ?? bots[0]
  const host = useMemo(
    () => (bot ? { baseUrl: bot.baseUrl, apiKey: bot.apiKey } : undefined),
    [bot],
  )
  const info = usePluginInfo(host)
  const supported = info?.features.includes(SPEED_TEST_FEATURE) === true
  const models = useModelMenu(host, supported)
  const [draft, setDraft] = useState<SpeedDraft>(EMPTY_DRAFT)
  const [list, setList] = useState<SpeedTest[]>()
  const [latest, setLatest] = useState<SpeedTest>()
  const [opened, setOpened] = useState<SpeedTest>()
  const [sessions, setSessions] = useState<{ test: SpeedTest; contestant: number }>()
  const [picking, setPicking] = useState<"model" | "extra" | "bot">()
  const [composing, setComposing] = useState(false)
  const [starting, setStarting] = useState(false)
  const [stopping, setStopping] = useState(false)
  const [error, setError] = useState<string>()
  const [asking, setAsking] = useState<string>()
  const [round, setRound] = useState(0)

  // The page opens on a bot whose host can run a test: the store keeps bots in address order, so a
  // Gots CLI host, which races no providers, can stand first and hold a page only it could refuse.
  useEffect(() => {
    if (botId || !bots.length) return
    let gone = false
    void speedTestBot(bots).then((one) => {
      if (!gone && one) setBotId(one.id)
    })
    return () => {
      gone = true
    }
  }, [bots, botId])

  // The list, and the newest test whole; while it runs both are read again on a timer.
  useEffect(() => {
    if (!host || !supported) return
    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout> | undefined
    const read = async () => {
      try {
        const tests = await readSpeedTests(host, controller.signal)
        if (controller.signal.aborted) return
        setList(tests)
        const newest = tests[0]
        const whole = newest ? await readSpeedTest(host, newest.id, controller.signal) : undefined
        if (controller.signal.aborted) return
        setLatest(whole)
        if (whole?.state === "running") timer = setTimeout(read, SPEED_TEST_MS)
      } catch {
        if (!controller.signal.aborted) timer = setTimeout(read, SPEED_TEST_MS * 5)
      }
    }
    void read()
    return () => {
      controller.abort()
      clearTimeout(timer)
    }
  }, [host, supported, round])

  const unsupported = !bot
    ? "Link a bot first."
    : info === null
      ? "The host isn't answering."
      : info && !supported
        ? info.runtime
          ? "A Gots CLI host races no providers."
          : "Needs Gots plugin 0.173.0 or newer on this host."
        : undefined
  // Nothing is drawn while the bot is still being picked, so the page never opens on the one bot a
  // Gots CLI host stands for and flashes its refusal before the right bot arrives.
  if (!botId && bots.length > 1) return null
  if (info === undefined && bot) return null

  const running = latest?.state === "running"
  const start = async () => {
    if (!host) return
    setStarting(true)
    setError(undefined)
    try {
      const test = await startSpeedTest(host, draft)
      setLatest(test)
      setComposing(false)
      setRound((n) => n + 1)
    } catch (failed) {
      setError(words(failed))
    } finally {
      setStarting(false)
    }
  }
  const stop = async () => {
    if (!host || !latest) return
    setStopping(true)
    try {
      await stopSpeedTest(host, latest.id)
    } catch (failed) {
      setError(words(failed))
    } finally {
      setStopping(false)
    }
  }
  const open = async (id: string) => {
    if (!host) return
    try {
      setOpened(await readSpeedTest(host, id))
    } catch (failed) {
      setError(words(failed))
    }
  }
  const remove = async (id: string) => {
    if (!host) return
    setAsking(undefined)
    try {
      await removeSpeedTest(host, id)
      setOpened(undefined)
      setRound((n) => n + 1)
    } catch (failed) {
      setError(words(failed))
    }
  }

  const menu = models.menu
  const form = (
    <SpeedForm
      draft={draft}
      menu={menu}
      bot={bots.length > 1 ? bot?.name : undefined}
      onBot={() => setPicking("bot")}
      onDraft={setDraft}
      onModel={() => setPicking("model")}
      onAdd={() => setPicking("extra")}
      onStart={() => void start()}
      starting={starting}
      busy={running}
      error={error}
    />
  )
  return (
    <>
      <SpeedTestView
        unsupported={unsupported}
        bot={bots.length > 1 ? bot?.name : undefined}
        onBot={() => setPicking("bot")}
        latest={latest}
        earlier={(list ?? []).slice(1)}
        menu={menu}
        form={form}
        onSessions={(test, contestant) => setSessions({ test, contestant })}
        onNew={() => {
          setError(undefined)
          if (latest && !draft.model) setDraft(draftOf(latest))
          setComposing(true)
        }}
        onStop={() => void stop()}
        stopping={stopping}
        onRemove={latest ? () => setAsking(latest.id) : undefined}
        onOpen={(id) => void open(id)}
      />
      <Presence>
        {composing && !picking && (
          <BottomSheet label="New test" onClose={() => setComposing(false)}>
            {form}
          </BottomSheet>
        )}
      </Presence>
      <Presence>
        {(picking === "model" || picking === "extra") && (
          <BottomSheet
            label="Model"
            onClose={() => setPicking(undefined)}
            className="max-h-[min(640px,85dvh)]"
          >
            <ModelChooser
              botName={bot?.name ?? "Bot"}
              title={picking === "extra" ? "Add another model" : "Pick a model"}
              none={null}
              menu={menu}
              catalog={models.catalog}
              recent={[]}
              scores={false}
              onPick={(pick) => {
                setPicking(undefined)
                if (!pick) return
                setDraft(
                  picking === "extra" ? addModel(menu, draft, pick) : pickModel(menu, draft, pick),
                )
              }}
              onRefresh={models.refresh}
              refreshing={models.refreshing}
              onClose={() => setPicking(undefined)}
            />
          </BottomSheet>
        )}
      </Presence>
      <Presence>
        {picking === "bot" && (
          <BottomSheet label="Bot" onClose={() => setPicking(undefined)}>
            <p className="px-1 pb-2 text-lg font-semibold">Bot</p>
            {bots.map((one) => (
              <SheetRow
                key={one.id}
                title={one.name}
                sub={new URL(one.baseUrl).host}
                checked={undefined}
                onClick={() => {
                  setPicking(undefined)
                  setBotId(one.id)
                  setDraft(EMPTY_DRAFT)
                  setList(undefined)
                  setLatest(undefined)
                }}
              />
            ))}
          </BottomSheet>
        )}
      </Presence>
      <Presence>
        {opened && !sessions && (
          <BottomSheet label={testTitle(opened)} onClose={() => setOpened(undefined)}>
            <SpeedResults
              test={opened}
              menu={menu}
              onSessions={(contestant) => setSessions({ test: opened, contestant })}
              onRemove={() => setAsking(opened.id)}
            />
          </BottomSheet>
        )}
      </Presence>
      <Presence>
        {sessions && (
          <SessionsSheet
            test={sessions.test.id === latest?.id ? latest : sessions.test}
            at={sessions.contestant}
            menu={menu}
            onClose={() => setSessions(undefined)}
          />
        )}
      </Presence>
      <Presence>
        {asking && (
          <AskOnce
            title="Delete this test?"
            body="Its figures go from the host."
            yes="Delete"
            no="Keep"
            onYes={() => void remove(asking)}
            onNo={() => setAsking(undefined)}
          />
        )}
      </Presence>
    </>
  )
}
