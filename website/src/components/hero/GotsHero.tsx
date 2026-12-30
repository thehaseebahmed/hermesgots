import { useEffect, useId, useRef, type CSSProperties } from 'react'
import {
  ArrowLeft,
  ArrowUp,
  AudioLines,
  Check as Tick,
  ChevronsUpDown,
  Ellipsis,
  Frame,
  Layers,
  MessageCircle,
  Mic,
  Plus,
  Telescope,
  X,
} from 'lucide-react'
import { Bar, Collapse, Count, Keyboard, Phone, Spinner, Stage, States, Stream, Window, type Act } from '../../stageshow/kit'
import { heroCue } from '../../lib/sound'
import { Coin, write, type Play } from '../scenes/shared'
import './hero.css'

// Gots's hero: ask on the phone, find it done on the laptop. The Bubble hears
// the ask, Pine starts on the page and the phone is locked. Its one question
// comes to the lock screen and is answered there. At home the page is in Canvas,
// and it opens full size.
//
// The look is the scenes' (scenes.css), so the hero follows the page into dark
// mode without a script.

const ASK = 'Make a page for our long weekend in Lisbon.'
const TITLE = 'Lisbon long weekend'
const QUESTION = 'When would you like to go?'
const DATES = 'Apr 15–19'

type Phase = 'none' | 'building' | 'asking' | 'ready'

type S = {
  bubble: 'idle' | 'rec' | 'wait'
  words: number
  sent: boolean
  locked: boolean
  time: string
  note: 'none' | 'shown' | 'answered'
  phase: Phase
  home: boolean
  open: boolean
  stops: number
  away: boolean
  tap: { x: number; y: number; n: number }
}

const initial: S = {
  bubble: 'idle',
  words: 0,
  sent: false,
  locked: false,
  time: '6:24',
  note: 'none',
  phase: 'none',
  home: false,
  open: false,
  stops: 0,
  away: false,
  tap: { x: -99, y: -99, n: 0 },
}

const poster: S = { ...initial, sent: true, locked: true, time: '7:10', phase: 'ready', home: true, open: true, stops: 4 }

const REST = { wide: { x: 470, y: 505 }, compact: { x: 334, y: 336 } }

// The stage's cursor is the laptop's, so a finger on the phone is drawn on its own
async function tap(a: Act<S>, name: string) {
  const r = a.rect(name)
  a.put((s) => ({ tap: { x: r.x + r.width / 2, y: r.y + r.height / 2, n: s.tap.n + 1 } }))
  await a.wait(240)
}

async function story(a: Act<S>, play: Play) {
  await a.wait(900)
  a.mark('talk')
  await tap(a, 'bubble')
  a.put({ bubble: 'rec' })
  play('record')
  await a.wait(1700)
  await tap(a, 'bubble-done')
  a.put({ bubble: 'wait' })
  play('stop')
  await a.wait(600)
  a.put({ bubble: 'idle' })
  await write(a, 'words', ASK, 40)
  await a.wait(600)
  await tap(a, 'send')
  a.mark('sent')
  a.put({ sent: true, words: 0, phase: 'building' })
  play('send')
  await a.wait(1500)
  // Pocketed: the work is the host's, so locking the phone stops nothing
  a.mark('lock')
  a.put({ locked: true })
  await a.wait(900)
  a.put({ phase: 'asking', note: 'shown' })
  play('notify')
  await a.wait(1900)
  await tap(a, 'pick')
  a.mark('answer')
  a.put({ note: 'answered', phase: 'building' })
  play('select')
  await a.wait(1100)
  a.mark('home')
  a.put({ home: true, note: 'none', time: '7:10' })
  await a.wait(1100)
  a.put({ phase: 'ready' })
  play('complete')
  await a.wait(700)
  await a.move('tile')
  await a.click('tile')
  a.mark('open')
  a.put({ open: true })
  play('open')
  void a.move(a.layout === 'compact' ? REST.compact : REST.wide, { duration: 900 })
  await a.wait(500)
  for (let i = 1; i <= 4; i++) {
    a.put({ stops: i })
    await a.wait(330)
  }
  await a.wait(3400)
  // The next evening: the laptop is put away and the phone picked up, and what
  // the loop added is cleared while neither shows it
  a.mark('reset')
  a.put({ home: false, away: true })
  await a.wait(800)
  await a.snap({ ...initial, locked: true, away: true, time: '6:24' })
  a.put({ away: false, locked: false })
  await a.wait(900)
}

