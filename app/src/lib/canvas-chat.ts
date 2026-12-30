import { useLiveQuery } from "dexie-react-hooks"

import { getSettings, saveSettings } from "@/lib/db"

/**
 * Whether a canvas's chat lane is folded away at a display's width, and the press that folds it: this
 * device's alone, as the sidebar's collapse is (`lib/sidebar.ts`), because which panes a reader keeps
 * open is how they are reading rather than a fact about the account.
 */
export function useCanvasChatHidden(): [boolean, () => void] {
  const hidden = useLiveQuery(async () => (await getSettings()).canvasChatHidden, []) ?? false
  return [hidden, () => void saveSettings({ canvasChatHidden: !hidden })]
}
