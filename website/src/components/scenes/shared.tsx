import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { Stage, type Act, type Layout, type Rect, type StageProps } from '../../stageshow/kit'
import { coinSvg, type CoinState, type FaceName } from '../../lib/coin'
import { cue, isSoundOn, leaveTurn, onSoundChange, takeTurn } from '../../lib/sound'
import type { SoundName } from 'tonette/vanilla'
import './scenes.css'

// What every scene under the hero shares: a stage that fills its card, holds
// its opening picture until most of it is in view, plays its one small story
// and keeps the result. Colours are the site's tokens (scenes.css), so a scene
// follows the page into dark mode without a script.

/** Plays a sound where the story makes one, if the reader has sound on. */
export type Play = (name: SoundName) => void

type SceneProps<S> = Pick<StageProps<S>, 'width' | 'height' | 'compact' | 'cursor'> & {
  name: string
  initial: S
  /** The frame the story ends on, shown whole under reduced motion. */
  poster: S
  script: (a: Act<S>, play: Play) => Promise<void>
  children: (s: S, rect: (name: string) => Rect, layout: Layout) => ReactNode
}

export function Scene<S extends object>({ name, script, children, ...stage }: SceneProps<S>) {
  const box = useRef<HTMLDivElement>(null)
  const seen = useRef(false)
  // Turning sound on lets a story that is already over be heard: it plays again
  const [run, setRun] = useState(0)
  useEffect(() => onSoundChange(() => isSoundOn() && setRun((n) => n + 1)), [])
  useEffect(() => {
    const el = box.current
    if (!el) return
    const watch = new IntersectionObserver(
      (entries) => {
        // A quick scroll can hand over several at once, and only the last is still true
        seen.current = entries[entries.length - 1].intersectionRatio >= 0.55
        if (!seen.current) leaveTurn(el)
      },
      { threshold: [0, 0.55] },
    )
    watch.observe(el)
    return () => {
      watch.disconnect()
      leaveTurn(el)
    }
  }, [])
  // The stage starts a story at the first pixel in view; this one waits until
  // there is enough on screen to watch
  const whenSeen = useCallback(
    async (a: Act<S>) => {
      const el = box.current
      if (!el) return
      while (!seen.current || !takeTurn(el)) await a.wait(120)
      try {
        await script(a, (name) => {
          if (seen.current) cue(el, name)
        })
      } finally {
        leaveTurn(el)
      }
    },
    [script],
  )
  // The shape the scene will take, so its slot holds still until it is drawn
  const { width, height, compact } = stage
  const shape = {
    '--wide': `${width} / ${height}`,
    '--narrow': compact ? `${compact.width} / ${compact.height}` : undefined,
  } as CSSProperties
  return (
    <div ref={box} className="gs-box" style={shape}>
      <Stage key={run} {...stage} fill play="once" script={whenSeen} className={`gs gs-${name}`}>
        {children}
      </Stage>
    </div>
  )
}

/** A bot's coin, the site's own drawing of the app's. */
export function Coin({ face, size, state = 'ready' }: { face: FaceName; size: number; state?: CoinState }) {
  const html = useMemo(() => ({ __html: coinSvg(face, state, { size }) }), [face, size, state])
  return <span className="gs-coin" style={{ width: size, height: size }} suppressHydrationWarning dangerouslySetInnerHTML={html} />
}

export const wordsIn = (text: string) => text.split(' ').length

/** Writes a reply in word by word: `key` is the state's word count. */
export async function write<S extends object>(a: Act<S>, key: keyof S, text: string, gap = 45) {
  for (let i = 1; i <= wordsIn(text); i++) {
    a.put({ [key]: i } as unknown as Partial<S>)
    await a.wait(gap)
  }
}
