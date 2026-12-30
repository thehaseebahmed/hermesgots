/** A travel guide from the saved host delivery, not a new itinerary, price check or booking. */
import {
  BedDoubleIcon,
  CalendarDaysIcon,
  ChevronRightIcon,
  ExternalLinkIcon,
  ImageIcon,
  MapPinIcon,
  MountainIcon,
  SearchIcon,
  UtensilsIcon,
  XIcon,
} from "lucide-react"
import { lazy, Suspense, useState, useRef, type ReactNode } from "react"
import type {
  Content,
  Seg,
  VisitCard,
  VisitGuide,
  VisitImage,
  VisitPart,
  VisitFactKind,
} from "@/lib/research-plan"
import { DIET_NAMES, MONTHS } from "@/lib/research-plan"
import { dateWords } from "@/lib/format"
import { openLink } from "@/lib/open-link"
import { cn } from "@/lib/utils"
import { PageSheet, PillButton } from "./page-frame"
import { ResearchSegments, ResearchSources, ResearchVersions, SideCard } from "./research-parts"
import { useDevice } from "./responsive"
import { GREEN_SOFT, GREEN_TEXT } from "./work-marks"

const VisitMap = lazy(() => import("./research-visit-map"))
export type VisitMode = "Overview" | "See" | "Eat" | "Stay" | "Sources"
const partModes = { See: "places", Eat: "food", Stay: "stay" } as const
const categories = { See: ["place"], Eat: ["dish", "venue"], Stay: ["area", "stay"] } as const
const icons = { See: MountainIcon, Eat: UtensilsIcon, Stay: BedDoubleIcon }
const facts: Record<VisitFactKind, string> = {
  hours: "Hours",
  entry: "Entry",
  duration: "Time to spend",
  best_time: "Best time",
  rate: "A night",
  meals: "Serves",
  booking: "Booking",
}
const dietLevels = { certified: "Certified", stated: "Stated", reported: "Reported" }
const join = (words: (string | undefined)[]) => words.filter(Boolean).join(" · ")
const plural = (n: number, one: string, many = one + "s") => `${n} ${n === 1 ? one : many}`
const whereOf = (guide: VisitGuide) =>
  [guide.brief?.place.name, guide.brief?.place.region, guide.brief?.place.country]
    .filter(Boolean)
    .join(", ")
const mapUrl = (card: VisitCard, guide: VisitGuide) =>
  "https://www.google.com/maps/search/?api=1&query=" +
  encodeURIComponent(
    [card.name, card.area, guide.brief?.place.name, guide.brief?.place.country]
      .filter(Boolean)
      .join(", "),
  )
const homesUrl = (card: VisitCard, guide: VisitGuide) =>
  "https://www.airbnb.com/s/" +
  encodeURIComponent(
    [card.name, guide.brief?.place.name, guide.brief?.place.country].filter(Boolean).join(", "),
  ) +
  "/homes"
const cardLabel = (c: VisitCard) => join([c.kind, c.cuisine, c.area, c.travel, c.price, c.suits])
const cardsOf = (g: VisitGuide, mode: keyof typeof categories) =>
  g.cards.filter((c) => (categories[mode] as readonly string[]).includes(c.category))
const placeCards = (g: VisitGuide, mode: keyof typeof categories) =>
  cardsOf(g, mode).filter((c) => c.category !== "dish" && c.category !== "area")
const nameOf = (m: keyof typeof categories) =>
  m === "See" ? "Places to see" : m === "Eat" ? "Food and drink" : "Where to stay"
function countOf(g: VisitGuide, m: keyof typeof categories) {
  const cards = cardsOf(g, m)
  if (m === "See") return plural(cards.length, "place")
  if (m === "Eat")
    return join([
      plural(cards.filter((c) => c.category === "dish").length, "dish", "dishes"),
      plural(cards.filter((c) => c.category === "venue").length, "venue"),
    ])
  return join([
    plural(cards.filter((c) => c.category === "area").length, "area"),
    plural(cards.filter((c) => c.category === "stay").length, "stay"),
  ])
}

