import { Check as Tick, CodeXml, MessageCircle, Minimize2, Search } from 'lucide-react'
import { Bar, Collapse, States, Stream, type Act } from '../../stageshow/kit'
import { Coin, Scene, wordsIn, write, type Play } from './shared'

// A call over the bot's threads. Two jobs are asked for in one breath, each
// becomes a thread behind the call, and one is finished while the talk has
// already moved on.

type Signal = 'listening' | 'thinking' | 'speaking'
type S = { signal: Signal; line: number; w0: number; w1: number; w2: number; w3: number; jobs: number; fixed: boolean; secs: number; held: boolean }

const LINES = [
  { who: 'you', text: 'Fix the sync test, and find me a quieter dishwasher.' },
  { who: 'bot', text: 'On it. Both are running.' },
  { who: 'you', text: 'Thanks. When am I free today?' },
  { who: 'bot', text: 'After three. And the sync test is fixed.' },
] as const

const FACE = { listening: 'listening', thinking: 'thinking', speaking: 'writing' } as const
const WAVE = [22, 38, 30, 56, 44, 78, 60, 40, 88, 66, 100, 72, 48, 84, 58, 36, 62, 42, 28, 20]

const initial: S = { signal: 'listening', line: 0, w0: 2, w1: 0, w2: 0, w3: 0, jobs: 0, fixed: false, secs: 41, held: false }
const poster: S = {
  signal: 'speaking',
  line: 3,
  w0: wordsIn(LINES[0].text),
  w1: wordsIn(LINES[1].text),
  w2: wordsIn(LINES[2].text),
  w3: wordsIn(LINES[3].text),
  jobs: 2,
  fixed: true,
  secs: 52,
  held: true,
}

async function say(a: Act<S>, line: number, gap: number) {
  a.put({ line, signal: LINES[line].who === 'you' ? 'listening' : 'speaking' })
  await a.wait(260)
  await write(a, `w${line}` as 'w0', LINES[line].text, gap)
}

async function script(a: Act<S>, play: Play) {
  let live = true
  const clock = async () => {
    while (live) {
      await a.wait(1000)
      if (live) a.put((s) => ({ secs: s.secs + 1 }))
    }
  }
  void clock().catch(() => {})

  await a.wait(500)
  for (let i = initial.w0 + 1; i <= wordsIn(LINES[0].text); i++) {
    a.put({ w0: i })
    await a.wait(190)
  }
  await a.wait(500)
  a.put({ signal: 'thinking' })
  await a.wait(900)
  a.mark('jobs')
  a.put({ jobs: 1 })
  play('add')
  await a.wait(420)
  a.put({ jobs: 2 })
  play('add')
  await a.wait(350)
  await say(a, 1, 120)
  await a.wait(1000)
  await say(a, 2, 170)
  await a.wait(400)
  a.put({ signal: 'thinking' })
  await a.wait(500)
  a.mark('fixed')
  a.put({ fixed: true })
  play('success')
  await a.wait(500)
  await say(a, 3, 140)
  await a.wait(900)
  // The picture it keeps: the clock, the wave and the coin's ring stop together
  live = false
  a.put({ held: true })
}

export default function Calls() {
  return (
    <Scene name="calls" width={562} height={310} compact={{ below: 470, width: 358, height: 356 }} initial={initial} poster={poster} script={script}>
      {(s, _rect, layout) => (
        <div className="gs-screen cl">
          <div className="cl-call">
            <div className="cl-head">
              <span>
                <b>Marigold</b>
                <span className="cl-time">00:{s.secs}</span>
              </span>
              <Minimize2 size={16} />
            </div>
            <Coin face="Marigold" size={layout === 'compact' ? 72 : 84} state={s.held ? 'ready' : FACE[s.signal]} />
            <div className="cl-wave" data-signal={s.signal} data-held={s.held || undefined}>
              {WAVE.map((h, i) => (
                <i key={i} style={{ height: `${h}%`, animationDelay: `${-((i * 137) % 900)}ms` }} />
              ))}
            </div>
            <States className="cl-status" value={s.signal} states={{ listening: 'Listening', thinking: 'Thinking', speaking: 'Speaking' }} />
            <div className="cl-lines">
              {LINES.map((l, i) => (
                <p key={i} data-who={l.who} data-on={s.line === i || undefined}>
                  <Stream text={l.text} count={s[`w${i}` as 'w0']} />
                </p>
              ))}
            </div>
          </div>
          <div className="cl-page">
            <div className="cl-title">Threads</div>
            <Collapse open={s.jobs > 1} reveal="drop">
              <div className="cl-row">
                <span className="cl-icon">
                  <Search size={18} />
                </span>
                <span>
                  <b>Quieter dishwasher</b>
                  <small>Reading reviews</small>
                </span>
              </div>
            </Collapse>
            <Collapse open={s.jobs > 0} reveal="drop">
              <div className="cl-row">
                <span className="cl-icon">
                  <CodeXml size={18} />
                </span>
                <span>
                  <b>Fix the sync test</b>
                  <States
                    align="start"
                    value={s.fixed ? 'done' : 'run'}
                    states={{
                      run: <small>Running the tests</small>,
                      done: (
                        <small className="cl-done">
                          <Tick size={14} strokeWidth={2.5} /> Draft pull request
                        </small>
                      ),
                    }}
                  />
                </span>
              </div>
            </Collapse>
            <div className="cl-old">
              <div className="cl-row">
                <span className="cl-icon">
                  <MessageCircle size={18} />
                </span>
                <span>
                  <b>Heat pump quotes</b>
                  <small>Two of three are in</small>
                </span>
              </div>
              {[104, 82].map((w) => (
                <div className="cl-row" key={w}>
                  <span className="cl-icon" />
                  <span className="cl-bars">
                    <Bar w={w} />
                    <Bar w={w + 34} />
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </Scene>
  )
}
