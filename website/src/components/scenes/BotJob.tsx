import { Brain, CalendarClock, Layers, Menu, Search } from 'lucide-react'
import type { ReactNode } from 'react'
import { Button, Check, Collapse, Connector, Phone, Roll, Spinner, States, Stream, type Act } from '../../stageshow/kit'
import type { FaceName } from '../../lib/coin'
import { Coin, Scene, wordsIn, write, type Play } from './shared'

// The bots' tabs: one phone, five jobs. Each opens on the ask and plays the
// bot's part, ending on what it got done. `step` is how far the story is and
// `words` how much of the bot's last line is written.

type S = { step: number; words: number }
type Job = {
  face: FaceName
  name: string
  ask: string
  /** The bot's last line, written in word by word at the end. */
  line: string
  /** Where the story opens, so a tab never starts on an empty chat. */
  first?: number
  last: number
  script: (a: Act<S>, play: Play) => Promise<void>
  body: (s: S, line: ReactNode) => ReactNode
  touch?: boolean
}

const INBOX = 'You asked about the build. It’s green, and it went to testers at 13:05.'
const ENGINEER = 'Sent. Testers have 1.9.3.'
const HOME = 'All three are in. Nordvarme is the cheapest.'
const OPS = 'Done. Tonight’s should take five minutes.'
const EXPLAINER = 'Nothing is held on a server in between.'

function Work({ busy, done, title, doneTitle, sub, doneSub }: { busy?: ReactNode; done: boolean; title: string; doneTitle: string; sub: string; doneSub: string }) {
  return (
    <div className="bj-work">
      <span className="bj-work__icon">{busy ?? (done ? <Brain size={20} /> : <Spinner size={20} />)}</span>
      <span>
        <b>
          <Roll variant="fade">{done ? doneTitle : title}</Roll>
        </b>
        <small>
          <Roll variant="fade">{done ? doneSub : sub}</Roll>
        </small>
      </span>
    </div>
  )
}

