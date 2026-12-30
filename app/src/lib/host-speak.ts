import { useSyncExternalStore } from "react"

import { blockWords, REFUSED, refusalOf } from "@/lib/speak"
import { tell } from "@/lib/tell"

/** The bot's host as a press needs it: one call that speaks words and answers the sound. */
export type Speaker = { speak: (text: string) => Promise<Blob> }

/** What a block's play symbol shows while it acts: waiting for the host, or the sound itself. */
export type Speaking = "waiting" | "playing"

type Press = {
  id: string
  state: Speaking
  audio?: HTMLAudioElement
  url?: string
  finish?: (played: boolean) => void
}

/**
 * The one sound the app is making. A reply may offer a symbol under every block, so this is held
 * here rather than in a row: pressing a second block takes the first one's place, and a block's
 * own symbol pressed again stops it.
 */
let press: Press | undefined

/** Whoever draws a symbol's state: one announcement, every time what is speaking changes. */
const listeners = new Set<() => void>()

function announce() {
  for (const listener of listeners) listener()
}

/** Lets go of the sound (and the blob behind it), and says so to whoever is drawing it. */
function settle(played = false) {
  if (!press) return
  const let_go = press
  press = undefined
  let_go.audio?.pause()
  if (let_go.audio) let_go.audio.src = ""
  if (let_go.url) URL.revokeObjectURL(let_go.url)
  let_go.finish?.(played)
  announce()
}

/** Stops what is speaking: that block's symbol pressed again, or the thread it was spoken from left. */
export function stopSpeaking(id?: string) {
  if (!press || (id !== undefined && press.id !== id)) return
  settle()
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

function speakingOf(id: string): Speaking | undefined {
  return press?.id === id ? press.state : undefined
}

/** What the symbol of block `id` draws, and nothing when it is silent. */
export function useSpeaking(id: string) {
  return useSyncExternalStore(
    subscribe,
    () => speakingOf(id),
    () => undefined,
  )
}

/**
 * Speaks one block of a reply in the bot's own voice, or stops it where it is already speaking.
 *
 * The element is made here, inside the press, before the host is asked: a phone only lets a sound
 * start from a press it saw, and a press that awaited a request first is one it did not. The host's
 * answer fills in the source, and a refusal — a host with nothing to speak with, one that took too
 * long, one that isn't there — is said in a toast rather than a symbol that silently returned.
 */
export async function speakBlock(id: string, host: Speaker, text: string) {
  if (press?.id === id) {
    settle()
    return
  }
  settle()
  const words = blockWords(text)
  if (!words) return
  const audio = typeof Audio === "function" ? new Audio() : undefined
  const mine: Press = { id, state: "waiting", audio }
  press = mine
  announce()
  try {
    const sound = await host.speak(words)
    // Another block took the press, or this one was stopped, while the host was speaking.
    if (press !== mine) return
    if (!audio) {
      settle()
      return
    }
    mine.url = URL.createObjectURL(sound)
    audio.src = mine.url
    audio.onended = () => {
      if (press === mine) settle()
    }
    // A file that won't decode, or a type this browser can't play, never ends: it fails, and a press
    // that only listened for the end would stay a spinner with its blob URL held for the session.
    audio.onerror = () => {
      if (press !== mine) return
      settle()
      tell.error(REFUSED.sound)
    }
    mine.state = "playing"
    announce()
    await audio.play()
  } catch (error) {
    if (press !== mine) return
    settle()
    tell.error(REFUSED[refusalOf(error)])
  }
}

/** A voice turn uses the same owned audio element lifecycle as read-aloud. */
export async function playSpeech(
  id: string,
  getSound: () => Promise<Blob>,
  onPlaying: () => void,
): Promise<boolean> {
  settle()
  const audio = new Audio()
  let resolve!: (played: boolean) => void
  const complete = new Promise<boolean>((done) => {
    resolve = done
  })
  const mine: Press = { id, state: "waiting", audio, finish: resolve }
  press = mine
  announce()
  try {
    const sound = await getSound()
    if (press !== mine) return false
    mine.url = URL.createObjectURL(sound)
    audio.src = mine.url
    audio.onended = () => {
      if (press === mine) settle(true)
    }
    audio.onerror = () => {
      if (press === mine) settle()
    }
    mine.state = "playing"
    announce()
    onPlaying()
    await audio.play()
    return await complete
  } catch (error) {
    if (press === mine) {
      settle()
      throw error
    }
    return false
  }
}
