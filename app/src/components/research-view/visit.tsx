import {
  useEffect,
  useRef,
  useState,
  type ComponentProps,
  type ComponentType,
  type ReactNode,
} from "react"
import {
  BanknoteIcon,
  BedDoubleIcon,
  CalendarCheckIcon,
  CalendarIcon,
  ClockIcon,
  HourglassIcon,
  LandmarkIcon,
  SunIcon,
  TicketIcon,
  EyeOffIcon,
  HouseIcon,
  MapPinIcon,
  MessageSquareIcon,
  ShieldCheckIcon,
  StoreIcon,
  UtensilsIcon,
  type LucideIcon,
} from "lucide-react"

import { Chip, ChipRow } from "@/components/chip"
import { Popup, PopupContent, PopupHeader, PopupTitle } from "@/components/popup"
import { CiteChip, Prose, Waiting } from "@/components/research-view/common"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import { MONTHS } from "@/lib/format"
import {
  DIET_LEVEL_NAMES,
  MAX_TAGS,
  STRICT_DIETS,
  VISIT_FACT_NAMES,
  VISIT_GROUPS,
  VISIT_SECTIONS,
  checkedOn,
  counted,
  dietName,
  factsLine,
  hasFood,
  hiddenLine,
  leadFact,
  mapsUrl,
  placeLine,
  rentalsUrl,
  thingFacts,
  type Diet,
  type DietLevel,
  type Mission,
  type Span,
  type VisitBrief,
  type VisitFact,
  type VisitFactKind,
  type VisitImage,
  type VisitSection,
  type VisitStructure,
  type VisitThing as Thing,
} from "@/lib/research-model"
import { useImageReady } from "@/lib/image"
import { cn } from "@/lib/utils"

/**
 * The map a part's things are drawn on, handed in by the app. The share page hands in none: a map's
 * tiles come from a third party, and a stranger opening a link should ask nobody but the share site.
 */
export type VisitMapView = ComponentType<{
  points: { lat: number; lng: number; label: string }[]
  label: string
}>

function ProsePart({
  label,
  paragraphs,
  onCite,
}: {
  label: string
  paragraphs: Span[][]
  onCite: (id: string) => void
}) {
  if (!paragraphs.length) return null
  return (
    <div className="flex flex-col gap-1">
      <span className="text-xs font-medium text-muted-foreground">{label}</span>
      <Prose paragraphs={paragraphs} onCite={onCite} className="leading-6" />
    </div>
  )
}

/** The one pill a card's foot has room for: where it leads and what it says. */
type FootAction = { href: string; label: string; icon: LucideIcon; aria: string }

function CardFoot({
  item,
  where,
  action,
}: {
  item: { name: string; area?: string; checkedAt: number; unconfirmed?: boolean }
  where?: VisitBrief["place"]
  /** Where the foot leads; the place on a map unless a card says otherwise. */
  action?: FootAction
}) {
  const link = action ?? {
    href: mapsUrl(item.name, item.area ?? "", where),
    label: "Open in Maps",
    icon: MapPinIcon,
    aria: `${item.name} on a map`,
  }
  const Icon = link.icon
  return (
    <div className="-mb-2 flex items-center gap-2 border-t pt-2">
      <span className="flex min-w-0 flex-1 flex-wrap items-center gap-2 text-xs text-muted-foreground">
        {item.unconfirmed && (
          <Badge variant="outline" className="text-muted-foreground">
            Unconfirmed
          </Badge>
        )}
        {item.checkedAt > 0 && <span>Checked {checkedOn(item.checkedAt)}</span>}
      </span>
      <Button
        variant="ghost"
        size="lg"
        className="-mr-2 h-11 shrink-0 rounded-full px-3"
        nativeButton={false}
        render={<a href={link.href} target="_blank" rel="noreferrer" aria-label={link.aria} />}
      >
        <Icon data-icon="inline-start" />
        {link.label}
      </Button>
    </div>
  )
}

