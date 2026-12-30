import { CheckIcon, CopyIcon, SquareIcon, Volume2Icon } from "lucide-react"
import { createContext, useContext, useEffect, type ReactNode } from "react"

import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import { copyText, useCopied } from "@/lib/copied"
import { speakBlock, stopSpeaking, useSpeaking, type Speaker } from "@/lib/host-speak"
import { REPLY_EDGE } from "@/lib/layout"
import { blockWords, carriesProse } from "@/lib/speak"
import { cn } from "@/lib/utils"

/**
 * The bot's host that a block's play symbol speaks through, where the screen has one to give: a reply
 * drawn in a chat of a bot that can be called, and nowhere else, so a thread with no host behind it
 * offers the words to copy alone rather than a symbol that could only fail.
 */
const Voice = createContext<Speaker | undefined>(undefined)

export function VoiceProvider({ host, children }: { host?: Speaker; children: ReactNode }) {
  return <Voice.Provider value={host}>{children}</Voice.Provider>
}

/**
 * The symbols a block of a reply ends on, drawn under the words they act on: Copy takes the block —
 * the text that stood between the two parts around it — as it is written, markdown and all, since
 * that is what the reply holds; Play speaks it in the bot's own voice, and a second press stops it.
 *
 * The pair is drawn small and muted, on the reply's own edge, and each is given the 44px target a
 * phone needs through its own box rather than its mark, so the symbols sit under the words without
 * pushing the next part away from them.
 */
export function BlockActions({ id, text }: { id: string; text: string }) {
  const host = useContext(Voice)
  const { copied, noteCopied } = useCopied()
  const speaking = useSpeaking(id)
  // A reply that leaves the thread — a chat left, another one opened — takes its sound with it.
  useEffect(() => () => stopSpeaking(id), [id])
  // A block that is nothing but a fenced block of code has nothing of its own to take: the fence
  // carries its own copy of the source, and code is not what a reader asks to have read out.
  if (!carriesProse(text)) return null
  const target = "relative text-muted-foreground after:absolute after:-inset-1.5 after:content-['']"
  return (
    <div className={cn(REPLY_EDGE, "flex items-center gap-1")}>
      <Button
        variant="ghost"
        size="icon-sm"
        className={target}
        aria-label={copied ? "Copied" : "Copy this text"}
        onClick={() => void copyText(blockWords(text), noteCopied)}
      >
        {copied ? <CheckIcon /> : <CopyIcon />}
      </Button>
      {host ? (
        <Button
          variant="ghost"
          size="icon-sm"
          className={target}
          aria-label={speaking === "playing" ? "Stop speaking" : "Speak this text"}
          aria-pressed={Boolean(speaking)}
          onClick={() => void speakBlock(id, host, text)}
        >
          {speaking === "waiting" ? (
            <Spinner />
          ) : speaking === "playing" ? (
            <SquareIcon className="fill-current" />
          ) : (
            <Volume2Icon />
          )}
        </Button>
      ) : null}
    </div>
  )
}
