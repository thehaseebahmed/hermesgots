import { Flag } from 'lucide-react'
import { Check, Collapse, Count, type Act } from '../../stageshow/kit'
import { Coin, Scene, type Play } from './shared'

// A mission reading: each claim arrives, is checked on its page and keeps its
// source. The last has none, so it is flagged instead of ticked.

type Verdict = 'checking' | 'ok' | 'flag'
type S = { shown: number; verdicts: Verdict[]; claims: number }

const CLAIMS = [
  ['Ollama starts with one command.', 'ollama.com'],
  ['A 70B model needs about 40 GB.', 'r/LocalLLaMA'],
  ['A home server pays off in a year.', 'No source found'],
] as const

const initial: S = { shown: 2, verdicts: ['ok', 'checking', 'checking'], claims: 22 }
const poster: S = { shown: 3, verdicts: ['ok', 'ok', 'flag'], claims: 23 }

async function script(a: Act<S>, play: Play) {
  await a.wait(1500)
  a.mark('claim')
  a.put({ verdicts: ['ok', 'ok', 'checking'] })
  await a.wait(700)
  a.put({ shown: 3, claims: 23 })
  play('add')
  await a.wait(1700)
  a.mark('flag')
  a.put({ verdicts: ['ok', 'ok', 'flag'] })
  play('warning')
  await a.wait(900)
}

export default function Research() {
  return (
    <Scene name="research" width={562} height={310} compact={{ below: 470, width: 358, height: 310 }} initial={initial} poster={poster} script={script}>
      {(s) => (
        <div className="gs-screen rs">
          <div className="rs-head">
            <Coin face="Pine" size={44} state="working" />
            <span>
              <span className="rs-title">Reading</span>
              <small>
                9 sources · <Count value={s.claims} /> claims
              </small>
            </span>
          </div>
          <div className="rs-list">
            {/* Newest first, as the mission lists them */}
            {CLAIMS.map(([claim, source], i) => {
              const v = s.verdicts[i]
              return (
                <Collapse key={claim} open={s.shown > i} reveal="drop">
                  <div className="rs-claim" data-flag={v === 'flag' || undefined}>
                    <span className="rs-mark">
                      <span className="rs-mark__check" data-off={v === 'flag' || undefined}>
                        <Check on={v === 'ok'} pending={v === 'checking'} size={18} />
                      </span>
                      <span className="rs-mark__flag" data-on={v === 'flag' || undefined}>
                        <Flag size={18} />
                      </span>
                    </span>
                    <span className="rs-claim__text">
                      <span>{claim}</span>
                      <small data-off={(v === 'checking') || undefined}>{source}</small>
                    </span>
                  </div>
                </Collapse>
              )
            }).reverse()}
          </div>
        </div>
      )}
    </Scene>
  )
}