/** A picture that can't be read takes nothing: the card reads as it would with none. */
function Photo({
  image,
  className,
  caption = true,
}: {
  image: VisitImage
  className?: string
  /** Drawn on the picture unless a smaller frame carries the credit in its foot. */
  caption?: boolean
}) {
  const { ready, onLoad } = useImageReady(image.url)
  const [failed, setFailed] = useState<string>()
  if (failed === image.url) return null
  const credit = caption && factsLine([image.credit, image.license])
  // A frame with no caption is only a picture, and may sit inside a button, which a figure may not.
  const Frame = caption ? "figure" : "span"
  return (
    <Frame data-photo className={cn("relative block overflow-hidden bg-muted", className)}>
      {!ready && <Skeleton className="absolute inset-0 rounded-none" />}
      <img
        src={image.url}
        alt={image.alt}
        loading="lazy"
        onLoad={onLoad}
        onError={() => setFailed(image.url)}
        className={cn(
          "size-full object-cover transition-opacity",
          ready ? "opacity-100" : "opacity-0",
        )}
      />
      {credit && (
        <figcaption className="absolute right-1.5 bottom-1.5 max-w-[calc(100%-0.75rem)]">
          {image.page ? (
            <a
              href={image.page}
              target="_blank"
              rel="noreferrer"
              className="flex min-h-11 items-center rounded-full bg-foreground/70 px-3 text-[11px] text-background underline-offset-2 hover:underline"
            >
              {credit}
            </a>
          ) : (
            <span className="flex min-h-11 items-center rounded-full bg-foreground/70 px-3 text-[11px] text-background">
              {credit}
            </span>
          )}
        </figcaption>
      )}
    </Frame>
  )
}

const LEVEL_ICONS: Record<DietLevel, typeof ShieldCheckIcon> = {
  certified: ShieldCheckIcon,
  stated: StoreIcon,
  reported: MessageSquareIcon,
}

/** A diet's tone, on its badge and its row's pill: a certificate in green, hearsay on a strict diet in amber. */
const dietClass = (diet: Diet, level: DietLevel) =>
  cn(
    level === "certified" && "border-transparent bg-success/15 text-success",
    level === "reported" &&
      STRICT_DIETS.includes(diet) &&
      "border-warning/40 bg-warning/10 text-warning-ink",
  )

function DietBadge({
  diet,
  level,
  claim,
  onCite,
}: {
  diet: Diet
  level: DietLevel
  claim: string
  onCite: (id: string) => void
}) {
  const Icon = LEVEL_ICONS[level]
  return (
    <span data-diet={diet} data-level={level} className="inline-flex items-center">
      <Badge variant="outline" className={cn("h-6 px-2.5", dietClass(diet, level))}>
        <Icon data-icon="inline-start" />
        {dietName(diet)} · {DIET_LEVEL_NAMES[level]}
      </Badge>
      <CiteChip id={claim} onCite={onCite} />
    </span>
  )
}

/** A plain line of a card's prose, for a row that names it without its citations. */
const plain = (paragraphs: Span[][]) =>
  paragraphs
    .flat()
    .map((span) => span.text)
    .join("")
    .trim()

const FACT_ICONS: Record<VisitFactKind, LucideIcon> = {
  hours: ClockIcon,
  entry: TicketIcon,
  duration: HourglassIcon,
  best_time: SunIcon,
  rate: BanknoteIcon,
  meals: UtensilsIcon,
  booking: CalendarCheckIcon,
}

function FactIcon({ kind, ...props }: { kind: VisitFactKind } & ComponentProps<LucideIcon>) {
  const Icon = FACT_ICONS[kind]
  return <Icon {...props} />
}

const THING_ICONS: Record<Thing["kind"], LucideIcon> = {
  place: LandmarkIcon,
  venue: UtensilsIcon,
  area: MapPinIcon,
  stay: BedDoubleIcon,
}

/** What a card carries besides its prose; an area holds its words alone. */
const structureOf = ({ item }: Thing): VisitStructure => item