// ---------- The phone ----------

// The Bubble as Android draws it: a mark at rest, a pill of cancel, level and
// done while it records, a spinner while the host hears the take
function Bubble({ face }: { face: S['bubble'] }) {
  return (
    <div className="gh-bubble" data-face={face} data-target="bubble">
      <span className="gh-bubble__face" data-on={face === 'idle' || undefined}>
        {[8, 14, 20, 14, 8].map((h, i) => (
          <i key={i} style={{ height: h }} />
        ))}
      </span>
      <span className="gh-bubble__face gh-bubble__pill" data-on={face === 'rec' || undefined}>
        <X size={20} strokeWidth={2.25} />
        <span className="gh-bubble__level">
          {Array.from({ length: 16 }, (_, i) => (
            <i key={i} style={{ animationDelay: `${-((i * 137) % 900)}ms` }} />
          ))}
        </span>
        <span data-target="bubble-done">
          <Tick size={20} strokeWidth={2.5} />
        </span>
      </span>
      <span className="gh-bubble__face" data-on={face === 'wait' || undefined}>
        <Spinner size={22} />
      </span>
    </div>
  )
}

function Gots({ s }: { s: S }) {
  const typed = s.words > 0
  return (
    <div className="gh-app" data-keys={!s.sent || undefined}>
      <div className="gh-bar">
        <span className="bj-round">
          <ArrowLeft size={20} />
        </span>
        <b>
          <States align="start" value={s.sent ? 'sent' : 'new'} states={{ new: 'New canvas', sent: TITLE }} />
        </b>
      </div>
      <div className="gh-start" data-on={!s.sent || undefined}>
        <Coin face="Pine" size={104} state={s.bubble === 'rec' ? 'listening' : 'ready'} />
      </div>
      <div className="gh-thread">
        <Collapse open={s.sent} reveal="drop" from="below">
          <div className="gs-mine">{ASK}</div>
        </Collapse>
        <Collapse open={s.sent}>
          <div className="gh-work">
            <Coin face="Pine" size={44} state={s.sent ? 'working' : 'ready'} />
            <span>
              <b>Building the page</b>
              <small>You can close Gots</small>
            </span>
          </div>
        </Collapse>
      </div>
      <div className="gh-foot">
        <Bubble face={s.bubble} />
        <div className="gs-composer">
          <span className="gh-words">
            <span className="gh-hint" data-on={!typed || undefined}>
              {s.sent ? 'Message Pine' : 'Make something…'}
            </span>
            <Stream text={ASK} count={s.words} />
          </span>
          <span className="gs-composer__row">
            <Plus size={20} />
            <span className="gs-composer__end">
              <Mic size={19} />
              <span className="gs-composer__send" data-target="send" data-ready={typed || undefined}>
                <ArrowUp size={19} strokeWidth={2.4} />
              </span>
            </span>
          </span>
        </div>
      </div>
      <div className="gh-keys">
        <Keyboard typed="" suggestions={['the', 'I', 'and']} />
      </div>
    </div>
  )
}

// Gots's mark, the Face (public/favicon.svg)
function Mark() {
  return <img src="/favicon.svg" alt="" width={24} height={24} />
}

// A question's notification: the canvas's title, what is asked, a button for
// each choice
function Lock({ s }: { s: S }) {
  return (
    <div className="gh-lock">
      <div className="gh-clock">{s.time}</div>
      <div className="gh-date">Fri, Mar 5</div>
      <div className="gh-note" data-on={s.note !== 'none' || undefined} data-answered={s.note === 'answered' || undefined}>
        <div className="gh-note__head">
          <Mark /> Gots <small>now</small>
        </div>
        <b>{TITLE}</b>
        <span>{QUESTION}</span>
        <div className="gh-note__foot">
          <span className="gh-note__picks">
            <span data-target="pick">{DATES}</span>
            <span>Apr 22–26</span>
          </span>
          <span className="gh-note__sent">
            <Tick size={18} strokeWidth={2.5} /> {DATES}
          </span>
        </div>
      </div>
    </div>
  )
}

// ---------- The laptop ----------

const LINES: Record<Phase, string> = { none: '', building: '1 building', asking: '1 needs you', ready: '1 new' }

