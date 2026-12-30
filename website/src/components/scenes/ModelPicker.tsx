import { ArrowUp, Check as Tick, ChevronDown, Mic, Plus, Search } from 'lucide-react'
import { Bar, Popover, Roll, Stream, type Act } from '../../stageshow/kit'
import { PROVIDERS } from '../../lib/providers'
import { Coin, Scene, wordsIn, type Play } from './shared'

// Switching one chat to another model from the composer: the pill opens the
// picker, a model is picked, and the pill says so. It ends with the picker still
// open, on the choice.

type S = { open: boolean; pick: number }

const initial: S = { open: false, pick: 0 }
const poster: S = { open: true, pick: 2 }

const mark = (name: string) => PROVIDERS.find((p) => p.name === name)!.path
const MODELS = [
  ['claude-opus-5-6', 'Anthropic', 'Pine’s own'],
  ['claude-sonnet-5-6', 'Anthropic', 'Your key'],
  ['qwen3:8b', 'Ollama', 'On your machine'],
  ['deepseek-chat', 'DeepSeek', 'Your key'],
] as const

const REPLY = 'The cheapest direct flight is on March 3. Shall I keep watching it?'

async function script(a: Act<S>, play: Play) {
  await a.wait(900)
  await a.move({ at: 'pill', x: 0.9, y: 0.65 })
  await a.click({ at: 'pill', x: 0.9, y: 0.65 })
  a.mark('open')
  a.put({ open: true })
  play('open')
  await a.wait(900)
  await a.move({ at: 'model-2', x: 0.72, y: 0.6 })
  await a.wait(200)
  await a.click({ at: 'model-2', x: 0.72, y: 0.6 })
  a.mark('pick')
  a.put({ pick: 2 })
  play('select')
  await a.wait(1200)
}

export default function ModelPicker() {
  return (
    <Scene
      name="picker"
      width={544}
      height={540}
      compact={{ below: 470, width: 358, height: 500 }}
      initial={initial}
      poster={poster}
      script={script}
      cursor={{ at: { wide: { x: 420, y: 330 }, compact: { x: 290, y: 330 } }, idle: 1500 }}
    >
      {(s) => (
        <div className="gs-screen pk">
          <div className="pk-thread">
            <div className="gs-mine pk-older">
              <Bar w={148} h={8} tone={3} />
            </div>
            <div className="pk-reply">
              <Coin face="Pine" size={30} />
              <span className="pk-lines">
                <Bar w={232} h={8} tone={2} />
                <Bar w={196} h={8} tone={2} />
                <Bar w={120} h={8} tone={2} />
              </span>
            </div>
            <div className="gs-mine">Any good fares to Lisbon in March?</div>
            <div className="pk-reply">
              <Coin face="Pine" size={30} />
              <Stream text={REPLY} count={wordsIn(REPLY)} />
            </div>
            <div className="gs-mine">Yes, and compare it with Porto.</div>
          </div>
          <div className="pk-foot">
            <Popover show={s.open} origin="bottom left" className="pk-pop">
              <div className="pk-title">Model</div>
              <div className="pk-search">
                <Search size={16} /> Search models
              </div>
              {MODELS.map(([name, provider, where], i) => (
                <div key={name} className="pk-row" data-target={`model-${i}`} data-cursor="pointer" data-on={s.pick === i || undefined}>
                  <span className="pk-mark">
                    <svg viewBox="0 0 24 24" width={18} height={18} fill="currentColor">
                      <path d={mark(provider)} />
                    </svg>
                  </span>
                  <span className="pk-row__text">
                    <span>{name}</span>
                    <small>{where}</small>
                  </span>
                  <span className="pk-row__tick">
                    <Tick size={18} strokeWidth={2.25} />
                  </span>
                </div>
              ))}
            </Popover>
            <div className="gs-composer">
              <span className="gs-composer__hint">Message Pine</span>
              <span className="gs-composer__row">
                <Plus size={20} />
                <span className="pk-pill" data-target="pill" data-cursor="pointer" data-open={s.open || undefined}>
                  <Roll variant="fade">{MODELS[s.pick][0]}</Roll>
                  <ChevronDown size={16} />
                </span>
                <span className="gs-composer__end">
                  <Mic size={20} />
                  <span className="gs-composer__send">
                    <ArrowUp size={18} strokeWidth={2.5} />
                  </span>
                </span>
              </span>
            </div>
          </div>
        </div>
      )}
    </Scene>
  )
}