function Tag({
  children,
  tone = "neutral",
}: {
  children: ReactNode
  tone?: "neutral" | "green" | "warning"
}) {
  return (
    <span
      className={cn(
        "inline-flex min-h-6 max-w-full items-center rounded-full px-2 py-1 text-xs leading-tight font-medium wrap-anywhere",
        tone === "green"
          ? cn(GREEN_SOFT, GREEN_TEXT)
          : tone === "warning"
            ? "bg-warning/16 text-warning-ink"
            : "bg-muted text-muted-foreground",
      )}
    >
      {children}
    </span>
  )
}
function Photo({
  image,
  className,
  credit = true,
  eager = false,
  link = false,
}: {
  image?: VisitImage
  className?: string
  credit?: boolean
  eager?: boolean
  link?: boolean
}) {
  const [failed, setFailed] = useState("")
  const show = !!image && failed !== image.url
  return (
    <div
      className={cn(
        "relative flex items-center justify-center overflow-hidden bg-muted",
        className,
      )}
    >
      {show ? (
        <>
          <img
            src={image.url}
            alt={image.alt}
            loading={eager ? "eager" : "lazy"}
            referrerPolicy="no-referrer"
            className="absolute inset-0 size-full object-cover"
            onError={() => setFailed(image.url)}
          />
          {credit && (
            <span className="absolute right-2 bottom-2 left-2 flex justify-end">
              {link && image.page ? (
                <button
                  type="button"
                  className="min-h-11 max-w-full min-w-11 rounded-xl bg-black/70 px-2.5 py-1.5 text-left text-[11px] leading-tight wrap-anywhere text-white"
                  onClick={() => openLink(image.page!)}
                >
                  {join([image.credit, image.license])}{" "}
                  <ExternalLinkIcon aria-hidden className="inline size-3" />
                </button>
              ) : (
                <span className="max-w-full rounded-lg bg-black/70 px-2 py-1 text-[10px] leading-tight wrap-anywhere text-white">
                  {join([image.credit, image.license])}
                </span>
              )}
            </span>
          )}
        </>
      ) : (
        <ImageIcon className="size-8 text-muted-foreground/60" aria-hidden />
      )}
    </div>
  )
}
function Text({
  paragraphs,
  content,
  references,
  onClaim,
  className,
}: {
  paragraphs: Seg[][]
  content: Content
  references: boolean
  onClaim: (id: string) => void
  className?: string
}) {
  return (
    <div className={cn("flex min-w-0 flex-col gap-3", className)}>
      {paragraphs.map((p, i) => (
        <p key={i} className="leading-relaxed wrap-anywhere">
          <ResearchSegments
            segs={p}
            claims={content.cl}
            references={references}
            onClaim={onClaim}
          />
        </p>
      ))}
    </div>
  )
}
function TripFacts({ guide }: { guide: VisitGuide }) {
  const b = guide.brief
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm text-muted-foreground">
      {whereOf(guide) && (
        <span className="flex items-center gap-1.5">
          <MapPinIcon className="size-4 shrink-0" aria-hidden />
          {whereOf(guide)}
        </span>
      )}
      {!!b?.month && (
        <span className="flex items-center gap-1.5">
          <CalendarDaysIcon className="size-4 shrink-0" aria-hidden />
          {MONTHS[b.month - 1]}
        </span>
      )}
      {!!b?.diets.length && (
        <span className="flex items-center gap-1.5">
          <UtensilsIcon className="size-4 shrink-0" aria-hidden />
          {b.diets.map((d) => DIET_NAMES[d]).join(", ")}
        </span>
      )}
      {b?.covers.includes("stay") && b.budget !== "any" && (
        <span className="flex items-center gap-1.5">
          <BedDoubleIcon className="size-4 shrink-0" aria-hidden />
          {b.budget === "budget"
            ? "Budget stays"
            : b.budget === "mid"
              ? "Mid-range stays"
              : "Luxury stays"}
        </span>
      )}
      {guide.checkedAt && (
        <span>
          Checked{" "}
          {dateWords(guide.checkedAt, undefined, {
            day: "numeric",
            month: "short",
            year: "numeric",
          })}
        </span>
      )}
    </div>
  )
}
function missingDiets(card: VisitCard, guide: VisitGuide) {
  return card.category === "venue"
    ? (guide.brief?.diets ?? []).filter((d) => !card.diets.some((c) => c.diet === d))
    : []
}
function CardTags({ card, guide }: { card: VisitCard; guide: VisitGuide }) {
  return (
    <span className="flex flex-wrap gap-1">
      {card.tags.map((t, i) => (
        <Tag key={i}>{t}</Tag>
      ))}
      {card.diets.map((d, i) => (
        <Tag key={i} tone={d.level === "reported" || !d.level ? "warning" : "green"}>
          {DIET_NAMES[d.diet]}
          {d.level ? ` · ${dietLevels[d.level].toLowerCase()}` : " · level not recorded"}
        </Tag>
      ))}
      {missingDiets(card, guide).length > 0 && <Tag tone="warning">Diet evidence missing</Tag>}
      {card.unconfirmed && <Tag tone="warning">Unconfirmed</Tag>}
    </span>
  )
}
function AreaCounts({ card, guide }: { card: VisitCard; guide: VisitGuide }) {
  const related = guide.cards.filter((c) => c.areaId === card.id)
  const kinds = [
    ["place", "sight"],
    ["venue", "venue"],
    ["stay", "stay"],
  ] as const
  const lines = kinds.flatMap(([k, label]) => {
    const n = related.filter((c) => c.category === k).length
    return n ? [plural(n, label)] : []
  })
  return lines.length > 0 && <span className="text-xs text-muted-foreground">{join(lines)}</span>
}
function ThingCard({
  card,
  guide,
  onOpen,
  compact = false,
}: {
  card: VisitCard
  guide: VisitGuide
  onOpen: () => void
  compact?: boolean
}) {
  const fact = card.facts[0]
  // Keep the visual card one button. The detail holds the clickable evidence and photo credit.
  return (
    <button
      type="button"
      onClick={onOpen}
      className={cn(
        "group flex min-w-0 flex-col overflow-hidden rounded-[22px] bg-muted/50 text-left hover:bg-accent/70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
        compact &&
          (card.category === "dish" ? "w-40 shrink-0 snap-start" : "w-56 shrink-0 snap-start"),
      )}
    >
      {card.image && <Photo image={card.image} className="aspect-[16/9] w-full" />}
      <span className={cn("flex min-w-0 flex-1 flex-col gap-2", compact ? "p-3" : "p-4")}>
        <span className="flex items-start gap-2">
          <span className="min-w-0 flex-1 leading-snug font-semibold wrap-anywhere">
            {card.name}
          </span>
          <ChevronRightIcon aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
        </span>
        {cardLabel(card) && (
          <span className="text-xs leading-relaxed wrap-anywhere text-muted-foreground">
            {cardLabel(card)}
          </span>
        )}
        {card.why[0]?.[0] && (
          <span
            className={cn(
              "text-sm leading-relaxed wrap-anywhere",
              compact ? "line-clamp-2" : "line-clamp-3",
            )}
          >
            {card.why[0].map((s) => s[0]).join("")}
          </span>
        )}
        {card.why[0]?.some(([, id, more]) => !id && !more?.length) && (
          <span className="self-start">
            <Tag tone="warning">No source</Tag>
          </span>
        )}
        {fact && (
          <span className="text-xs font-medium wrap-anywhere text-foreground/80">
            {facts[fact.kind]}: {fact.value}
          </span>
        )}
        {(card.tags.length > 0 ||
          card.diets.length > 0 ||
          card.unconfirmed ||
          missingDiets(card, guide).length > 0) && <CardTags card={card} guide={guide} />}
        {card.category === "area" && <AreaCounts card={card} guide={guide} />}
      </span>
    </button>
  )
}
function ThingDetail({
  card,
  guide,
  content,
  references,
  onClose,
  onClaim,
  onArea,
  onExternalLink,
}: {
  card: VisitCard
  guide: VisitGuide
  content: Content
  references: boolean
  onClose: () => void
  onClaim: (id: string) => void
  onArea: (mode: "See" | "Eat" | "Stay", id: string) => void
  onExternalLink: (url: string) => void
}) {
  const run = (p: Seg[][]) => (
    <Text paragraphs={p} content={content} references={references} onClaim={onClaim} />
  )
  return (
    <PageSheet title={card.name} sub={cardLabel(card)} onClose={onClose}>
      {card.image && <Photo image={card.image} className="aspect-video rounded-2xl" eager link />}
      <CardTags card={card} guide={guide} />
      {card.why.length > 0 && run(card.why)}
      {missingDiets(card, guide).length > 0 && (
        <p className="text-sm text-warning-ink">
          No retained evidence for{" "}
          {missingDiets(card, guide)
            .map((d) => DIET_NAMES[d])
            .join(", ")}
          . Confirm with the venue.
        </p>
      )}
      {card.facts.length > 0 && (
        <SideCard>
          <h3 className="font-semibold">Practical details</h3>
          {card.facts.map((f, i) => (
            <button
              type="button"
              key={i}
              className="flex min-h-11 items-center gap-3 border-t border-border py-2 text-left"
              onClick={() => onClaim(f.claim)}
            >
              <span className="min-w-0 flex-1">
                <span className="block text-xs text-muted-foreground">{facts[f.kind]}</span>
                <span className="text-sm font-medium wrap-anywhere">{f.value}</span>
              </span>
              <ChevronRightIcon className="size-4 shrink-0" aria-hidden />
            </button>
          ))}
        </SideCard>
      )}
      {card.diets.length > 0 && (
        <SideCard>
          <h3 className="font-semibold">Dietary evidence</h3>
          {card.diets.map((d, i) => (
            <button
              type="button"
              key={i}
              className="flex min-h-11 items-center gap-2 border-t border-border py-2 text-left"
              onClick={() => onClaim(d.claim)}
            >
              <span className="flex min-w-0 flex-1 flex-col gap-1">
                <span className="font-medium">{DIET_NAMES[d.diet]}</span>
                <span
                  className={cn(
                    "text-xs",
                    d.level === "reported" || !d.level
                      ? "text-warning-ink"
                      : "text-muted-foreground",
                  )}
                >
                  {d.level === "certified"
                    ? "Certification recorded"
                    : d.level === "stated"
                      ? "Stated by the venue"
                      : d.level === "reported"
                        ? "Reported by another source; confirm with the venue"
                        : "Confirmation level not recorded"}
                </span>
              </span>
              <ChevronRightIcon className="size-4 shrink-0" aria-hidden />
            </button>
          ))}
        </SideCard>
      )}
      {card.history.length > 0 && (
        <section className="flex flex-col gap-2">
          <h3 className="font-semibold">History</h3>
          {run(card.history)}
        </section>
      )}
      {card.practical.length > 0 && (
        <section className="flex flex-col gap-2">
          <h3 className="font-semibold">Good to know</h3>
          {run(card.practical)}
        </section>
      )}
      {card.category === "area" && (
        <SideCard>
          <h3 className="font-semibold">In this area</h3>
          {(["See", "Eat", "Stay"] as const).map((m) => {
            const n = cardsOf(guide, m).filter((c) => c.areaId === card.id).length
            return (
              n > 0 && (
                <button
                  type="button"
                  key={m}
                  className="flex min-h-11 items-center justify-between gap-2 border-t border-border text-left text-sm font-medium"
                  onClick={() => onArea(m, card.id)}
                >
                  {m} · {plural(n, m === "See" ? "sight" : m === "Eat" ? "venue" : "stay")}
                  <ChevronRightIcon className="size-4" aria-hidden />
                </button>
              )
            )
          })}
        </SideCard>
      )}
      <div className="flex flex-wrap gap-2">
        {card.category !== "dish" && (
          <PillButton size={44} dark onClick={() => onExternalLink(mapUrl(card, guide))}>
            <MapPinIcon className="size-4" aria-hidden /> Open in Maps
          </PillButton>
        )}
        {card.category === "area" && guide.brief?.stayKinds.includes("rental") && (
          <PillButton size={44} onClick={() => onExternalLink(homesUrl(card, guide))}>
            Search holiday homes <ExternalLinkIcon className="size-4" aria-hidden />
          </PillButton>
        )}
      </div>
      {card.checkedAt && (
        <p className="text-xs text-muted-foreground">
          Checked{" "}
          {dateWords(card.checkedAt, undefined, {
            day: "numeric",
            month: "short",
            year: "numeric",
          })}
          . Check current details before travelling.
        </p>
      )}
      {card.unconfirmed && (
        <p className="text-sm text-warning-ink">
          The host could not check this place against its original sources.
        </p>
      )}
    </PageSheet>
  )
}
function TripTiles({
  guide,
  modes,
  onMode,
}: {
  guide: VisitGuide
  modes: (keyof typeof categories)[]
  onMode: (mode: VisitMode) => void
}) {
  return (
    <section aria-label="Explore the guide" className="flex flex-col gap-3">
      <h2 className="text-xl font-semibold">Explore</h2>
      <div className="grid grid-cols-3 gap-2 sm:gap-3">
        {modes.map((m) => {
          const image = cardsOf(guide, m).find((c) => c.image)?.image
          const Icon = icons[m]
          return (
            <button
              key={m}
              type="button"
              onClick={() => onMode(m)}
              className="flex min-w-0 flex-col overflow-hidden rounded-[20px] bg-muted/50 text-left hover:bg-accent"
            >
              {image ? (
                <Photo
                  image={image}
                  className="aspect-square w-full sm:aspect-[4/3]"
                  credit={false}
                />
              ) : (
                <span className="flex aspect-square items-center justify-center bg-muted sm:aspect-[4/3]">
                  <Icon className="size-8 text-muted-foreground" aria-hidden />
                </span>
              )}
              <span className="flex min-w-0 flex-col gap-1 p-2.5 sm:p-3">
                <span className="flex items-center justify-between gap-1 font-semibold">
                  {m}
                  <ChevronRightIcon className="size-3.5 shrink-0" aria-hidden />
                </span>
                <span className="text-xs wrap-anywhere text-muted-foreground">
                  {countOf(guide, m)}
                </span>
                {image && (
                  <span className="text-[10px] leading-tight wrap-anywhere text-muted-foreground">
                    {join([image.credit, image.license])}
                  </span>
                )}
              </span>
            </button>
          )
        })}
      </div>
    </section>
  )
}

