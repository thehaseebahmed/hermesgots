import { useLiveQuery } from "dexie-react-hooks"
import { useEffect } from "react"

import { developerShown } from "@/lib/developer-settings"
import { getSettings } from "@/lib/device-settings"
import { setUpdateDeveloper } from "@/lib/updates"

/**
 * Mirrors Developer settings to the native updater, so the Dev channel is active only while the
 * switch is on. Off, the updater follows Stable even when a Dev channel is stored, and the page
 * opens on the stored choice again when Developer settings turns on.
 */
export function useUpdatesMirror() {
  const developer = useLiveQuery(async () => developerShown(await getSettings()), [])
  useEffect(() => {
    if (developer === undefined) return
    void setUpdateDeveloper(developer).catch((error: unknown) =>
      console.debug("[gots] mirroring Developer settings to the updater", error),
    )
  }, [developer])
}