function Sidebar({ s }: { s: S }) {
  const phase = s.open ? 'none' : s.phase
  return (
    <div className="gh-side">
      <div className="gh-card">
        <Coin face="Pine" size={44} state={s.phase === 'building' ? 'working' : 'ready'} />
        <span>
          <b>Pine</b>
          <small>Home server · online</small>
        </span>
        <ChevronsUpDown size={16} />
      </div>
      <div className="gh-places">
        {(
          [
            ['Chat', MessageCircle],
            ['Canvas', Frame],
            ['Research', Telescope],
            ['Meetings', AudioLines],
            ['More', Ellipsis],
          ] as const
        ).map(([name, Icon]) => (
          <span key={name} data-on={name === 'Canvas' || undefined}>
            <Icon size={18} />
            {name}
            {name === 'Canvas' && (
              <small data-asks={phase === 'asking' || undefined}>
                <States align="end" value={phase} states={LINES} />
              </small>
            )}
          </span>
        ))}
      </div>
      <div className="gh-today">Today</div>
      {[118, 92, 134].map((w) => (
        <div key={w} className="gh-row">
          <span>
            <Layers size={15} />
          </span>
          <span>
            <Bar w={w} h={8} tone={3} />
            <Bar w={w - 34} h={7} tone={1} />
          </span>
        </div>
      ))}
    </div>
  )
}

const STOPS = [
  { x: 338, y: 84, day: 'Thu 15', name: 'Alfama', lines: ['Land at 14:20', 'Fado at nine'] },
  { x: 92, y: 122, day: 'Fri 16', name: 'Belém', lines: ['Jerónimos early', 'Tarts after'] },
  { x: 48, y: 36, day: 'Sat 17', name: 'Sintra', lines: ['Train at 9:10', 'Pena Palace'] },
  { x: 246, y: 92, day: 'Sun 18', name: 'Chiado', lines: ['Tram 28', 'Sunset in Graça'] },
]
const LEGS = ['M338 84 C270 128 170 134 92 122', 'M92 122 C54 104 38 72 48 36', 'M48 36 C110 30 196 52 246 92']

// Lisbon as a page would draw it: the river, the streets, four stops and the
// way between them. Ours, drawn from no one's map. `view` is the part a slot
// shows, so every stop is in it whatever its shape.
function CityMap({ stops, view = '0 0 564 184' }: { stops: number; view?: string }) {
  const id = `gh-leg${useId().replace(/\W/g, '')}`
  return (
    <svg className="gh-map" viewBox={view} preserveAspectRatio="xMidYMid slice" aria-hidden>
      <rect width="564" height="220" className="gh-map__land" />
      <path className="gh-map__park" d="M126 18 q44 -14 74 10 q18 26 -14 40 q-46 14 -66 -10 z M414 22 q30 -10 46 8 q8 20 -16 26 q-36 2 -30 -34 z" />
      <path
        className="gh-map__road"
        d="M0 66 C90 58 150 84 232 70 S400 30 564 40 M196 0 C204 40 226 66 246 92 S262 122 268 138 M300 0 C304 34 324 54 338 84 S350 104 356 118 M0 104 C80 96 170 110 262 104 S380 78 440 0 M92 122 C96 80 108 40 112 0 M386 0 C380 40 390 60 400 92 M232 70 L300 62 M262 104 L338 84"
      />
      <path className="gh-map__water" d="M0 146 C70 134 150 148 226 142 S330 134 372 112 S452 84 564 76 V220 H0 Z" />
      <path className="gh-map__bridge" d="M170 140 L206 220" />
      {LEGS.map((d, i) => (
        <g key={d}>
          <mask id={`${id}-${i}`} maskUnits="userSpaceOnUse">
            <path d={d} pathLength="1" className="gh-map__draw" data-on={stops > i + 1 || undefined} />
          </mask>
          <path d={d} className="gh-map__leg" mask={`url(#${id}-${i})`} />
        </g>
      ))}
      {STOPS.map((p, i) => (
        <g key={p.name} transform={`translate(${p.x} ${p.y})`}>
          <g className="gh-map__pin" data-on={stops > i || undefined}>
            <circle r="13" />
            <text y="4.6">{i + 1}</text>
          </g>
        </g>
      ))}
    </svg>
  )
}

const BARS = [34, 48, 28, 58, 40, 24, 36]

