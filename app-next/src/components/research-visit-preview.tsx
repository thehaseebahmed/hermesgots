/** The saved Visit example rendered by the actual delivered mission page. */
import { cardOf, contentOf, missionOf } from "@/lib/research-plan"
import { BOTS } from "./bots"
import { DeliveredResearchStory } from "./research-delivered-story"
import { VISIT_EXAMPLE } from "./research-visit-example"

export type VisitStart = "visit" | "visit-see" | "visit-eat" | "visit-stay"
const host = missionOf(VISIT_EXAMPLE)!
const mission = cardOf(host, BOTS[0].id, VISIT_EXAMPLE.updated_at)
const content = contentOf(host, VISIT_EXAMPLE.updated_at)
const guide = content.visitGuide!
const images = [guide.cover, ...guide.cards.map((c) => c.image)]
for (const image of images) if (image) image.url = "/visit-example/" + image.url.split("/").at(-1)
for (const src of Object.values(content.src)) delete src.url

export function VisitPreview({ start, onBack }: { start: VisitStart; onBack: () => void }) {
  return (
    <DeliveredResearchStory
      mission={mission}
      content={content}
      mode={{
        visitMode:
          start === "visit-see"
            ? "See"
            : start === "visit-eat"
              ? "Eat"
              : start === "visit-stay"
                ? "Stay"
                : "Overview",
      }}
      onBack={onBack}
    />
  )
}
