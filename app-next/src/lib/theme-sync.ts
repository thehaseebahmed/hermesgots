/**
 * The appearance document: theme, Research references and Canvas's layout, each on its own change
 * clock.
 * Merge with the host, writing newer local records and adopting newer remote records.
 */
import { adoptCanvasLayout, canvasLayoutDoc } from "./canvas-layout.ts"
import type { DocTransport } from "./doc-transport.ts"
import { plaintextCodec, syncDocument } from "./sync-engine.ts"
import { THEME_DOCUMENT, THEME_RECORD, adoptTheme, themeDoc } from "./theme.ts"

import {
  RESEARCH_REFERENCES_RECORD,
  adoptResearchReferences,
  readResearchReferences,
} from "./research-references.ts"

export async function syncThemeDocument(transport: DocTransport): Promise<void> {
  await syncDocument<unknown>(
    transport,
    plaintextCodec,
    THEME_DOCUMENT,
    async () => {
      const references = readResearchReferences()
      return {
        ...themeDoc(),
        ...(references ? { [RESEARCH_REFERENCES_RECORD]: references } : {}),
        ...canvasLayoutDoc(),
      }
    },
    async (pull) => {
      for (const [id, entry] of pull) {
        if (id === THEME_RECORD) adoptTheme(entry)
        if (id === RESEARCH_REFERENCES_RECORD) adoptResearchReferences(entry)
        adoptCanvasLayout(id, entry)
      }
    },
  )
}
