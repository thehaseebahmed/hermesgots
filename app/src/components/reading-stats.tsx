import { Caption, Group, ValueRow } from "@/components/settings-chrome"
import {
  THING_KINDS,
  VISIT_SECTIONS,
  type Diagnostics,
  type Mission,
  type ThingKind,
  type VisitSection,
} from "@/lib/research"

/** The section a kind of named thing is read for, so a visit lists only the kinds it covers. */
const THING_SECTION: Record<ThingKind, VisitSection> = {
  place: "places",
  venue: "food",
  dish: "food",
  area: "stay",
  hotel: "stay",
}

function Stat({ title, value }: { title: string; value: string | number }) {
  return <ValueRow title={title} value={String(value)} />
}

export function ReadingStats({ mission }: { mission: Mission & { diagnostics: Diagnostics } }) {
  const stats = mission.diagnostics
  const covers = mission.visit?.covers ?? []
  const kinds = THING_KINDS.flatMap((kind) => {
    const found = stats.things?.[kind.id]
    const shown =
      found !== undefined &&
      covers.includes(THING_SECTION[kind.id]) &&
      (kind.id !== "hotel" || mission.visit?.stay.kinds.includes("hotel"))
    return shown ? [{ ...kind, found }] : []
  })
  return (
    <div className="flex flex-col gap-2 px-4 pb-6">
      <Caption>Reading</Caption>
      <Group>
        <Stat title="Searches" value={stats.searches} />
        <Stat title="Claims" value={`${stats.claims} of ${stats.cap}`} />
        <Stat title="Supported" value={stats.supported} />
        <Stat title="Uncertain" value={stats.claims - stats.supported} />
        <Stat title="Passages refused" value={stats.refused} />
        <Stat title="Claims on pages that couldn't be read" value={stats.unreadable} />
      </Group>
      {stats.sections && covers.length > 0 && (
        <>
          <Caption>Claims by section</Caption>
          <Group>
            {VISIT_SECTIONS.filter((s) => covers.includes(s.id)).map((section) => (
              <Stat
                key={section.id}
                title={section.name}
                value={stats.sections?.[section.id] ?? 0}
              />
            ))}
          </Group>
        </>
      )}
      {kinds.length > 0 && (
        <>
          <Caption>Found</Caption>
          <Group>
            {kinds.map((kind) => (
              <Stat key={kind.id} title={kind.name} value={kind.found} />
            ))}
            {Boolean(mission.visit?.diets.length) && stats.hidden !== undefined && (
              <Stat title="Places to eat hidden by the diet rule" value={stats.hidden} />
            )}
          </Group>
        </>
      )}
    </div>
  )
}