const JOBS: Record<string, Job> = {
  inbox: {
    face: 'Plum',
    name: 'Inbox',
    ask: 'Remind me to check the build after lunch.',
    line: INBOX,
    first: 1,
    last: 3,
    async script(a, play) {
      await a.wait(1300)
      a.put({ step: 2 })
      play('receive')
      await a.wait(1500)
      a.put({ step: 3 })
      play('notify')
      await a.wait(500)
      await write(a, 'words', INBOX, 70)
      await a.wait(700)
    },
    body: (s, line) => (
      <>
        <div className="bj-brief">
          <span className="bj-brief__head">
            <CalendarClock size={18} /> Morning brief <small>7:00</small>
          </span>
          <p>Three pull requests wait on your review. The night’s build went out at 6:40, and nothing failed.</p>
        </div>
        <Collapse open={s.step > 0} reveal="drop" from="below">
          <div className="gs-mine">{JOBS.inbox.ask}</div>
        </Collapse>
        <Collapse open={s.step > 1}>
          <p className="gs-reply">Okay. I’ll ping you at 13:30.</p>
        </Collapse>
        <Collapse open={s.step > 2}>
          <div className="bj-new">13:30</div>
        </Collapse>
        <Collapse open={s.step > 2}>{line}</Collapse>
      </>
    ),
  },
  engineer: {
    face: 'Cobalt',
    name: 'Engineer',
    ask: 'The app won’t build. Can you fix it?',
    line: ENGINEER,
    last: 5,
    touch: true,
    async script(a, play) {
      await a.wait(700)
      a.put({ step: 1 })
      play('warning')
      await a.wait(1500)
      await a.move('allow')
      await a.click('allow')
      a.mark('allow')
      a.put({ step: 2 })
      play('accept')
      await a.wait(1600)
      a.put({ step: 3 })
      play('success')
      await a.wait(1500)
      a.put({ step: 4 })
      play('send')
      await a.wait(900)
      a.put({ step: 5 })
      play('receive')
      await a.wait(300)
      await write(a, 'words', ENGINEER, 70)
      await a.wait(700)
    },
    body: (s, line) => (
      <>
        <div className="gs-mine">{JOBS.engineer.ask}</div>
        <div className="bj-term">
          <div className="bj-term__head">
            <span>
              <i>$</i> pnpm build
            </span>
            <span className="bj-exit" data-ok={s.step > 2 || undefined}>
              <Roll variant="fade">{s.step > 2 ? 'Passed' : 'Failed'}</Roll>
            </span>
          </div>
          <div className="bj-term__out">
            <States align="start" value={s.step > 2 ? 'ok' : 'bad'} states={{ bad: 'node_modules is damaged', ok: 'Built in 8.2s' }} />
          </div>
        </div>
        <Collapse open={s.step === 1} reveal="drop" from="below">
          <div className="gs-card bj-allow">
            <b>Engineer wants to run a command</b>
            <small>Download the app’s packages again</small>
            <code>pnpm install --force</code>
            <span className="bj-allow__row">
              <Button variant="tertiary">Don’t allow</Button>
              <Button variant="primary" data-target="allow">
                Allow once
              </Button>
            </span>
          </div>
        </Collapse>
        <Collapse open={s.step > 1}>
          <Work done={s.step > 2} title="Installing packages" doneTitle="Worked for 34s" sub="Allowed once" doneSub="3 steps" />
        </Collapse>
        <Collapse open={s.step > 2}>
          <p className="gs-reply">Fixed. One package was damaged, so I downloaded them again.</p>
        </Collapse>
        <Collapse open={s.step > 3} reveal="drop" from="below">
          <div className="gs-mine">Send it to testers</div>
        </Collapse>
        <Collapse open={s.step > 4}>{line}</Collapse>
      </>
    ),
  },
  home: {
    face: 'Marigold',
    name: 'Home',
    ask: 'Can you get three quotes for a heat pump?',
    line: HOME,
    last: 4,
    async script(a, play) {
      await a.wait(900)
      a.put({ step: 1 })
      await a.wait(1000)
      a.put({ step: 2 })
      play('check')
      await a.wait(850)
      a.put({ step: 3 })
      play('check')
      await a.wait(850)
      a.put({ step: 4 })
      play('complete')
      await a.wait(400)
      await write(a, 'words', HOME, 65)
      await a.wait(700)
    },
    body: (s, line) => (
      <>
        <div className="gs-mine">{JOBS.home.ask}</div>
        <p className="gs-reply">That’s a bigger job, so a sub-agent is on it. I’ll be back when they’re in.</p>
        <div className="bj-sub">
          <div className="bj-sub__head">
            <Layers size={20} />
            <span>
              <b>Heat pump quotes</b>
              <small>
                <Roll>{s.step > 3 ? '3 of 3 quotes in' : `${Math.max(0, s.step - 1)} of 3 quotes in`}</Roll>
              </small>
            </span>
          </div>
          {[
            ['Nordvarme', '€8,900'],
            ['Klima Haus', '€9,650'],
            ['Terra Heat', '€10,200'],
          ].map(([who, price], i) => (
            <div key={who} className="bj-quote" data-in={s.step > i + 1 || undefined}>
              <Check on={s.step > i + 1} pending={s.step <= i + 1} size={18} />
              <span>{who}</span>
              <b>{price}</b>
            </div>
          ))}
        </div>
        <Collapse open={s.step > 3}>{line}</Collapse>
      </>
    ),
  },
  ops: {
    face: 'Ember',
    name: 'Ops',
    ask: 'Why was it slow?',
    line: OPS,
    first: 1,
    last: 5,
    async script(a, play) {
      await a.wait(1100)
      a.put({ step: 2 })
      await a.wait(1500)
      a.put({ step: 3 })
      play('receive')
      await a.wait(1500)
      a.put({ step: 4 })
      play('send')
      await a.wait(900)
      a.put({ step: 5 })
      play('receive')
      await a.wait(300)
      await write(a, 'words', OPS, 60)
      await a.wait(700)
    },
    body: (s, line) => (
      <>
        <div className="bj-new">New since you last looked</div>
        <p className="gs-reply">The backup finished at 3:12, but it ran slow.</p>
        <Collapse open={s.step > 0} reveal="drop" from="below">
          <div className="gs-mine">{JOBS.ops.ask}</div>
        </Collapse>
        <Collapse open={s.step > 1}>
          <Work done={s.step > 2} title="Reading backup.sh" doneTitle="Worked for 14s" sub="Checking last night’s log" doneSub="4 steps" />
        </Collapse>
        <Collapse open={s.step > 2}>
          <p className="gs-reply">The script caps uploads at 2 MB/s. Lifting that makes it five times faster.</p>
        </Collapse>
        <Collapse open={s.step > 3} reveal="drop" from="below">
          <div className="gs-mine">Lift it</div>
        </Collapse>
        <Collapse open={s.step > 4}>{line}</Collapse>
      </>
    ),
  },
  explainer: {
    face: 'Lagoon',
    name: 'Explainer',
    ask: 'How does a message reach my host?',
    line: EXPLAINER,
    last: 3,
    async script(a, play) {
      await a.wait(900)
      a.put({ step: 1 })
      play('send')
      await a.wait(1300)
      a.put({ step: 2 })
      play('receive')
      await a.wait(1300)
      a.put({ step: 3 })
      await a.wait(400)
      await write(a, 'words', EXPLAINER, 70)
      await a.wait(700)
    },
    body: (s, line) => (
      <>
        <div className="gs-mine">{JOBS.explainer.ask}</div>
        <p className="gs-reply">Straight there, and the answer comes back the same way:</p>
        <div className="bj-dia">
          <span className="bj-node" style={{ left: 20 }}>
            Phone
          </span>
          <span className="bj-node" style={{ right: 20 }}>
            Your host
          </span>
          <i style={{ left: 74 }} />
          <i style={{ right: 74 }} />
          <Connector show={s.step > 0} from={{ x: 78, y: 112 }} to={{ x: 298, y: 112 }} route="straight" arrow />
          <span className="bj-word" data-on={s.step > 0 || undefined} style={{ top: 82 }}>
            your message
          </span>
          <Connector show={s.step > 1} from={{ x: 298, y: 164 }} to={{ x: 78, y: 164 }} route="straight" arrow dashed />
          <span className="bj-word" data-on={s.step > 1 || undefined} style={{ top: 134 }}>
            the answer, as it’s written
          </span>
        </div>
        <Collapse open={s.step > 2}>{line}</Collapse>
      </>
    ),
  },
}

