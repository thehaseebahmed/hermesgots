/**
 * A bot's model menu, as its host answers it (`chat-next/api`'s `readModels`), and models.dev's
 * catalog beside it, read again after a change: what the model chooser draws, wherever it opens.
 *
 * The answer is what this session last saw the host say, and what the device kept (`profile-host`'s
 * `readModelMenu`): returning to the profile draws the model at once and asks the host only when
 * the answer is past `MODELS_MS`, with the kept copy standing while it reads.
 */
import { useEffect, useState } from "react"

import type { ModelMenu } from "@/chat-next/api"
import type { ModelChoice, Profile } from "@/lib/db"
import { MODELS_MS } from "@/lib/freshness"
import { keepAnswer, keptAnswer } from "@/lib/host-answers"
import { useHostChanges } from "@/lib/host-stream"
import { loadCatalog, type Catalog } from "@/lib/model-catalog"
import { hostProfileOf, type HostConnection } from "@/lib/plugin-info"
import { readModelMenu } from "@/lib/profile-host"
import { useAllProfiles } from "@/lib/shared-records"

/** What this session last saw the host answer, per connection, so a return opens from it at once. */
const remembered = new Map<string, { at: number; menu: ModelMenu }>()

/** The model a switch just confirmed, until a host answer replaces it. A kept copy never outranks it. */
const applied = new Map<string, ModelMenu>()

/** Drops the in-memory entries, for a test that would otherwise run beside the last one. */
export function forgetModelMenus() {
  remembered.clear()
  applied.clear()
}

const NO_PROFILES: Profile[] = []
const SETTINGS_KINDS = ["settings"] as const

/** The host's model menu and models.dev's catalog, read again after a change. */
export function useModelMenu(host: HostConnection | undefined, offered: boolean) {
  const [menu, setMenu] = useState<{ key: string; menu: ModelMenu | null }>()
  const [catalog, setCatalog] = useState<Catalog>()
  const [round, setRound] = useState({ n: 0, refresh: false })
  const [refreshing, setRefreshing] = useState(false)
  const [stale, setStale] = useState(false)
  const server = host?.baseUrl
  const apiKey = host?.apiKey
  const key = `${server}\n${apiKey}`
  const profiles = useAllProfiles()
  const profile = hostProfileOf(profiles, host)
  useHostChanges(offered && profile ? [profile] : NO_PROFILES, SETTINGS_KINDS, () =>
    setRound((r) => ({ n: r.n + 1, refresh: false })),
  )
  useEffect(() => {
    if (!offered || server === undefined || apiKey === undefined) return
    const k = `${server}\n${apiKey}`
    // A visit inside the window opens from the last answer and asks nothing.
    if (round.n === 0 && !round.refresh && (remembered.get(k)?.at ?? 0) + MODELS_MS > Date.now())
      return
    const controller = new AbortController()
    // A reload has the device's copy before the host answers: draw it while the read is out.
    if (!remembered.has(k)) {
      void keptAnswer<ModelMenu>(server, "model", "menu").then((kept) => {
        if (controller.signal.aborted || !kept || remembered.has(k)) return
        setMenu({ key: k, menu: kept.value })
      })
    }
    readModelMenu(
      { baseUrl: server, apiKey },
      { refresh: round.refresh, signal: controller.signal },
    ).then(
      ({ value, kept }) => {
        if (controller.signal.aborted) return
        const justSwitched = applied.get(k)
        if (!kept) applied.delete(k)
        const menu = kept && justSwitched ? justSwitched : value
        remembered.set(k, { at: Date.now(), menu })
        setRefreshing(false)
        setStale(kept)
        setMenu({ key: k, menu })
      },
      () => {
        if (controller.signal.aborted) return
        setRefreshing(false)
        setStale(true)
        const justSwitched = applied.get(k)
        if (justSwitched) setMenu({ key: k, menu: justSwitched })
        // A failed read keeps the copy already on screen; with nothing to show, say it couldn't.
        else if (!remembered.has(k)) setMenu({ key: k, menu: null })
      },
    )
    return () => controller.abort()
  }, [offered, server, apiKey, round])
  useEffect(() => {
    if (!offered) return
    let gone = false
    void loadCatalog().then((read) => !gone && setCatalog(read))
    return () => {
      gone = true
    }
  }, [offered])
  const shown = menu?.key === key ? menu.menu : remembered.get(key)?.menu
  const own: ModelChoice | undefined =
    shown?.model && shown.provider ? { provider: shown.provider, model: shown.model } : undefined
  /** Puts the model the host just confirmed on screen at once, and keeps it on the device. */
  const applyChoice = (choice: ModelChoice) => {
    if (server === undefined || apiKey === undefined) return
    const k = `${server}\n${apiKey}`
    const current = remembered.get(k)?.menu ?? shown
    const providers =
      current?.providers.map((one) =>
        one.slug === choice.provider && !one.models.includes(choice.model)
          ? { ...one, models: [choice.model, ...one.models] }
          : one,
      ) ?? []
    const next: ModelMenu = {
      ...(current ?? { providers: [] }),
      model: choice.model,
      provider: choice.provider,
      providers,
    }
    remembered.set(k, { at: Date.now(), menu: next })
    applied.set(k, next)
    setMenu({ key: k, menu: next })
    setStale(false)
    void keepAnswer(server, "model", "menu", next).catch(() => undefined)
  }
  return {
    menu: shown,
    own,
    catalog,
    refreshing,
    stale,
    applyChoice,
    reread: () => setRound((r) => ({ n: r.n + 1, refresh: false })),
    refresh: () => {
      setRefreshing(true)
      setRound((r) => ({ n: r.n + 1, refresh: true }))
    },
  }
}
