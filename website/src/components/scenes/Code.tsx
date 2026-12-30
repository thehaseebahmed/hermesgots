import { GitPullRequestDraft, Map as Plan, ShieldAlert } from 'lucide-react'
import { Button, Check, States, type Act } from '../../stageshow/kit'
import { Scene, type Play } from './shared'

// A session asks to run one command. Allowed from the list, it runs the tests
// and comes back as a draft pull request, on the same card.

type S = { step: 'ask' | 'run' | 'pr'; tests: boolean }

const initial: S = { step: 'ask', tests: false }
const poster: S = { step: 'pr', tests: true }

async function script(a: Act<S>, play: Play) {
  await a.wait(900)
  await a.move({ at: 'allow', x: 0.86, y: 0.7 })
  await a.wait(150)
  await a.click({ at: 'allow', x: 0.86, y: 0.7 })
  a.mark('allow')
  a.put({ step: 'run' })
  play('accept')
  void a.move({ at: 'card', x: 0.86, y: 0.5 }, { duration: 700 })
  await a.wait(1900)
  a.put({ tests: true })
  play('check')
  await a.wait(700)
  a.mark('pr')
  a.put({ step: 'pr' })
  play('success')
  await a.wait(900)
}

export default function Code() {
  return (
    <Scene
      name="code"
      width={562}
      height={310}
      compact={{ below: 470, width: 358, height: 300 }}
      initial={initial}
      poster={poster}
      script={script}
      cursor={{ at: { wide: { x: 440, y: 226 }, compact: { x: 300, y: 262 } }, idle: 1400 }}
    >
      {(s) => (
        <div className="cd">
          <div className="gs-card cd-card" data-step={s.step} data-target="card">
            <div className="cd-status">
              <States
                align="start"
                value={s.step}
                states={{
                  ask: (
                    <span className="cd-state" data-tone="info">
                      <ShieldAlert size={16} /> Needs your OK
                    </span>
                  ),
                  run: (
                    <span className="cd-state" data-tone="ok">
                      Working
                    </span>
                  ),
                  pr: (
                    <span className="cd-state" data-tone="ok">
                      <GitPullRequestDraft size={16} /> Draft pull request
                    </span>
                  ),
                }}
              />
            </div>
            <div className="cd-title">Fix the sync test</div>
            <div className="cd-branch">fix/sync-test</div>
            <div className="cd-cmd">
              <span>pnpm test sync</span>
              <span className="cd-cmd__mark" data-on={s.step !== 'ask' || undefined}>
                <Check on={s.tests} pending={!s.tests} size={16} />
              </span>
            </div>
            {/* One slot for all three, so the card never changes height under the pointer */}
            <States
              className="cd-foot"
              align="start"
              value={s.step}
              states={{
                ask: (
                  <>
                    <Button variant="primary" data-target="allow">
                      Allow once
                    </Button>
                    <Button variant="tertiary">Always</Button>
                    <Button variant="tertiary">Deny</Button>
                  </>
                ),
                run: <span className="cd-note">{s.tests ? 'All 48 tests pass' : 'Running the tests'}</span>,
                pr: (
                  <span className="cd-pr">
                    <span>Wait for the write before reading</span>
                    <span className="cd-diff">
                      <b>+12</b> <i>−3</i>
                    </span>
                  </span>
                ),
              }}
            />
          </div>
          <div className="gs-card cd-card">
            <div className="cd-status">
              <span className="cd-state" data-tone="info">
                <Plan size={16} /> Plan ready for review
              </span>
            </div>
            <div className="cd-title">Smoother drawer</div>
            <div className="cd-branch">feat/smoother-drawer</div>
            <div className="cd-cmd" data-plain>
              <span>Move the drawer with a transform</span>
            </div>
          </div>
        </div>
      )}
    </Scene>
  )
}
