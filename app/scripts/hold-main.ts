/**
 * Apart from `component-kit.tsx`, which must load no app module: a test that mocks one does it after
 * importing the kit.
 */
import { db } from "@/lib/db"

/** The bot's Main on this device, as its host's list brings it: its Chat sends into no other. */
export async function holdMain(profileId = "p1") {
  await db.conversations.put({
    id: `main-${profileId}`,
    profileId,
    title: "Main",
    hermesSessionId: "gots-main",
    main: true,
    createdAt: 1,
    updatedAt: 1,
    changedAt: 1,
  })
}
