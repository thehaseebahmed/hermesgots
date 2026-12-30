/** Settings › Developer › Speed test's routes on the bot's host (`plugin/speed_test.py`). */
import { WRITE_TIMEOUT_MS } from "@/lib/freshness"
import type { Profile } from "@/lib/db"
import { pluginCall, pluginInfo, type HostConnection } from "@/lib/plugin-info"
import { SPEED_TEST_FEATURE, type SpeedDraft, type SpeedTest } from "@/lib/speed-test"

/**
 * The bot whose host runs a test: the first one whose host advertises `speed_test`, else the first
 * the store gives. The bots arrive in address order, so a Gots CLI host can stand first and hold a
 * page that only it could refuse: its `/info` names no speed test, since it races no providers.
 */
export async function speedTestBot(bots: Profile[]): Promise<Profile | undefined> {
  for (const bot of bots) {
    const info = await pluginInfo({ baseUrl: bot.baseUrl, apiKey: bot.apiKey }).catch(() => undefined)
    if (info?.features.includes(SPEED_TEST_FEATURE)) return bot
  }
  return bots[0]
}

export async function readSpeedTests(host: HostConnection, signal?: AbortSignal) {
  const { tests } = await pluginCall<{ tests?: SpeedTest[] }>(host, "/speed-tests", { signal })
  return Array.isArray(tests) ? tests : []
}

export async function readSpeedTest(host: HostConnection, id: string, signal?: AbortSignal) {
  return (
    await pluginCall<{ test: SpeedTest }>(host, `/speed-tests/${encodeURIComponent(id)}`, {
      signal,
    })
  ).test
}

export async function startSpeedTest(host: HostConnection, draft: SpeedDraft) {
  return (
    await pluginCall<{ test: SpeedTest }>(host, "/speed-tests", {
      body: {
        contestants: draft.contestants,
        runs: draft.runs,
        mode: draft.mode,
        probe: draft.probe,
      },
      signal: AbortSignal.timeout(WRITE_TIMEOUT_MS),
    })
  ).test
}

export async function stopSpeedTest(host: HostConnection, id: string) {
  await pluginCall(host, `/speed-tests/${encodeURIComponent(id)}/stop`, {
    body: {},
    signal: AbortSignal.timeout(WRITE_TIMEOUT_MS),
  })
}

export async function removeSpeedTest(host: HostConnection, id: string) {
  await pluginCall(host, `/speed-tests/${encodeURIComponent(id)}/remove`, {
    body: {},
    signal: AbortSignal.timeout(WRITE_TIMEOUT_MS),
  })
}