/** A card that is one press: the rows, the area tiles and the doors all open from one of these. */
function CardButton({
  data,
  card,
  className,
  onOpen,
  children,
}: {
  /** The card's `data-*` mark, by which a test or a flow finds it. */
  data: Record<`data-${string}`, string>
  card?: string
  className?: string
  onOpen: () => void
  children: ReactNode
}) {
  return (
    <Card size="sm" className={cn("p-0", card)} {...data}>
      <button
        type="button"
        onClick={onOpen}
        className={cn(
          "flex min-h-11 w-full rounded-[inherit] text-left outline-none hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring",
          className,
        )}
      >
        {children}
      </button>
    </Card>
  )
}

/** A card's picture too small to carry its credit, or its kind's icon on a muted ground. */
function Thumb({
  image,
  icon: Icon,
  className,
}: {
  image?: VisitImage
  icon: LucideIcon
  className: string
}) {
  if (image) return <Photo image={image} caption={false} className={className} />
  return (
    <span className={cn("flex items-center justify-center bg-muted", className)}>
      <Icon className="size-5 text-muted-foreground" />
    </span>
  )
}

/** The most pills a row carries: its lead fact and diets first, then its words in what room is left. */
const PILLS = MAX_TAGS

/**
 * A named thing as one row of its list: a thumbnail, its name over what it is, one line of why, and
 * the few words and the one fact it is scanned by. The prose, the history and every citation wait in
 * the detail it opens, so a list of twenty reads as a list.
 */
function ThingRow({ thing, onOpen }: { thing: Thing; onOpen: () => void }) {
  const { item } = thing
  const { facts, tags = [] } = structureOf(thing)
  const line = thingFacts(thing)
  const lead = leadFact(facts)
  const diets = thing.kind === "venue" ? thing.item.diets : []
  const room = Math.max(0, PILLS - (lead ? 1 : 0) - diets.length)
  return (
    <CardButton
      data={{ [`data-${thing.kind}`]: item.id }}
      className="items-start gap-3 p-3"
      onOpen={onOpen}
    >
      <Thumb
        image={item.image}
        icon={THING_ICONS[thing.kind]}
        className="size-18 shrink-0 rounded-xl"
      />
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="truncate font-semibold">{item.name}</span>
        {line && <span className="truncate text-sm text-muted-foreground">{line}</span>}
        <span className="line-clamp-2 text-sm leading-5">{plain(item.why)}</span>
        {(lead || diets.length > 0 || tags.length > 0 || item.unconfirmed) && (
          <span className="mt-1 flex flex-wrap gap-1.5">
            {lead && (
              <Badge variant="secondary" className="h-6 px-2">
                <FactIcon kind={lead.kind} data-icon="inline-start" />
                {lead.value}
              </Badge>
            )}
            {diets.map((d) => (
              <Badge
                key={d.diet}
                variant="outline"
                data-diet={d.diet}
                data-level={d.level}
                className={cn("h-6 px-2", dietClass(d.diet, d.level))}
              >
                {dietName(d.diet)}
              </Badge>
            ))}
            {tags.slice(0, room).map((tag) => (
              <Badge key={tag} variant="outline" className="h-6 px-2 text-muted-foreground">
                {tag}
              </Badge>
            ))}
            {item.unconfirmed && (
              <Badge variant="outline" className="h-6 px-2 text-muted-foreground">
                Unconfirmed
              </Badge>
            )}
          </span>
        )}
      </span>
    </CardButton>
  )
}

/** The facts a source states about a thing, each beside the claim that states it. */
function FactGrid({ facts, onCite }: { facts: VisitFact[]; onCite: (id: string) => void }) {
  if (!facts.length) return null
  return (
    <dl className="grid grid-cols-2 gap-2">
      {facts.map((fact) => {
        const Icon = FACT_ICONS[fact.kind]
        return (
          <div
            key={fact.kind}
            data-fact={fact.kind}
            className="flex flex-col gap-0.5 rounded-2xl bg-muted/60 px-3 py-2"
          >
            <dt className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <Icon className="size-3.5" />
              {VISIT_FACT_NAMES[fact.kind]}
            </dt>
            <dd className="flex items-center text-sm font-medium">
              <span className="min-w-0">{fact.value}</span>
              <CiteChip id={fact.claim} onCite={onCite} />
            </dd>
          </div>
        )
      })}
    </dl>
  )
}

