import { Collapse, Spinner, States, Stream, type Act } from '../../stageshow/kit'
import { Scene, wordsIn, write, type Play } from './shared'

// The next routine comes due, runs on its own and says what it found, and the
// run joins the ones before it.

type S = { state: 'next' | 'running' | 'done'; words: number }

const SAID = 'Cheapest direct flight is €128 on March 3, down €14 since last night.'

const initial: S = { state: 'next', words: 0 }
const poster: S = { state: 'done', words: wordsIn(SAID) }

async function script(a: Act<S>, play: Play) {
  await a.wait(1100)
  a.mark('run')
  a.put({ state: 'running' })
  await a.wait(2200)
  a.mark('said')
  a.put({ state: 'done' })
  play('notify')
  await a.wait(300)
  await write(a, 'words', SAID, 55)
  await a.wait(800)
}

function Runs({ failed = [], add }: { failed?: number[]; add?: boolean }) {
  return (
    <span className="rt-runs">
      {Array.from({ length: 7 }, (_, i) => (
        <i key={i} data-bad={failed.includes(i) || undefined} />
      ))}
      <i className="rt-runs__new" data-on={add || undefined} />
    </span>
  )
}

export default function Routines() {
  return (
    <Scene name="routines" width={562} height={310} compact={{ below: 470, width: 358, height: 310 }} initial={initial} poster={poster} script={script}>
      {(s) => (
        <div className="rt">
          <div className="gs-card rt-next">
            <div className="rt-state">
              <States
                align="start"
                value={s.state}
                states={{
                  next: 'Next up',
                  running: (
                    <span className="rt-running">
                      <Spinner size={14} /> Running now
                    </span>
                  ),
                  done: 'Done just now',
                }}
              />
              <Runs add={s.state === 'done'} />
            </div>
            <div className="rt-top">
              <span className="rt-time">09:00</span>
              <span className="rt-name">Watch Lisbon fares</span>
            </div>
            <Collapse open={s.state === 'done'} reveal="drop">
              <div className="rt-said">
                <Stream text={SAID} count={s.words} />
              </div>
            </Collapse>
          </div>
          <div className="gs-card rt-list">
            {(
              [
                ['13:00', 'Sort the inbox', []],
                ['18:30', 'Water the plants', [3]],
                ['21:00', 'Read the meter', []],
                ['03:00', 'Back up the router', []],
              ] as [string, string, number[]][]
            ).map(([time, name, failed]) => (
              <div key={name} className="rt-row">
                <span>{time}</span>
                <b>{name}</b>
                <Runs failed={failed} add />
              </div>
            ))}
          </div>
        </div>
      )}
    </Scene>
  )
}
