import { MapSurface } from "@/components/openui/surface"
import type { VisitMapView } from "@/components/research-view/visit"

/** The app's map for a visit's parts: the chat's own map surface, loaded only once one is drawn. */
export const AppVisitMap: VisitMapView = ({ points, label }) => (
  <MapSurface props={{ points, summary: label }} />
)