/** Everything the guide holds on one thing, opened from its row. */
function ThingDetail({
  thing,
  where,
  rentals,
  onCite,
}: {
  thing: Thing
  where?: VisitBrief["place"]
  rentals: boolean
  onCite: (id: string) => void
}) {
  const { item } = thing
  const { facts = [], tags = [] } = structureOf(thing)
  const line = thingFacts(thing)
  return (
    <div
      className="flex flex-col gap-4 px-4 pb-[max(1rem,env(safe-area-inset-bottom))]"
      data-detail={item.id}
    >
      {item.image && <Photo image={item.image} className="aspect-video rounded-2xl" />}
      {line && <p className="-mt-1 text-sm text-muted-foreground">{line}</p>}
      {thing.kind === "venue" && thing.item.diets.length > 0 && (
        <div className="flex flex-wrap gap-x-1 gap-y-2">
          {thing.item.diets.map((d) => (
            <DietBadge key={d.diet} {...d} onCite={onCite} />
          ))}
        </div>
      )}
      {tags.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {tags.map((tag) => (
            <Badge key={tag} variant="outline" className="h-6 px-2.5 text-muted-foreground">
              {tag}
            </Badge>
          ))}
        </div>
      )}
      <FactGrid facts={facts} onCite={onCite} />
      <Prose paragraphs={item.why} onCite={onCite} className="leading-6" />
      {thing.kind === "place" && (
        <>
          <ProsePart
            label="The history behind it"
            paragraphs={thing.item.history}
            onCite={onCite}
          />
          <ProsePart label="Visiting" paragraphs={thing.item.practical} onCite={onCite} />
        </>
      )}
      {thing.kind === "stay" && (
        <ProsePart label="Booking" paragraphs={thing.item.practical} onCite={onCite} />
      )}
      <CardFoot
        item={item}
        where={where}
        action={
          thing.kind === "area" && rentals
            ? {
                href: rentalsUrl(item.name, where),
                label: "Search homes",
                icon: HouseIcon,
                aria: `Search homes in ${item.name}`,
              }
            : undefined
        }
      />
    </div>
  )
}

/** The map a part's things stand on, drawn where the app hands one in and any of them has a point. */
function ThingMap({
  map: Map,
  things,
  label,
}: {
  map?: VisitMapView
  things: Thing[]
  label: string
}) {
  const points = things.flatMap((thing) => {
    const { point } = structureOf(thing)
    return point ? [{ lat: point.lat, lng: point.lng, label: thing.item.name }] : []
  })
  if (!Map || !points.length) return null
  return (
    <div data-visit-map className="isolate overflow-hidden rounded-2xl border">
      <Map points={points} label={label} />
    </div>
  )
}

/**
 * An area to stay in as a card of the sideways strip: its picture, its name, who it suits and how
 * much of the guide stands in it, so the areas compare side by side before a hotel is picked.
 */
function AreaTile({
  thing,
  counts,
  onOpen,
}: {
  thing: Extract<Thing, { kind: "area" }>
  counts: string
  onOpen: () => void
}) {
  const { item: area } = thing
  const line = thingFacts(thing)
  return (
    <CardButton
      data={{ "data-area": area.id }}
      card="w-60 shrink-0 gap-0 overflow-hidden"
      className="h-full flex-col"
      onOpen={onOpen}
    >
      <Thumb image={area.image} icon={THING_ICONS.area} className="aspect-[16/9] w-full" />
      <span className="flex flex-col gap-1 p-3">
        <span className="truncate font-semibold">{area.name}</span>
        {line && <span className="truncate text-sm text-muted-foreground">{line}</span>}
        {counts && <span className="text-xs text-muted-foreground">{counts}</span>}
      </span>
    </CardButton>
  )
}

/** The parts of the guide a chip opens, beside the overview: each a covered section of its own. */
type VisitPart = Exclude<VisitSection, "centre">
type VisitTab = "overview" | VisitPart
const PARTS: VisitPart[] = ["places", "food", "stay"]
const section = (id: VisitSection) => VISIT_SECTIONS.find((s) => s.id === id)

