/**
 * The bots that switch to their fallback model when an account runs out, a row each. Only bots with a
 * fallback set in their own settings have one, and that is where it is changed.
 */
import { planWords, type OutPlan } from "@/lib/provider-usage"
import { botById } from "./bots"
import { CoinFace } from "./coin-face"

export function OutPlans({ plans, now }: { plans: OutPlan[]; now: number }) {
  return (
    <ul aria-label="Bots with a fallback" className="flex flex-col gap-2">
      {plans.map((plan) => {
        const bot = botById(plan.bot)
        return (
          <li
            key={`${plan.account.id} ${plan.bot}`}
            className="flex min-h-13 items-center gap-3 rounded-2xl bg-muted px-3 py-2"
          >
            <CoinFace coin={bot} size={32} cue={false} />
            <p className="min-w-0 flex-1 text-sm leading-snug text-pretty">
              <span className="font-semibold">{bot.name}</span> {planWords(plan, now)}
            </p>
          </li>
        )
      })}
    </ul>
  )
}
