/**
 * The Marketplace in Lineup: every bot's at once. What any of them has is under Installed with the
 * bots that have it, and an add asks which bots it is for.
 */
import { useLocation, useParams } from "react-router"

import type { LineupPlaceProps } from "@/components/lineup-parts"
import { useDevice } from "@/components/responsive"
import { marketAt, marketTabPath } from "@/lib/market-features"
import { MarketPlace } from "./market-place"

export function LineupMarket({ bots, top, slots, onVisit, onBack }: LineupPlaceProps) {
  const phone = useDevice() === "phone"
  const { search } = useLocation()
  const { "*": rest = "" } = useParams()
  return (
    <MarketPlace
      bots={bots}
      at={marketAt(rest.split("/")[1], search) ?? { on: "home", tab: "discover" }}
      onVisit={(path) => onVisit(`market/${path}`)}
      onTab={(tab) => onVisit(marketTabPath(tab), { replace: search !== "" })}
      onBack={onBack}
      slots={slots}
      // A wide page has its title beside the search already.
      top={phone ? top : undefined}
    />
  )
}