/**
 * One covered section of the guide: its heading over what the plugin wrote, or that heading alone
 * while it is still being written. The name comes off the registry, so the heading and the one it
 * waits under cannot drift apart.
 */
function Guide({ id, ready, children }: { id: VisitSection; ready: boolean; children: ReactNode }) {
  const name = VISIT_SECTIONS.find((section) => section.id === id)?.name ?? id
  if (!ready) return <Waiting title={name} />
  return (
    <section data-section={id} className="flex flex-col gap-4">
      <h3 className="text-lg font-semibold tracking-tight">{name}</h3>
      {children}
    </section>
  )
}

/** A part's door on the overview: how many things it holds, their names and their first pictures. */
function Door({
  part,
  things,
  count,
  onOpen,
}: {
  part: VisitPart
  /** What the part holds, so the overview reads as a contents and not a tally. */
  things: Thing[]
  count: string
  onOpen: () => void
}) {
  const Icon = THING_ICONS[things.at(-1)?.kind ?? "place"]
  const images = things.flatMap(({ item }) => (item.image ? [item.image] : []))
  return (
    <CardButton data={{ "data-door": part }} className="items-center gap-3 p-3" onOpen={onOpen}>
      <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-muted">
        <Icon className="size-5 text-muted-foreground" />
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="font-semibold">{section(part)?.name}</span>
        <span className="truncate text-sm text-muted-foreground">{count}</span>
        <span className="line-clamp-1 text-sm">
          {things.map(({ item }) => item.name).join(", ")}
        </span>
      </span>
      <span className="flex -space-x-3">
        {images.slice(0, 3).map((image) => (
          <Photo
            key={image.url + image.alt}
            image={image}
            caption={false}
            className="size-10 rounded-full ring-2 ring-card"
          />
        ))}
      </span>
    </CardButton>
  )
}

