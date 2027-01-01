import { useEffect, useMemo, useState } from "react"
import { useLiveQuery } from "dexie-react-hooks"

import { LinkStep } from "@/components/link-step"
import { SetupView, type FaceChoice, type SetupBot } from "@/components/setup/setup-view"
import { ThisMacSetup } from "@/components/this-mac"
import { hostLabel, renameBot, useHostAnswers } from "@/lib/bots"
import { db, updateProfile, writeSetting, type Profile } from "@/lib/db"
import { isDesktop } from "@/lib/desktop"
import {
  READY_FACES,
  agentStart,
  faceOf,
  readyFace,
  sameFace,
  savedFace,
  type Face,
} from "@/lib/face"
import { faceType, newFace } from "@/lib/new-face"
import { useSyncServer } from "@/lib/link-host-runtime"
import { morphFace } from "@/lib/motion"
import { setupStep, type Step } from "@/lib/setup-step"
import type { LinkState } from "@/lib/setup-threads"
import { play } from "@/lib/sounds"
import { syncNow } from "@/lib/sync"

/** What the reader changed about a bot here, kept until Open Gots saves it. */
interface Draft {
  face?: Face
  name?: string
}

/** How long a host that just joined shows its cable plugged in before the bots come out of it. */
const JOINED_MS = 500
/** How long the last step waits for the chat to draw, so its coin has somewhere to land. */
const LAND_MS = 600

/** Resolves once the chat has drawn the face the setup's coin turns into. */
const landed = () =>
  new Promise<void>((resolve) => {
    const until = Date.now() + LAND_MS
    // A timer rather than a frame: a view transition draws no frames while it waits for this.
    const look = () => {
      if (document.querySelector("[data-bot-face]:not([data-threads])") || Date.now() > until)
        resolve()
      else window.setTimeout(look, 16)
    }
    look()
  })

/**
 * First run: welcome, link a host by its Hermes sign-in, or by the key or QR code `hermes gots link`
 * prints (or, in the Mac app, make this Mac the host), then meet the bots that joined and make the
 * first one yours. `SetupView` draws it.
 */
export function Setup() {
  const syncServer = useSyncServer()
  const profiles = useLiveQuery(() => db.profiles.toArray(), [])
  const bots = useMemo(
    () => (profiles ?? []).filter((p) => !p.disabled).sort((a, b) => a.createdAt - b.createdAt),
    [profiles],
  )
  const answers = useHostAnswers(bots)

  const [chosen, setChosen] = useState<Step>()
  const [link, setLink] = useState<LinkState>("idle")
  const [copies, setCopies] = useState(0)
  const [drafts, setDrafts] = useState<Record<string, Draft>>({})
  const [picked, setPicked] = useState<string>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()

  const wanted = chosen ?? setupStep({ syncServer, bots: bots.length })
  // The bots can go while they are on screen, as when another device deletes them.
  const step = wanted === "meet" && profiles && !bots.length ? "link" : wanted

  /** A bot's face as this screen shows it: the one picked here, its own, or a free one to start. */
  const worn = (p: Profile): Face => {
    const draft = drafts[p.id]?.face
    if (draft) return faceOf(draft, p.id, p.runtime)
    if (p.face) return faceOf(p.face, p.id, p.runtime)
    const rest = (profiles ?? []).filter((one) => one.id !== p.id)
    return faceOf(
      agentStart(
        newFace(
          p.id,
          rest.map((one) => faceOf(drafts[one.id]?.face ?? one.face, one.id, one.runtime)),
        ),
        p.runtime,
      ),
      p.id,
      p.runtime,
    )
  }
  const views: SetupBot[] = bots.map((p) => ({
    id: p.id,
    name: drafts[p.id]?.name ?? p.name,
    face: worn(p),
    host: hostLabel(p.baseUrl),
    away: answers[p.id] === false,
  }))
  const selected = Math.max(
    0,
    bots.findIndex((p) => p.id === picked),
  )
  const bot = bots.at(selected)

  // A bot pulled from sync already wears the face picked for it, so it is only shown. Tapping a bot
  // asks for its picker, and one that opened with a picker keeps it.
  const [asked, setAsked] = useState<string[]>([])
  if (step === "meet" && bot && !bot.face && !asked.includes(bot.id)) setAsked([...asked, bot.id])
  let faces: FaceChoice[] | undefined
  if (bot && asked.includes(bot.id)) {
    const face = worn(bot)
    const used = new Set(
      (profiles ?? []).filter((p) => p.id !== bot.id).map((p) => faceType(worn(p))),
    )
    faces = READY_FACES.map(({ name }, i) => {
      const one = faceOf(readyFace(i), bot.id, bot.runtime)
      const on = sameFace(one, face)
      return { name, face: one, on, taken: used.has(faceType(one)) && !on }
    })
  }
  const change = (draft: Draft) => {
    if (!bot) return
    setError(undefined)
    setDrafts((held) => ({ ...held, [bot.id]: { ...held[bot.id], ...draft } }))
  }

  const joined = bots.length > 0
  useEffect(() => {
    if ((step !== "link" && step !== "mac") || !joined) return
    const timer = window.setTimeout(() => {
      setChosen("meet")
      setLink("idle")
    }, JOINED_MS)
    return () => window.clearTimeout(timer)
  }, [step, joined])

  const finish = () => {
    morphFace(async () => {
      await writeSetting("setupDone", true)
      play("achievement")
      await landed()
    })
  }
  const save = async () => {
    setBusy(true)
    setError(undefined)
    let at: string | undefined
    try {
      for (const p of bots) {
        at = p.id
        const face = worn(p)
        const own = p.face && faceOf(p.face, p.id, p.runtime)
        const picks = Boolean(drafts[p.id]?.face) || asked.includes(p.id)
        if (picks && !(own && sameFace(own, face)))
          await updateProfile(p.id, { face: savedFace(face) })
        const name = drafts[p.id]?.name?.trim()
        if (name && name !== p.name) await renameBot(p, name)
      }
      void syncNow()
      finish()
    } catch (reason) {
      setPicked(at)
      setError(reason instanceof Error ? reason.message : "Couldn’t rename it.")
    } finally {
      setBusy(false)
    }
  }
  const go = (next: Step) => {
    setLink("idle")
    setChosen(next)
  }

  return (
    <SetupView
      step={step}
      link={joined && step !== "meet" ? "linked" : link}
      linkStep={<LinkStep onState={setLink} onCopied={() => setCopies((n) => n + 1)} />}
      macStep={<ThisMacSetup onBusy={(on) => setLink(on ? "linking" : "idle")} />}
      copies={copies}
      bots={views}
      selected={selected}
      faces={faces}
      busy={busy}
      error={error}
      onLink={() => go("link")}
      onMac={isDesktop() ? () => go("mac") : undefined}
      onBack={() => go("welcome")}
      onSelect={(index) => {
        const id = bots[index]?.id
        if (!id) return
        setPicked(id)
        setError(undefined)
        setAsked((held) => (held.includes(id) ? held : [...held, id]))
      }}
      onFace={(index) => change({ face: readyFace(index) })}
      onName={(name) => change({ name })}
      onDone={() => void save()}
      onSkip={error ? finish : undefined}
    />
  )
}
