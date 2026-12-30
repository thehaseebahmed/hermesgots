/** The stored Verify examples rendered by the actual delivered mission page. */
import { cardOf, contentOf, missionOf } from "@/lib/research-plan"
import { BOTS } from "./bots"
import { CONTENT } from "./research-data"
import { DeliveredResearchStory } from "./research-delivered-story"

export type VerifyStart = "verify" | "verify-evidence" | "verify-sources" | "verify-unchecked"

const seed = CONTENT.r3!
const date = Date.UTC(2026, 11, 10, 12)
const title = "Does dark mode save battery on phones?"
const raw = {
  id: "verify-sample",
  type: "verify",
  input: title,
  title,
  restatement:
    "Dark mode reduces battery use on phones, across display types and typical brightness levels.",
  stage: "delivered",
  strictness: "reputable",
  terms: ["typical brightness", "display types"],
  created_at: date,
  updated_at: date,
  revisions: [{ number: 1, reason: "first", at: date }],
  formats: ["verdict"],
  parts: [
    { id: "p1", text: "Dark mode can save battery on OLED screens." },
    { id: "p2", text: "The savings are substantial at typical indoor brightness." },
    { id: "p3", text: "Dark mode also saves battery on LCD screens." },
  ],
  ledger: {
    sources: Object.entries(seed.src).map(([id, s]) => ({
      id,
      title: s.t,
      url: `https://${s.site}`,
      kind: s.kind,
    })),
    claims: [
      {
        id: "c1",
        text: seed.cl.c1![0],
        source: "s1",
        snippet: seed.src.s1!.quote,
        confidence: "supported",
        part: "p1",
        stance: "supports",
        lane: "for",
      },
      {
        id: "c2",
        text: seed.cl.c2![0],
        source: "s1",
        confidence: "supported",
        part: "p2",
        stance: "refutes",
        lane: "against",
      },
      {
        id: "c3",
        text: seed.cl.c3![0],
        source: "s3",
        snippet: seed.src.s3!.quote,
        confidence: "supported",
        part: "p1",
        stance: "supports",
        lane: "for",
      },
      {
        id: "c4",
        text: seed.cl.c4![0],
        source: "s3",
        confidence: "supported",
        part: "p3",
        stance: "refutes",
        lane: "against",
      },
      {
        id: "c5",
        text: seed.cl.c5![0],
        source: "s2",
        snippet: seed.src.s2!.quote,
        confidence: "supported",
        part: "p1",
        stance: "context",
        lane: "against",
      },
      {
        id: "c6",
        text: "A phone owner reported no savings on their LCD phone.",
        source: "s4",
        snippet: seed.src.s4!.quote,
        confidence: "uncertain",
        part: "p3",
        stance: "refutes",
        lane: "against",
      },
    ],
  },
  searches: {
    for: ["OLED dark mode battery power study", "OLED black pixel power consumption"],
    against: [
      "dark mode battery low brightness measurements",
      "LCD display dark mode power consumption",
    ],
  },
  outputs: {
    verdict: {
      verdict: {
        label: "partly_supported",
        why: "Two or more independent sources back 1 of 3 parts, but not the rest.",
        sources: 2,
        leads: 1,
        parts: [
          {
            part: "p1",
            stance: "supported",
            direction: null,
            supporting: 2,
            refuting: 0,
            for: ["c1", "c3"],
            against: [],
          },
          {
            part: "p2",
            stance: "thin",
            direction: "refutes",
            supporting: 0,
            refuting: 1,
            for: [],
            against: ["c2"],
          },
          {
            part: "p3",
            stance: "thin",
            direction: "refutes",
            supporting: 0,
            refuting: 1,
            for: [],
            against: ["c4"],
          },
        ],
      },
      checked_at: date,
      tags: [
        { claim: "c1", part: "p1", stance: "supports" },
        { claim: "c2", part: "p2", stance: "refutes" },
        { claim: "c3", part: "p1", stance: "supports" },
        { claim: "c4", part: "p3", stance: "refutes" },
        { claim: "c5", part: "p1", stance: "context" },
        { claim: "c6", part: "p3", stance: "refutes" },
      ],
      change: [
        [
          {
            text: "Independent controlled tests at normal brightness and on LCD phones would help settle the two remaining parts.",
            cites: ["c2", "c4"],
          },
        ],
      ],
    },
  },
}

function sample(unchecked = false) {
  const mock = unchecked
    ? {
        ...raw,
        title: "Does dark mode save battery on LCD phones?",
        input: "Does dark mode save battery on LCD phones?",
        restatement: "Dark mode reduces battery use on LCD phones.",
        parts: [raw.parts[2]!],
        ledger: { sources: [raw.ledger.sources[3]!], claims: [raw.ledger.claims[5]!] },
        searches: {
          for: ["LCD dark theme power measurements"],
          against: ["LCD dark theme battery logs"],
        },
        outputs: {
          verdict: {
            verdict: {
              label: "cant_tell",
              why: "Evidence was found, but none of it could be checked.",
              sources: 0,
              leads: 1,
              parts: [
                {
                  part: "p3",
                  stance: "cant_tell",
                  direction: null,
                  supporting: 0,
                  refuting: 0,
                  for: [],
                  against: [],
                },
              ],
            },
            checked_at: date,
            tags: [raw.outputs.verdict.tags[5]!],
            change: [],
          },
        },
      }
    : raw
  const mission = missionOf(mock)!
  const content = contentOf(mission, date)
  // These are illustrative ledger entries, not a checked live source URL.
  for (const source of Object.values(content.src)) delete source.url
  return { mission, content }
}

export function VerifyPreview({ start, onBack }: { start: VerifyStart; onBack: () => void }) {
  const { mission, content } = sample(start === "verify-unchecked")
  return (
    <DeliveredResearchStory
      mission={cardOf(mission, BOTS[0].id, date)}
      content={content}
      mode={{
        verifyWorkspace: true,
        verifyMode:
          start === "verify-evidence"
            ? "Evidence"
            : start === "verify-sources"
              ? "Sources"
              : "Verdict",
      }}
      onBack={onBack}
    />
  )
}