export function VisitCanvas({
  mission,
  onCite,
  map,
  onLocate,
}: {
  mission: Mission
  onCite: (id: string) => void
  /** The app's map; the share page passes none, so no part of a shared guide asks a tile server. */
  map?: VisitMapView
  /** Asks the plugin for a part's map points; the share page passes none, so it asks no host. */
  onLocate?: (part: VisitPart) => void
}) {
  const visit = mission.outputs?.visit
  const brief = mission.visit
  const covers = brief?.covers ?? []
  const where = brief?.place
  const rentals = brief?.stay.kinds.includes("rental") ?? false
  const hidden = visit && brief ? hiddenLine(visit.hidden, brief.diets) : ""
  const [chosen, setChosen] = useState<VisitTab>("overview")
  const [open, setOpen] = useState<Thing>()
  const [showing, setShowing] = useState(false)
  const top = useRef<HTMLDivElement>(null)

  const places: Thing[] = (visit?.places ?? []).map((item) => ({ kind: "place", item }))
  const venues: Thing[] = (visit?.venues ?? []).map((item) => ({ kind: "venue", item }))
  const areas = (visit?.areas ?? []).map((item) => ({ kind: "area", item }) as const)
  const stays: Thing[] = (visit?.stays ?? []).map((item) => ({ kind: "stay", item }))
  const tabs: VisitTab[] = ["overview", ...PARTS.filter((id) => covers.includes(id))]
  // The brief decides what is drawn: a part chosen under another mission falls back to the overview.
  const tab = tabs.includes(chosen) ? chosen : "overview"
  /** What each part holds, how it is counted on its door, and whether anything is written for it. */
  const parts: Record<VisitPart, { things: Thing[]; count: string; ready: boolean }> = {
    places: {
      things: places,
      count: factsLine([
        counted(
          places.filter((t) => t.kind === "place" && t.item.group === "city").length,
          "in the city",
          "in the city",
        ),
        counted(
          places.filter((t) => t.kind === "place" && t.item.group === "reach").length,
          "day trip",
          "day trips",
        ),
      ]),
      ready: places.length > 0,
    },
    food: {
      things: venues,
      count: factsLine([
        counted(visit?.dishes.length ?? 0, "dish", "dishes"),
        counted(venues.length, "place to eat", "places to eat"),
      ]),
      ready: !!visit && hasFood(visit),
    },
    stay: {
      things: [...areas, ...stays],
      count: factsLine([
        counted(areas.length, "area", "areas"),
        counted(stays.length, "hotel", "hotels"),
      ]),
      ready: areas.length + stays.length > 0,
    },
  }
  // A part's points are looked up the first time a reader opens it, never before (the geocoder's
  // policy grants lookups a person asks for), once a guide is delivered and while some card lacks one.
  const asked = useRef(new Set<string>())
  const unlocated =
    tab !== "overview" &&
    mission.stage === "delivered" &&
    !!visit &&
    !visit.located.includes(tab) &&
    parts[tab].things.some((thing) => thing.kind !== "area" && !structureOf(thing).point)
  useEffect(() => {
    if (!unlocated || !onLocate) return
    const key = `${mission.id}:${tab}`
    if (asked.current.has(key)) return
    asked.current.add(key)
    onLocate(tab)
  }, [unlocated, onLocate, tab, mission.id])

  const show = (next: VisitTab) => {
    setChosen(next)
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches
    top.current?.scrollIntoView({ block: "nearest", behavior: still ? "auto" : "smooth" })
  }
  const openThing = (thing: Thing) => {
    setOpen(thing)
    setShowing(true)
  }
  // A citation in the detail opens the Sources drawer, which takes the detail's place.
  const citeFromDetail = (id: string) => {
    setShowing(false)
    onCite(id)
  }
  /** What of the guide stands in an area: its hotels, places to eat and places to see. */
  const inArea = (id: string) =>
    factsLine(
      (
        [
          [stays, "hotel", "hotels"],
          [venues, "place to eat", "places to eat"],
          [places, "sight", "sights"],
        ] as const
      ).map(([things, one, many]) =>
        counted(things.filter((thing) => structureOf(thing).areaId === id).length, one, many),
      ),
    )

  return (
    <div className="flex flex-col gap-6">
      {tab === "overview" && visit?.cover && (
        <Photo
          image={visit.cover}
          className="-mb-2 aspect-video rounded-2xl md:aspect-[2/1] lg:aspect-[21/9]"
        />
      )}
      {brief && (
        <div className="-mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
          <span className="flex items-center gap-1.5">
            <MapPinIcon className="size-4" />
            {placeLine(brief.place)}
          </span>
          {brief.month && (
            <span className="flex items-center gap-1.5">
              <CalendarIcon className="size-4" />
              {MONTHS[brief.month - 1]}
            </span>
          )}
          {brief.diets.length > 0 && (
            <span className="flex items-center gap-1.5">
              <UtensilsIcon className="size-4" />
              {brief.diets.map(dietName).join(", ")}
            </span>
          )}
          {visit && visit.checkedAt > 0 && <span>Checked {checkedOn(visit.checkedAt)}</span>}
        </div>
      )}

      {tabs.length > 1 && (
        <div ref={top} className="scroll-mt-4">
          <ChipRow label="Parts of the guide">
            {tabs.map((id) => (
              <Chip key={id} active={tab === id} onClick={() => show(id)}>
                {id === "overview" ? "Overview" : section(id)?.chip}
              </Chip>
            ))}
          </ChipRow>
        </div>
      )}

      {tab === "overview" && (
        <>
          {visit ? (
            <section data-glance className="flex flex-col gap-2">
              <Prose paragraphs={visit.glance} onCite={onCite} />
            </section>
          ) : (
            <Waiting title="At a glance" />
          )}
          {visit && (
            <div className="flex flex-col gap-2">
              {PARTS.filter((id) => covers.includes(id) && parts[id].ready).map((id) => (
                <Door key={id} part={id} {...parts[id]} onOpen={() => show(id)} />
              ))}
            </div>
          )}
          {covers.includes("centre") && (
            <Guide id="centre" ready={!!visit?.centre.length}>
              {visit?.centre.map((part) => (
                <div key={part.title} className="flex flex-col gap-1">
                  <h4 className="font-semibold">{part.title}</h4>
                  <Prose paragraphs={part.paragraphs} onCite={onCite} />
                </div>
              ))}
            </Guide>
          )}
        </>
      )}

      {tab === "places" && (
        <Guide id="places" ready={parts.places.ready}>
          <ThingMap
            map={map}
            things={places}
            label={`Places to visit in ${where?.name ?? "the guide"}`}
          />
          <Prose paragraphs={visit?.history ?? []} onCite={onCite} className="leading-6" />
          {VISIT_GROUPS.map((group) => {
            const rows = places.filter((t) => t.kind === "place" && t.item.group === group.id)
            if (!rows.length) return null
            return (
              <div key={group.id} className="flex flex-col gap-2">
                <h4 className="font-semibold">{group.name}</h4>
                {rows.map((thing) => (
                  <ThingRow key={thing.item.id} thing={thing} onOpen={() => openThing(thing)} />
                ))}
              </div>
            )
          })}
        </Guide>
      )}

      {tab === "food" && (
        <Guide id="food" ready={parts.food.ready}>
          {!!visit?.dishes.length && (
            <div className="flex flex-col gap-2">
              <h4 className="font-semibold">Dishes to try</h4>
              <ul className="-mx-4 no-scrollbar flex gap-3 overflow-x-auto px-4">
                {visit.dishes.map((dish) => (
                  <li key={dish.name} data-dish className="flex w-40 shrink-0 flex-col gap-1.5">
                    {dish.image && (
                      <Photo
                        image={dish.image}
                        caption={false}
                        className="aspect-[4/3] rounded-xl"
                      />
                    )}
                    <span className="font-medium">{dish.name}</span>
                    <div className="text-sm leading-5 text-muted-foreground">
                      <Prose paragraphs={dish.line} onCite={onCite} className="leading-5" />
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {!!venues.length && (
            <div className="flex flex-col gap-2">
              <h4 className="font-semibold">Places to eat</h4>
              <ThingMap
                map={map}
                things={venues}
                label={`Places to eat in ${where?.name ?? "the guide"}`}
              />
              {venues.map((thing) => (
                <ThingRow key={thing.item.id} thing={thing} onOpen={() => openThing(thing)} />
              ))}
            </div>
          )}
          {hidden && (
            <p data-hidden className="flex items-start gap-2 text-sm text-muted-foreground">
              <EyeOffIcon className="mt-0.5 size-4 shrink-0" />
              {hidden}
            </p>
          )}
        </Guide>
      )}

      {tab === "stay" && (
        <Guide id="stay" ready={parts.stay.ready}>
          {areas.length > 0 && (
            <div className="flex flex-col gap-2">
              <h4 className="font-semibold">Areas</h4>
              <ChipRow label="Areas to stay in" className="items-stretch pb-1">
                {areas.map((thing) => (
                  <AreaTile
                    key={thing.item.id}
                    thing={thing}
                    counts={inArea(thing.item.id)}
                    onOpen={() => openThing(thing)}
                  />
                ))}
              </ChipRow>
            </div>
          )}
          {!!stays.length && (
            <div className="flex flex-col gap-2">
              <h4 className="font-semibold">Hotels</h4>
              <ThingMap
                map={map}
                things={stays}
                label={`Hotels in ${where?.name ?? "the guide"}`}
              />
              {stays.map((thing) => (
                <ThingRow key={thing.item.id} thing={thing} onOpen={() => openThing(thing)} />
              ))}
            </div>
          )}
        </Guide>
      )}

      <Popup
        open={showing && !!open}
        onOpenChange={setShowing}
        onOpenChangeComplete={(next) => !next && setOpen(undefined)}
      >
        <PopupContent initialFocus={false}>
          <PopupHeader>
            <PopupTitle>{open?.item.name}</PopupTitle>
          </PopupHeader>
          {open && (
            <ThingDetail thing={open} where={where} rentals={rentals} onCite={citeFromDetail} />
          )}
        </PopupContent>
      </Popup>
    </div>
  )
}
