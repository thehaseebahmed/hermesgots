/** Loaded only after a traveller opens a map. No geocoding in the app; only host-saved points. */
import { useEffect, useEffectEvent, useRef, useState } from "react"
import { useTheme } from "next-themes"
import L from "leaflet"
import "leaflet/dist/leaflet.css"
import type { VisitPoint } from "@/lib/research-plan"

export interface VisitMapMarker extends VisitPoint {
  id: string
  label: string
}
const BASE =
  "https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}"
const DARK_BASE =
  "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}"
const DARK_CREDIT =
  'Esri, HERE, Garmin, &copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a> contributors, and the GIS User Community'
const CREDIT =
  'Sources: Esri, HERE, Garmin, USGS, Intermap, INCREMENT P, NRCan, Esri Japan, METI, Esri China (Hong Kong), Esri Korea, Esri (Thailand), NGCC, &copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a> contributors, and the GIS User Community'

export default function VisitMap({
  points,
  onSelect,
}: {
  points: VisitMapMarker[]
  onSelect: (id: string) => void
}) {
  const box = useRef<HTMLDivElement>(null)
  const theme = useTheme().resolvedTheme
  const [tileStatus, setTileStatus] = useState<{ key: string; ready: boolean }>()
  const select = useEffectEvent((id: string) => onSelect(id))
  // Server-supplied marker IDs and labels are plain text, never injected as markup.
  const key = JSON.stringify(points)
  useEffect(() => {
    if (!box.current) return
    const markers: VisitMapMarker[] = JSON.parse(key)
    if (!markers.length) return
    const map = L.map(box.current, {
      scrollWheelZoom: false,
      dragging: true,
      touchZoom: true,
      attributionControl: false,
    })
    const dark = theme === "dark" || (!theme && document.documentElement.classList.contains("dark"))
    const tiles = L.tileLayer(dark ? DARK_BASE : BASE, {
      attribution: dark ? DARK_CREDIT : CREDIT,
      maxZoom: 19,
    })
    tiles.on("tileload", () => setTileStatus({ key, ready: true }))
    tiles.on("tileerror", () =>
      setTileStatus((old) => (old?.key === key && old.ready ? old : { key, ready: false })),
    )
    tiles.addTo(map)
    const bounds = L.latLngBounds(markers.map((p) => [p.lat, p.lng]))
    map.fitBounds(bounds, { padding: [32, 32], maxZoom: 14 })
    for (const [i, p] of markers.entries()) {
      const pin = L.marker([p.lat, p.lng], {
        icon: L.divIcon({
          className: "visit-marker",
          html: `<span>${i + 1}</span>`,
          iconSize: [44, 44],
          iconAnchor: [22, 22],
        }),
        alt: p.label,
        keyboard: true,
        title: p.label,
      }).addTo(map)
      pin.getElement()?.setAttribute("aria-label", p.label)
      const label = document.createElement("span")
      label.textContent = p.label
      pin.bindTooltip(label, { direction: "top", offset: [0, -22] })
      pin.on("click", () => select(p.id))
    }
    const observer =
      typeof ResizeObserver === "undefined"
        ? undefined
        : new ResizeObserver(() => map.invalidateSize())
    observer?.observe(box.current)
    return () => {
      observer?.disconnect()
      map.remove()
    }
  }, [key, theme])
  return (
    <div className="relative min-w-0">
      <div
        ref={box}
        aria-label="Map of recorded places"
        role="region"
        className="relative isolate h-64 min-w-0 overflow-hidden rounded-2xl !bg-muted text-foreground sm:h-80 [&_.leaflet-container]:font-sans [&_.visit-marker>span]:flex [&_.visit-marker>span]:size-11 [&_.visit-marker>span]:items-center [&_.visit-marker>span]:justify-center [&_.visit-marker>span]:rounded-full [&_.visit-marker>span]:border-2 [&_.visit-marker>span]:border-background [&_.visit-marker>span]:bg-primary [&_.visit-marker>span]:text-xs [&_.visit-marker>span]:font-bold [&_.visit-marker>span]:text-primary-foreground [&_.visit-marker>span]:shadow-md"
      />
      <p className="mt-1 text-[10px] leading-snug wrap-anywhere text-muted-foreground">
        {theme === "dark"
          ? "Esri, HERE, Garmin, "
          : "Sources: Esri, HERE, Garmin, USGS, Intermap, INCREMENT P, NRCan, Esri Japan, METI, Esri China (Hong Kong), Esri Korea, Esri (Thailand), NGCC, "}
        ©{" "}
        <a
          href="https://www.openstreetmap.org/copyright"
          target="_blank"
          rel="noreferrer"
          className="underline"
        >
          OpenStreetMap
        </a>{" "}
        contributors, and the GIS User Community
      </p>
      {tileStatus?.key === key && !tileStatus.ready && (
        <p
          role="status"
          className="pointer-events-none absolute top-2 right-2 left-12 rounded-lg bg-background/90 p-2 text-xs text-muted-foreground"
        >
          Map background couldn’t load; saved points remain.
        </p>
      )}
    </div>
  )
}