// Canvas: every page Pine keeps. The new one takes the first place and its row
// moves along, the last of it past the window's edge.
function Canvases({ s }: { s: S }) {
  const made = s.phase !== 'none'
  const at = (col: number, row = 0) => ({ '--col': col, '--row': row }) as CSSProperties
  return (
    <div className="gh-grid">
      <b className="gh-title">Canvas</b>
      <div className="gh-tile" style={at(0)} data-new data-on={made || undefined} data-target="tile" data-cursor="pointer">
        <span className="gh-cover" data-wait={s.phase !== 'ready' || undefined}>
          <CityMap stops={s.phase === 'ready' ? 4 : 0} view="28 0 330 214" />
          <span className="gh-cover__spin">
            <Spinner size={22} />
          </span>
        </span>
        <span className="gh-name">{TITLE}</span>
        <small data-asks={s.phase === 'asking' || undefined}>
          <States
            align="start"
            value={s.phase === 'none' ? 'building' : s.phase}
            states={{ building: 'Building', asking: '1 question to answer', ready: <span className="gh-fresh">Ready</span> }}
          />
        </small>
      </div>
      {[0, 1, 2, 3, 4, 5].map((i) => (
        <div key={i} className="gh-tile" style={i < 3 ? at(made ? i + 1 : i) : at(i - 3, 1)}>
          <span className="gh-cover" data-kind={i}>
            {i === 0 && BARS.map((h, n) => <i key={n} style={{ height: h }} />)}
            {i === 1 && [74, 96, 58].map((w) => <Bar key={w} w={w} h={8} tone={3} />)}
            {i > 1 && [88, 66].map((w) => <Bar key={w} w={w} h={8} tone={2} />)}
          </span>
          {i === 0 ? <span className="gh-name">Energy use</span> : <Bar w={i === 1 ? 88 : 104} h={9} tone={3} />}
          {i === 0 ? <small>Updated 10 min ago</small> : <Bar w={62} h={7} tone={1} />}
        </div>
      ))}
    </div>
  )
}

function Page({ s, narrow }: { s: S; narrow: boolean }) {
  return (
    <div className="gh-page">
      <div className="gh-page__head">
        <span className="bj-round">
          <ArrowLeft size={17} />
        </span>
        <span>
          <b>{TITLE}</b>
          <small>{DATES} · for two</small>
        </span>
      </div>
      <CityMap stops={s.stops} view={narrow ? '22 14 340 140' : undefined} />
      <div className="gh-days">
        {STOPS.map((p, i) => (
          <div key={p.name} data-on={s.stops > i || undefined}>
            <small>{p.day}</small>
            <b>{p.name}</b>
            {p.lines.map((line) => (
              <span key={line}>{line}</span>
            ))}
          </div>
        ))}
      </div>
      <div className="gh-cost" data-on={s.stops > 3 || undefined}>
        <span>Flights and hotel</span>
        <b>
          €<Count value={s.stops > 3 ? 668 : 0} />
        </b>
      </div>
    </div>
  )
}

export default function GotsHero() {
  const box = useRef<HTMLDivElement>(null)
  const seen = useRef(false)
  const script = useRef((a: Act<S>) => story(a, (name) => seen.current && heroCue(name))).current
  useEffect(() => {
    if (!box.current) return
    // A laptop's first screen holds well under half of it, and that is where sound is turned on
    const watch = new IntersectionObserver((entries) => (seen.current = entries[entries.length - 1].intersectionRatio >= 0.2), {
      threshold: [0, 0.2],
    })
    watch.observe(box.current)
    return () => watch.disconnect()
  }, [])
  return (
    <div ref={box}>
      <Stage
        width={1040}
        height={560}
        compact={{ below: 640, width: 358, height: 640 }}
        initial={initial}
        poster={poster}
        script={script}
        play="loop"
        cursor={{ at: REST, idle: 1500 }}
        className="gs gh"
      >
        {(s, _rect, layout) => {
          const narrow = layout === 'compact'
          return (
            <div className="gh-scene" data-home={s.home || undefined} data-open={s.open || undefined} data-away={s.away || undefined}>
              <Window className="gh-win" sidebarWidth={256} sidebar={narrow ? undefined : <Sidebar s={s} />}>
                <div className="gh-main">
                  <Canvases s={s} />
                  <Page s={s} narrow={narrow} />
                </div>
              </Window>
              <div className="gh-hand" data-locked={s.locked || undefined}>
                <Phone width={narrow ? 310 : 350} frame="android" time={s.time} wallpaper="var(--gs-surface)">
                  <div className="gh-screen">
                    <Gots s={s} />
                    <Lock s={s} />
                  </div>
                </Phone>
              </div>
              <span key={s.tap.n} className="gh-tap" style={{ left: s.tap.x, top: s.tap.y }} data-go={s.tap.n > 0 || undefined} />
            </div>
          )
        }}
      </Stage>
    </div>
  )
}
