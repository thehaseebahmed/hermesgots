/** The icon of a destination, including the current bot's own static Chat mark and a canvas's own. */
import { createElement, useContext } from "react"
import { isCanvasPlace, type CanvasPlaceId } from "@/lib/place-order"
import { placeCanvas, usePlaceCanvases } from "@/lib/place-canvases"
import { BOTS, type Bot } from "./bots"
import { StaticBotMark } from "./bot-coin"
import { isEmoji, markIcon } from "./canvas-data"
import { HubBotContext } from "./hub-bot-context"
import { hubPlace, type PlaceId } from "./places"

export function PlaceMark({
  id,
  size = 20,
  bot,
}: {
  id: PlaceId
  size?: number
  bot?: Pick<Bot, "face">
}) {
  const current = useContext(HubBotContext)
  if (id === "chat") return <StaticBotMark face={(bot ?? current ?? BOTS[0]).face} size={size} />
  if (isCanvasPlace(id)) return <CanvasPlaceMark id={id} size={size} />
  const Icon = hubPlace(id).icon
  return <Icon style={{ width: size, height: size }} className="shrink-0" aria-hidden />
}

/**
 * A canvas added to Places wears its own mark as the places wear theirs: the same size and ink, on
 * no plate of its own, so it reads as one of them. An emoji mark is drawn at the icon's size.
 */
function CanvasPlaceMark({ id, size }: { id: CanvasPlaceId; size: number }) {
  const mark = placeCanvas(usePlaceCanvases(), id)?.mark
  if (isEmoji(mark))
    return (
      <span
        aria-hidden
        className="inline-flex shrink-0 items-center justify-center leading-none"
        style={{ width: size, height: size, fontSize: size * 0.85 }}
      >
        {mark}
      </span>
    )
  return createElement(markIcon(mark), {
    style: { width: size, height: size },
    className: "shrink-0",
    "aria-hidden": true,
  })
}