export function VisitWorkspace({
  content,
  guide,
  references = false,
  initialMode = "Overview",
  onClaim,
  onSource,
  onLocate,
  locating = [],
  onExternalLink = openLink,
  maps = true,
}: {
  content: Content
  guide: VisitGuide
  references?: boolean
  initialMode?: VisitMode
  onClaim: (id: string) => void
  onSource: (id: string) => void
  onLocate?: (part: VisitPart) => void
  locating?: VisitPart[]
  onExternalLink?: (url: string) => void
  /** Whether a map can be drawn: the share page's policy allows no map tiles. */
  maps?: boolean
}) {
  const device = useDevice()
  const phone = device === "phone"
  const [chosen, setChosen] = useState<VisitMode>(initialMode)
  const [query, setQuery] = useState("")
  const [scope, setScope] = useState<"all" | "city" | "reach">("all")
  const [area, setArea] = useState("")
  const [mapFor, setMapFor] = useState<VisitMode>()
  const [open, setOpen] = useState<string>()
  const tabs = useRef<HTMLDivElement>(null)
  const available = (Object.keys(partModes) as (keyof typeof partModes)[]).filter((m) =>
    guide.brief?.covers.length
      ? guide.brief.covers.includes(partModes[m])
      : cardsOf(guide, m).length > 0,
  )
  const modes: VisitMode[] = ["Overview", ...available, ...(phone ? ["Sources" as const] : [])]
  const mode = modes.includes(chosen) ? chosen : "Overview"
  const active = mode === "See" || mode === "Eat" || mode === "Stay" ? mode : undefined
  const visible = active
    ? cardsOf(guide, active).filter(
        (c) =>
          (!area || c.areaId === area) &&
          (active !== "See" || scope === "all" || scope === c.group) &&
          (!query.trim() ||
            [c.name, c.kind, c.area, c.cuisine, c.suits, ...c.tags]
              .join(" ")
              .toLowerCase()
              .includes(query.trim().toLowerCase())),
      )
    : []
  const selected = guide.cards.find((c) => c.id === open)
  const part = active ? partModes[active] : undefined
  const points = visible.flatMap((c) =>
    c.point && c.category !== "dish" && c.category !== "area"
      ? [{ ...c.point, id: c.id, label: c.name }]
      : [],
  )
  const allMapCards = active ? placeCards(guide, active) : []
  const pending = !!part && locating.includes(part)
  const canMap =
    maps &&
    !!active &&
    (allMapCards.some((c) => c.point) ||
      (!!onLocate && allMapCards.length > 0 && !guide.located.includes(part!)))
  const mapOpen = mapFor === mode
  const needPoints =
    !!part && !!onLocate && !guide.located.includes(part) && allMapCards.some((c) => !c.point)
  const changeMode = (m: VisitMode, fromArea = "") => {
    setChosen(m)
    setQuery("")
    setScope("all")
    setArea(fromArea)
    setMapFor(undefined)
    tabs.current?.scrollIntoView?.({ block: "start" })
  }
  const toggleMap = () => {
    if (mapOpen) {
      setMapFor(undefined)
      return
    }
    setMapFor(mode)
    if (needPoints && !pending) onLocate?.(part!)
  }
  const run = (p: Seg[][]) => (
    <Text paragraphs={p} content={content} references={references} onClaim={onClaim} />
  )
  const section = (title: string, cards: VisitCard[], strip = false) =>
    cards.length > 0 && (
      <section aria-label={title} className="flex min-w-0 flex-col gap-3">
        <h2 className="text-xl font-semibold">{title}</h2>
        <div
          className={cn(
            "min-w-0 gap-3",
            strip
              ? "flex max-w-full snap-x snap-mandatory [scrollbar-width:thin] overflow-x-auto overscroll-x-contain pb-2"
              : "grid grid-cols-[repeat(auto-fit,minmax(min(100%,240px),1fr))]",
          )}
        >
          {cards.map((c) => (
            <ThingCard
              key={c.id}
              card={c}
              guide={guide}
              onOpen={() => setOpen(c.id)}
              compact={strip}
            />
          ))}
        </div>
      </section>
    )
  return (
    <div className="flex min-w-0 flex-col gap-5">
      <TripFacts guide={guide} />
      <div
        ref={tabs}
        role="tablist"
        aria-label="Visit workspace"
        className={cn("flex gap-0.5 rounded-full bg-muted p-1", phone ? "w-full" : "self-start")}
      >
        {modes.map((m) => (
          <button
            type="button"
            key={m}
            role="tab"
            aria-selected={mode === m}
            onClick={() => changeMode(m)}
            className={cn(
              "h-11 rounded-full px-3 text-sm font-semibold whitespace-nowrap",
              phone && "min-w-0 flex-1 px-1 text-[13px]",
              mode === m
                ? "bg-foreground text-background"
                : "text-muted-foreground hover:bg-accent",
            )}
          >
            {m}
          </button>
        ))}
      </div>
      <div
        className={cn(
          "grid min-w-0 items-start gap-5",
          !phone &&
            (device === "tablet"
              ? "grid-cols-[minmax(0,1fr)_250px]"
              : "grid-cols-[minmax(0,1fr)_280px]"),
        )}
      >
        <div className="flex min-w-0 flex-col gap-5">
          {mode === "Overview" && (
            <>
              {guide.cover && (
                <Photo
                  image={guide.cover}
                  className="aspect-video w-full rounded-[26px] sm:aspect-[2/1]"
                  eager
                  link
                />
              )}

              {guide.glance.length > 0 && (
                <SideCard className="gap-3">
                  <h2 className="text-sm font-semibold text-muted-foreground">
                    TL;DR · At a glance
                  </h2>
                  <div className="text-base">{run(guide.glance)}</div>
                </SideCard>
              )}
              {available.length > 0 && (
                <TripTiles guide={guide} modes={available} onMode={changeMode} />
              )}
              {guide.centre.length > 0 && (
                <section
                  aria-label="Getting to know the destination"
                  className="flex min-w-0 flex-col gap-3"
                >
                  <h2 className="text-xl font-semibold">Get to know the city</h2>
                  {guide.centre.map((c, i) => (
                    <SideCard key={i}>
                      <h3 className="font-semibold wrap-anywhere">{c.title}</h3>
                      {run(c.paragraphs)}
                    </SideCard>
                  ))}
                </section>
              )}
              {guide.history.length > 0 && (
                <SideCard>
                  <h2 className="font-semibold">A little history</h2>
                  {run(guide.history)}
                </SideCard>
              )}
            </>
          )}
          {active && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-xl font-semibold">{nameOf(active)}</h2>
                {(canMap || mapOpen) && (
                  <PillButton size={44} onClick={toggleMap}>
                    <MapPinIcon className="size-4" aria-hidden />
                    {mapOpen ? "Hide map" : "Show map"}
                  </PillButton>
                )}
              </div>
              <div className="flex items-center gap-2 rounded-full bg-muted/50 px-3">
                <SearchIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                <input
                  aria-label={`Search ${nameOf(active).toLowerCase()}`}
                  placeholder="Search by name, area or tag"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  className="h-11 min-w-0 flex-1 bg-transparent text-base outline-none"
                />
              </div>
              {active === "See" && allMapCards.some((c) => c.group === "reach") && (
                <div role="group" aria-label="Place distance" className="flex flex-wrap gap-2">
                  {(
                    [
                      ["all", "All"],
                      ["city", "In the city"],
                      ["reach", "Day trips"],
                    ] as const
                  ).map(([v, label]) => (
                    <button
                      key={v}
                      type="button"
                      aria-pressed={scope === v}
                      data-sound="select"
                      onClick={() => setScope(v)}
                      className={cn(
                        "min-h-11 rounded-full px-3 text-sm font-medium",
                        scope === v
                          ? "bg-foreground text-background"
                          : "bg-muted text-muted-foreground",
                      )}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              )}
              {area && (
                <div className="flex items-center justify-between gap-2 rounded-2xl bg-muted/50 px-3 text-sm">
                  <span className="min-w-0 wrap-anywhere">
                    Area: {guide.cards.find((c) => c.id === area)?.name ?? "Selected area"}
                  </span>
                  <button
                    aria-label="Clear area filter"
                    type="button"
                    onClick={() => setArea("")}
                    className="flex size-11 shrink-0 items-center justify-center rounded-full"
                  >
                    <XIcon className="size-4" aria-hidden />
                  </button>
                </div>
              )}
              {mapOpen && (
                <SideCard className="gap-3">
                  <h3 className="font-semibold">Map</h3>
                  {pending && (
                    <p role="status" className="text-sm text-muted-foreground">
                      Finding map points on the host. You can keep exploring.
                    </p>
                  )}
                  {points.length > 0 && (
                    <Suspense
                      fallback={
                        <div className="flex h-64 items-center justify-center rounded-2xl bg-muted text-sm text-muted-foreground">
                          Loading map…
                        </div>
                      }
                    >
                      <VisitMap points={points} onSelect={setOpen} />
                    </Suspense>
                  )}
                  {points.length > 0 && (
                    <div className="flex max-h-36 flex-col gap-1 overflow-y-auto">
                      {points.map((p, i) => (
                        <button
                          key={p.id}
                          type="button"
                          className="flex min-h-11 items-center gap-2 rounded-xl px-2 text-left text-sm hover:bg-accent"
                          onClick={() => setOpen(p.id)}
                        >
                          <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-semibold text-primary-foreground">
                            {i + 1}
                          </span>
                          <span className="min-w-0 flex-1 wrap-anywhere">{p.label}</span>
                          <ChevronRightIcon className="size-4 shrink-0" aria-hidden />
                        </button>
                      ))}
                    </div>
                  )}
                  {visible.some(
                    (c) => c.category !== "dish" && c.category !== "area" && !c.point,
                  ) && (
                    <p className="text-xs text-muted-foreground">
                      Only saved coordinates appear on the map. All places remain in the guide.
                    </p>
                  )}
                  {!points.length && !pending && (
                    <p className="text-sm text-muted-foreground">
                      No saved map points for these results.
                    </p>
                  )}
                  {needPoints && !pending && (
                    <PillButton size={44} onClick={() => onLocate?.(part!)}>
                      Try map lookup again
                    </PillButton>
                  )}
                </SideCard>
              )}
              {active === "See" && (
                <>
                  {section(
                    "In the city",
                    visible.filter((c) => c.group !== "reach"),
                  )}
                  {section(
                    "Day trips",
                    visible.filter((c) => c.group === "reach"),
                  )}
                </>
              )}
              {active === "Eat" && (
                <>
                  {section(
                    "Dishes to try",
                    visible.filter((c) => c.category === "dish"),
                    true,
                  )}
                  {guide.hidden !== undefined &&
                    guide.hidden > 0 &&
                    !!guide.brief?.diets.length && (
                      <p className="rounded-2xl bg-warning/10 p-3 text-sm text-warning-ink">
                        {plural(guide.hidden, "venue")} left out because evidence for every
                        requested diet was missing.
                      </p>
                    )}
                  {section(
                    "Places to eat",
                    visible.filter((c) => c.category === "venue"),
                  )}
                </>
              )}
              {active === "Stay" && (
                <>
                  {section(
                    "Areas to stay",
                    visible.filter((c) => c.category === "area"),
                    true,
                  )}
                  {section(
                    "Hotels and stays",
                    visible.filter((c) => c.category === "stay"),
                  )}
                </>
              )}
              {!visible.length && (
                <p className="rounded-2xl bg-muted/50 p-4 text-sm text-muted-foreground">
                  {query || area || scope !== "all"
                    ? "No places match these filters."
                    : "Nothing was recorded for this part of the guide."}
                </p>
              )}
            </>
          )}
          {mode === "Sources" && (
            <>
              <ResearchSources
                label="Visit sources"
                content={content}
                onClaim={onClaim}
                onSource={onSource}
              />
              <ResearchVersions versions={content.revs} />
            </>
          )}
        </div>
        {!phone && (
          <aside className="flex min-w-0 flex-col gap-3">
            <ResearchSources
              label="Visit sources"
              content={content}
              onClaim={onClaim}
              onSource={onSource}
            />
            <ResearchVersions versions={content.revs} />
          </aside>
        )}
      </div>
      {selected && (
        <ThingDetail
          card={selected}
          guide={guide}
          content={content}
          references={references}
          onClose={() => setOpen(undefined)}
          onClaim={(id) => {
            setOpen(undefined)
            onClaim(id)
          }}
          onExternalLink={onExternalLink}
          onArea={(m, id) => {
            setOpen(undefined)
            changeMode(m, id)
          }}
        />
      )}
    </div>
  )
}
