import { Check as Tick, X } from 'lucide-react'
import { Collapse, Spinner, Stream, type Act } from '../../stageshow/kit'
import { Scene, wordsIn, write, type Play } from './shared'

// A take, as it was said and as the bot wrote it down. The Bubble records, the
// words are heard, and what lands is the sentence that was meant.

type S = { face: 'rec' | 'wait' | 'idle'; heard: number; tidy: boolean; words: number }

const HEARD = 'um remind me to call the dentist tomorrow, no wait, Thursday morning'
const TIDY = 'Remind me to call the dentist on Thursday morning.'

const initial: S = { face: 'rec', heard: 5, tidy: false, words: 0 }
const poster: S = { face: 'idle', heard: wordsIn(HEARD), tidy: true, words: wordsIn(TIDY) }

async function script(a: Act<S>, play: Play) {
  await a.wait(500)
  for (let i = initial.heard + 1; i <= wordsIn(HEARD); i++) {
    a.put({ heard: i })
    await a.wait(190)
  }
  await a.wait(500)
  a.mark('done')
  a.put({ face: 'wait' })
  play('stop')
  await a.wait(1000)
  a.put({ face: 'idle', tidy: true })
  play('complete')
  await a.wait(250)
  await write(a, 'words', TIDY, 55)
  await a.wait(800)
}

export default function Dictation() {
  return (
    <Scene name="dictation" width={562} height={310} compact={{ below: 470, width: 358, height: 310 }} initial={initial} poster={poster} script={script}>
      {(s) => (
        <div className="gs-screen dc">
          <div className="dc-take">
            <div className="dc-pill" data-face={s.face}>
              <span className="dc-face" data-on={s.face === 'rec' || undefined}>
                <X size={18} strokeWidth={2.25} />
                <span className="dc-level">
                  {Array.from({ length: 18 }, (_, i) => (
                    <i key={i} style={{ animationDelay: `${-((i * 137) % 900)}ms` }} />
                  ))}
                </span>
                <Tick size={18} strokeWidth={2.5} />
              </span>
              <span className="dc-face" data-on={s.face === 'wait' || undefined}>
                <Spinner size={20} />
              </span>
              <span className="dc-face" data-on={s.face === 'idle' || undefined}>
                <span className="dc-bars">
                  {[8, 14, 20, 14, 8].map((h, i) => (
                    <i key={i} style={{ height: h }} />
                  ))}
                </span>
              </span>
            </div>
          </div>
          <div className="dc-said" data-quiet={s.tidy || undefined}>
            <small>You said</small>
            <Stream text={HEARD} count={s.heard} />
          </div>
          <Collapse open={s.tidy} reveal="drop">
            <div className="dc-got">
              <Stream text={TIDY} count={s.words} />
              <small>Pine · 9 words</small>
            </div>
          </Collapse>
        </div>
      )}
    </Scene>
  )
}
