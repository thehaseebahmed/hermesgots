import { Zap } from 'lucide-react'
import { Collapse, Roll, States, Window, type Act } from '../../stageshow/kit'
import { Scene, type Play } from './shared'

// A change asked for in the owner's words tops the canvas's History, is built
// and checked, and the page takes it in place. No cursor: the build is the
// host's work, and it goes on with the app closed.

type Phase = 'building' | 'checking' | 'live'
type S = { row: boolean; phase: Phase; costs: number }

const initial: S = { row: false, phase: 'building', costs: 0 }
const poster: S = { row: true, phase: 'live', costs: 7 }

const DAYS = [
  ['Mon', 88, '€2.10'],
  ['Tue', 104, '€2.48'],
  ['Wed', 72, '€1.72'],
  ['Thu', 120, '€2.86'],
  ['Fri', 88, '€2.10'],
  ['Sat', 56, '€1.34'],
  ['Sun', 72, '€1.70'],
] as const

const OLDER = [
  ['v4', 'Weeks start on Monday', '10 min ago'],
  ['v3', 'The biggest users under it', 'Yesterday'],
  ['v2', 'Show today on its own', 'Tue'],
  ['v1', 'A page from the meter', 'Mon'],
] as const

async function script(a: Act<S>, play: Play) {
  await a.wait(700)
  a.mark('ask')
  a.put({ row: true })
  play('send')
  await a.wait(1900)
  a.put({ phase: 'checking' })
  await a.wait(1500)
  a.mark('live')
  a.put({ phase: 'live' })
  play('complete')
  await a.wait(260)
  for (let i = 1; i <= DAYS.length; i++) {
    a.put({ costs: i })
    await a.wait(70)
  }
  await a.wait(900)
}

function History({ s, rows }: { s: S; rows: number }) {
  return (
    <div className="cv-history">
      <div className="cv-history__title">History</div>
      <Collapse open={s.row} reveal="drop">
        <div className="cv-row" data-live={s.phase === 'live' || undefined}>
          <span className="cv-v">v5</span>
          <span className="cv-row__text">
            <span>Put the cost on each day</span>
            <small>
              <States align="start" value={s.phase} states={{ building: 'Building', checking: 'Checking the page', live: 'Just now · Live' }} />
            </small>
          </span>
        </div>
      </Collapse>
      {OLDER.slice(0, rows).map(([v, line, when], i) => (
        <div key={v} className="cv-row" data-live={(i === 0 && s.phase !== 'live') || undefined}>
          <span className="cv-v">{v}</span>
          <span className="cv-row__text">
            <span>{line}</span>
            <small>{when}</small>
          </span>
        </div>
      ))}
    </div>
  )
}

export default function Canvas() {
  return (
    <Scene name="canvas" width={736} height={420} compact={{ below: 540, width: 358, height: 354 }} initial={initial} poster={poster} script={script}>
      {(s, _rect, layout) => (
        <Window title="Canvas" className="cv-win">
          <div className="cv">
            <div className="cv-page">
              <div className="cv-head">
                <span className="cv-icon">
                  <Zap size={20} />
                </span>
                <span>
                  <span className="cv-title">Energy use</span>
                  <small>
                    <Roll variant="fade">{s.phase === 'live' ? 'Updated just now' : 'Updated 10 min ago'}</Roll>
                  </small>
                </span>
              </div>
              <div className="cv-stats">
                {[
                  ['Today', '8.2 kWh'],
                  ['This week', '51 kWh'],
                  ['Cost', '€14.30'],
                ].map(([label, value]) => (
                  <div key={label} className="cv-stat">
                    <small>{label}</small>
                    <b>{value}</b>
                  </div>
                ))}
              </div>
              <div className="cv-chart">
                {DAYS.map(([day, h, cost], i) => (
                  <div key={day} className="cv-day">
                    <span className="cv-cost" data-on={s.costs > i || undefined}>
                      {cost}
                    </span>
                    <span className="cv-bar" data-today={i === 6 || undefined} style={{ height: layout === 'compact' ? h * 0.76 : h }} />
                    <small>{day}</small>
                  </div>
                ))}
              </div>
            </div>
            <History s={s} rows={layout === 'compact' ? 1 : 4} />
          </div>
        </Window>
      )}
    </Scene>
  )
}
