/**
 * A bot's brain, on its profile: the model it thinks with and what it falls back on. Both are the
 * host's own settings — the same two rows `General` holds — surfaced where a reader looks for what
 * the bot is, so the pick is the app's one model picker and the write is the same write.
 *
 * The fallback is one row over a chain of two: the row says the first of it, and picking one replaces
 * that first rather than adding another, since a card on a profile is not the place to order a list.
 */
import { useState } from "react"

import type { Profile } from "@/lib/db"
import { useFallbackModels } from "@/lib/fallbacks"
import { botModel, fullModel, setDefaultModel, useModelInfo } from "@/lib/model-info"

import { Caption, Group, ModelPick, ValueRow } from "@/components/settings-chrome"

export function ProfileBrain({ profile }: { profile: Profile }) {
  const info = useModelInfo(profile)
  const own = botModel(profile, info)
  const { list, saving, save } = useFallbackModels(profile)
  const [pick, setPick] = useState<"model" | "fallback">()
  const first = list[0]

  return (
    <>
      <Caption>Models</Caption>
      <Group>
        <ValueRow
          title="Model"
          value={own ? fullModel(own) : ""}
          onClick={() => setPick("model")}
          data-setting="brain-model"
        />
        <ValueRow
          title="Fallback model"
          value={first ? fullModel(first) : "Not set"}
          muted={!first}
          onClick={() => setPick("fallback")}
          busy={saving}
          data-setting="brain-fallback"
        />
      </Group>

      <ModelPick
        open={pick === "model"}
        title="Model"
        profile={profile}
        choice={own}
        fallback={{ label: "Current Model", model: info?.model, provider: info?.provider }}
        onPick={(next) => void setDefaultModel(profile, next)}
        onClose={() => setPick(undefined)}
      />
      <ModelPick
        open={pick === "fallback"}
        title="Fallback model"
        profile={profile}
        choice={first}
        fallback={{ label: "None" }}
        onPick={(next) => {
          if (next) void save([next, ...list.slice(1)])
          else if (list.length) void save(list.slice(1))
        }}
        onClose={() => setPick(undefined)}
      />
    </>
  )
}
