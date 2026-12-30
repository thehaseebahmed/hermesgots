import { Check as Tick, Diamond, Flag } from 'lucide-react'
import { Bar, Check, type Act } from '../../stageshow/kit'
import { Coin, Scene, type Play } from './shared'

// The write-up of a recorded meeting: the marks on its timeline are the
// decisions and to-dos listed under it. The pointer picks a decision's mark to
// find its line, then ticks off the to-do.

type S = { marks: number; at: 'none' | 'decision' | 'todo'; done: boolean }

const initial: S = { marks: 0, at: 'none', done: false }
const poster: S = { marks: 5, at: 'todo', done: true }

const TOPICS = [
  ['Where it stands', 19],
  ['The bot switcher', 24],
  ['Threads', 19],
  ['What moves', 21],
  ['Storybook', 17],
] as const

const MARKS = [
  ['decision', 30],
  ['todo', 48],
  ['open', 61],
  ['todo', 75],
  ['decision', 90],
] as const

async function script(a: Act<S>, play: Play) {
  await a.wait(600)
  for (let i = 1; i <= MARKS.length; i++) {
    a.put({ marks: i })
    await a.wait(130)
  }
  await a.wait(700)
  a.mark('decision')
  await a.move('mark-0')
  await a.click('mark-0')
  a.put({ at: 'decision' })
  play('select')
  await a.wait(1500)
  await a.move('mark-1')
  await a.click('mark-1')
  a.put({ at: 'todo' })
  play('select')
  await a.wait(900)
  a.mark('tick')
  await a.move('tick')
  await a.click('tick')
  a.put({ done: true })
  play('check')
  await a.wait(500)
  await a.move({ at: 'todo', x: 0.8, y: 0.8 })
  await a.wait(600)
}

const icon = { decision: Diamond, todo: Tick, open: Flag }

export default function Meetings() {
  return (
    <Scene
      name="meetings"
      width={736}
      height={420}
      compact={{ below: 540, width: 358, height: 396 }}
      initial={initial}
      poster={poster}
      script={script}
      cursor={{ at: { wide: { x: 560, y: 330 }, compact: { x: 300, y: 350 } }, idle: 1600 }}
    >
      {(s, _rect, layout) => (
        <div className="gs-screen mt">
          <div className="mt-head">
            <Coin face="Pine" size={36} />
            <span>
              <span className="mt-title">Redesign review</span>
              <small>Yesterday at 16:00 · 42 min</small>
            </span>
          </div>
          <div className="mt-line">
            <div className="mt-marks">
              {MARKS.map(([kind, x], i) => {
                const Glyph = icon[kind]
                return (
                  <span
                    key={x}
                    className="mt-mark"
                    data-kind={kind}
                    data-on={s.marks > i || undefined}
                    data-picked={(s.at === 'decision' && i === 0) || (s.at === 'todo' && i === 1) || undefined}
                    data-target={`mark-${i}`}
                    data-cursor="pointer"
                    style={{ left: `${x}%` }}
                  >
                    <Glyph size={14} strokeWidth={2.25} />
                  </span>
                )
              })}
            </div>
            <div className="mt-topics">
              {TOPICS.map(([name, w], i) => (
                <span key={name} className="mt-topic" data-alt={i % 2 || undefined} style={{ flexGrow: w }}>
                  {layout === 'wide' && name}
                </span>
              ))}
            </div>
            <div className="mt-times">
              <span>00:00</span>
              <span>42:00</span>
            </div>
          </div>
          <div className="mt-cols">
            <div>
              <div className="mt-label" data-kind="decision">
                Decided
              </div>
              <div className="mt-item" data-lit={s.at === 'decision' || undefined}>
                <span>Hold the bot’s face to open the switcher.</span>
                <small>12:40</small>
              </div>
              {layout === 'wide' && (
                <>
                  <div className="mt-item">
                    <span>Projects and Code move to Workshop.</span>
                    <small>38:05</small>
                  </div>
                  <div className="mt-item mt-item--bar">
                    <Bar w={196} h={8} tone={2} />
                  </div>
                </>
              )}
            </div>
            <div>
              <div className="mt-label" data-kind="todo">
                Yours to do
              </div>
              <div className="mt-item mt-item--todo" data-target="todo" data-lit={s.at === 'todo' || undefined} data-done={s.done || undefined}>
                <span className="mt-tick" data-target="tick" data-cursor="pointer">
                  <Check on={s.done} size={20} />
                </span>
                <span>
                  <span className="mt-todo">Test it with twenty bots</span>
                  <small>20:10</small>
                </span>
              </div>
              {layout === 'wide' && (
                <>
                  <div className="mt-item mt-item--todo">
                    <span className="mt-tick">
                      <Check on={false} size={20} />
                    </span>
                    <span>
                      <span className="mt-todo">Share the new drawer</span>
                      <small>31:20</small>
                    </span>
                  </div>
                  <div className="mt-item mt-item--bar">
                    <Bar w={20} h={20} r={10} tone={2} />
                    <Bar w={142} h={8} tone={2} />
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </Scene>
  )
}
