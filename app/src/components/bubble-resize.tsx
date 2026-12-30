/**
 * Settings' Resize for the phone's Bubble, opened in place under the card's rows: the mark at rest
 * as it floats over other apps, at the size it has on the phone, with rounded brackets round its
 * corners to drag and how see-through its disc is. It stands over a wallpaper, so what shows
 * through the disc can be seen. The take's pill grows and fades with it.
 */
import { AudioWaveformIcon } from "lucide-react"
import { useState } from "react"

import { BotCoin } from "@/components/bot-coin"
import { HoldWallpaper } from "@/components/hold-wallpaper"
import { ResizeCorners, TransparencySlider } from "@/components/resize-corners"
import {
  BUBBLE_MARK,
  MAX_BUBBLE_SIZE,
  MAX_BUBBLE_TRANSPARENCY,
  bubbleSizeAfter,
  heldBubbleSize,
  type BubbleFrame,
} from "@/lib/bubble-frame"
import type { Face } from "@/lib/face"

/** Room round the largest mark for its corners' 44 px targets. */
const ROOM = 40
/** How much of the disc shows over another app at rest, before any transparency: the phone's 0xC6. */
const DISC_ALPHA = 0xc6 / 0xff
/** The coin and the waveform inside the 52 dp disc, as the phone lays them out. */
const COIN = 40
const WAVE = 24
const CARD = { width: BUBBLE_MARK, height: BUBBLE_MARK, radius: BUBBLE_MARK / 2 }

const percent = (part: number) => `${Math.round(part * 100)}%`

export function BubbleResize({
  frame,
  onFrame,
  bot,
  local,
}: {
  frame: BubbleFrame
  onFrame: (frame: BubbleFrame) => void
  /** The coin the mark wears, unless Local Transcription is on and it wears the waveform. */
  bot: { name: string; face: Face }
  local: boolean
}) {
  const [held, setHeld] = useState<number>()
  const [faded, setFaded] = useState<number | null>(null)
  const size = held ?? frame.size
  const mark = BUBBLE_MARK * size
  const transparency = faded ?? frame.transparency

  const resize = (next: number) => {
    const rounded = Math.round(heldBubbleSize(next) * 100) / 100
    if (rounded !== frame.size) onFrame({ ...frame, size: rounded })
  }

  return (
    <div data-slot="bubble-resize" className="flex flex-col gap-3">
      <div
        className="relative overflow-hidden rounded-[20px] bg-muted select-none"
        style={{ height: BUBBLE_MARK * MAX_BUBBLE_SIZE + 2 * ROOM }}
      >
        <HoldWallpaper className="absolute inset-0 size-full" />
        <div
          aria-hidden
          data-bubble-size={size}
          className="absolute left-1/2 flex items-center justify-center text-disc-foreground"
          style={{ width: mark, height: mark, marginLeft: -mark / 2, bottom: ROOM }}
        >
          {/* The disc fades on its own, so the coin over it stays as solid as on the phone. */}
          <span
            data-bubble-disc
            className="absolute inset-0 rounded-full bg-disc"
            style={{ opacity: DISC_ALPHA * (1 - transparency) }}
          />
          {local ? (
            <AudioWaveformIcon
              className="relative"
              style={{ width: WAVE * size, height: WAVE * size }}
            />
          ) : (
            <span className="relative">
              <BotCoin
                face={bot.face}
                label={bot.name}
                state="ready"
                size={COIN * size}
                still
                dark
              />
            </span>
          )}
        </div>
        <ResizeCorners
          card={CARD}
          zoom={size}
          fit={1}
          bottom={ROOM}
          label={`Resize, ${percent(size)}`}
          grow={bubbleSizeAfter}
          bound={heldBubbleSize}
          onHeld={setHeld}
          onZoom={resize}
        />
      </div>
      <TransparencySlider
        value={frame.transparency}
        max={MAX_BUBBLE_TRANSPARENCY}
        onHeld={setFaded}
        onChange={(transparency) => onFrame({ ...frame, transparency })}
      />
    </div>
  )
}
