import { Collapse, Stream, type Act } from '../../stageshow/kit'
import type { FaceName } from '../../lib/coin'
import { Coin, Scene, wordsIn, write, type Play } from './shared'

// One message, three bots, each answering as itself: its face, its colour, its
// own part of the job.

const BOTS: { name: string; face: FaceName; line: string }[] = [
  { name: 'Scout', face: 'Plum', line: 'I’ll run the smoke tests tonight.' },
  { name: 'Hermes', face: 'Pine', line: 'Release notes are mine.' },
  { name: 'Courier', face: 'Ember', line: 'I’ll take the hero line from those.' },
]

type S = { shown: number; w0: number; w1: number; w2: number }
const initial: S = { shown: 1, w0: wordsIn(BOTS[0].line), w1: 0, w2: 0 }
const poster: S = { shown: 3, w0: wordsIn(BOTS[0].line), w1: wordsIn(BOTS[1].line), w2: wordsIn(BOTS[2].line) }

async function script(a: Act<S>, play: Play) {
  await a.wait(900)
  for (const [i, bot] of BOTS.entries()) {
    if (!i) continue
    a.put({ shown: i + 1 })
    await a.wait(800)
    play('receive')
    await write(a, `w${i}` as 'w0', bot.line, 65)
    await a.wait(350)
  }
  await a.wait(600)
}

export default function Rooms() {
  return (
    <Scene name="rooms" width={562} height={310} compact={{ below: 470, width: 358, height: 310 }} initial={initial} poster={poster} script={script}>
      {(s) => (
        <div className="gs-screen rm">
          <div className="rm-head">
            <span className="rm-faces">
              {BOTS.map((b) => (
                <Coin key={b.name} face={b.face} size={28} />
              ))}
            </span>
            <span>Launch checklist</span>
          </div>
          <div className="gs-mine">Can you three split the launch?</div>
          {BOTS.map((b, i) => {
            const words = s[`w${i}` as 'w0']
            const busy = s.shown === i + 1 && words < wordsIn(b.line)
            return (
              <Collapse key={b.name} open={s.shown > i} reveal="drop" from="below">
                <div className="rm-msg" data-bot={b.name}>
                  <Coin face={b.face} size={30} state={busy ? 'writing' : 'ready'} />
                  <span>
                    <b>{b.name}</b>
                    <Stream text={b.line} count={words} />
                  </span>
                </div>
              </Collapse>
            )
          })}
        </div>
      )}
    </Scene>
  )
}
