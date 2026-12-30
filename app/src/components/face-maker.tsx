/**
 * The bot's face maker, on the profile's pencil: its coin with eyes (`BotCoin`), as DESIGN.md's Bot
 * coins draw it. A colour, eyes, a finish, a shape and a tone, each a row of 44 px radios with a
 * name, and Shuffle, which also turns the edge. A pick another bot already wears says so, since a
 * new look should be one no other bot has. Save keeps it on the bot's profile, synced to every device.
 * A Claude or Codex bot wears its agent's outline, so its maker offers no shape: everything else is
 * the owner's, as on any coin.
 * The profile board draws this same maker, so the face picked here is the face shown everywhere.
 */
import { ShuffleIcon } from "lucide-react"
import { useState, type ReactNode } from "react"

import { BotCoin } from "@/components/bot-coin"
import { HUB_CLASS, HUES, hubStyle } from "@/components/coin"
import { EYES, FINISHES, LOBES, sameFace, savedFace, type Face } from "@/lib/face"
import { faceType, shuffledFace } from "@/lib/new-face"
import { cn } from "@/lib/utils"

const EYE_NAMES: Record<Face["eyes"], string> = {
  pill: "Pill",
  dot: "Dot",
  square: "Square",
  oval: "Oval",
  diamond: "Diamond",
  line: "Line",
  visor: "Visor",
}

const FINISH_NAMES: Record<Face["finish"], string> = {
  matte: "Matte",
  chalk: "Chalk",
  glass: "Glass",
  clay: "Clay",
  metal: "Metal",
  neon: "Neon",
}

export function FaceMaker({
  name,
  face: start,
  others,
  onSave,
  onCancel,
}: {
  /** The bot's name, which every coin here is read out with. */
  name: string
  face: Face
  /** The other bots' names and faces, to warn of a twin. */
  others: { name: string; face: Face }[]
  onSave: (face: Face) => void
  onCancel: () => void
}) {
  const [face, setFace] = useState(start)
  const set = (change: Partial<Face>) => setFace((f) => ({ ...f, ...change }))
  const twin = others.find((other) => faceType(other.face) === faceType(face))
  const changed = !sameFace(face, start)
  return (
    <div className="flex min-h-0 flex-col gap-4">
      <div className="flex items-center justify-center gap-4 pt-1">
        <BotCoin face={face} label={name} size={88} />
        <button
          type="button"
          onClick={() =>
            setFace(
              shuffledFace(
                String(Math.random()),
                face,
                others.map((other) => other.face),
              ),
            )
          }
          className="inline-flex h-11 items-center gap-2 rounded-full bg-muted px-4 font-medium whitespace-nowrap hover:bg-accent"
        >
          <ShuffleIcon className="size-4" aria-hidden /> Shuffle
        </button>
      </div>
      <p role="status" className="min-h-5 text-center text-sm text-muted-foreground">
        {twin ? `${twin.name} already looks like this.` : ""}
      </p>
      <div className="-mx-1 flex min-h-0 flex-col gap-4 overflow-y-auto px-1 pb-1">
        <Choices label="Colour">
          {HUES.map(({ name: hueName, hue }) => (
            <Radio
              key={hueName}
              label={hueName}
              on={face.hue === hue}
              onPick={() => set({ hue })}
              className="rounded-full"
            >
              <span
                className={cn("size-9 rounded-full bg-(--hub)", HUB_CLASS)}
                style={hubStyle(hue)}
              />
            </Radio>
          ))}
        </Choices>
        <Choices label="Eyes">
          {EYES.map((eyes) => (
            <Radio
              key={eyes}
              label={EYE_NAMES[eyes]}
              on={face.eyes === eyes}
              onPick={() => set({ eyes })}
            >
              <BotCoin face={{ ...face, eyes }} label={EYE_NAMES[eyes]} size={36} still />
            </Radio>
          ))}
        </Choices>
        <Choices label="Finish">
          {FINISHES.map((finish) => (
            <Radio
              key={finish}
              label={FINISH_NAMES[finish]}
              on={face.finish === finish}
              onPick={() => set({ finish })}
            >
              <BotCoin face={{ ...face, finish }} label={FINISH_NAMES[finish]} size={36} still />
            </Radio>
          ))}
        </Choices>
        {!face.shape && (
          <Choices label="Shape">
            {LOBES.map((lobes) => {
              const label = lobes ? `${lobes} bumps` : "Circle"
              return (
                <Radio
                  key={lobes}
                  label={label}
                  on={face.lobes === lobes}
                  onPick={() => set({ lobes })}
                >
                  <BotCoin face={{ ...face, lobes }} label={label} size={36} still />
                </Radio>
              )
            })}
          </Choices>
        )}
        <Choices label="Tone">
          {(["solid", "light"] as const).map((tone) => {
            const label = tone === "solid" ? "Solid" : "Light"
            return (
              <Radio key={tone} label={label} on={face.tone === tone} onPick={() => set({ tone })}>
                <BotCoin face={{ ...face, tone }} label={label} size={36} still />
              </Radio>
            )
          })}
        </Choices>
      </div>
      <div className="flex justify-end gap-2 pt-1">
        <button
          type="button"
          onClick={onCancel}
          className="h-11 rounded-full px-4 font-medium whitespace-nowrap hover:bg-accent"
        >
          Cancel
        </button>
        <button
          type="button"
          disabled={!changed}
          onClick={() => onSave(savedFace(face))}
          className="h-11 rounded-full bg-(--hub) px-5 font-semibold whitespace-nowrap text-primary-foreground disabled:opacity-50"
        >
          Save
        </button>
      </div>
    </div>
  )
}

function Choices({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <p className="px-1 text-sm font-semibold text-muted-foreground">{label}</p>
      <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-1.5">
        {children}
      </div>
    </div>
  )
}

function Radio({
  label,
  on,
  onPick,
  className,
  children,
}: {
  label: string
  on: boolean
  onPick: () => void
  className?: string
  children: ReactNode
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={on}
      aria-label={label}
      title={label}
      onClick={onPick}
      className={cn(
        "inline-flex size-11 items-center justify-center rounded-xl",
        on ? "ring-2 ring-(--hub) ring-offset-2 ring-offset-popover" : "hover:bg-accent",
        className,
      )}
    >
      {children}
    </button>
  )
}