export default function BotJob({ job }: { job: string }) {
  const j = JOBS[job]
  return (
    <Scene
      name="job"
      width={420}
      height={490}
      compact={{ below: 390, width: 358, height: 480 }}
      initial={{ step: j.first ?? 0, words: 0 }}
      poster={{ step: j.last, words: wordsIn(j.line) }}
      script={j.script}
      cursor={j.touch ? { at: { x: 210, y: 300 }, style: 'touch' } : undefined}
    >
      {(s, _rect, layout) => (
        <Phone width={layout === 'compact' ? 318 : 352} frame="android" wallpaper="var(--gs-surface)" className="bj-phone">
          <div className="bj">
            <div className="bj-head">
              <span className="bj-round">
                <Menu size={20} />
              </span>
              <span className="bj-who">
                <span className="bj-who__coin">
                  <Coin face={j.face} size={52} state={s.words > 0 && s.words < wordsIn(j.line) ? 'writing' : 'ready'} />
                </span>
                <b>{j.name}</b>
              </span>
              <span className="bj-round">
                <Search size={20} />
              </span>
            </div>
            <div className="bj-thread">
              {j.body(
                s,
                <p className="gs-reply">
                  <Stream text={j.line} count={s.words} />
                </p>,
              )}
            </div>
          </div>
        </Phone>
      )}
    </Scene>
  )
}
