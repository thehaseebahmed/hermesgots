import { getStore } from "@netlify/blobs"

import { createFcm } from "../lib/fcm.ts"
import { requireUser } from "../lib/identity.ts"
import { handleRegistry, resolveDeviceSession, type Caller, type Inbox } from "../lib/registry.ts"

/** The inbox lives in the account's vault document, which the app keeps; it's public by design. */
async function inbox(userId: string): Promise<Inbox | undefined> {
  const sync = getStore({ name: "gots-sync", consistency: "strong" })
  const vault = (await sync.get(`${userId}/vault`, { type: "json" })) as {
    inbox?: Inbox
  } | null
  const value = vault?.inbox
  return value && typeof value.keyId === "string" && typeof value.publicKey === "string"
    ? { keyId: value.keyId, publicKey: value.publicKey }
    : undefined
}

export default async (req: Request) => {
  const authorization = req.headers.get("authorization") ?? ""
  const token = /^Bearer\s+(mh_\S+)$/i.exec(authorization)?.[1]
  const deviceToken = /^Bearer\s+(md_\S+)$/i.exec(authorization)?.[1]
  const store = getStore({ name: "gots-registry", consistency: "strong" })
  let caller: Caller = null
  if (token) caller = { kind: "host", token }
  else if (deviceToken) {
    const device = await resolveDeviceSession(store, deviceToken)
    if (!device) return Response.json({ error: "Sign in first" }, { status: 401 })
    caller = { kind: "device", ...device }
  } else {
    const user = await requireUser(req)
    if (user instanceof Response) return user
    caller = {
      kind: "user",
      userId: user.id,
      ...(user.provider ? { provider: user.provider } : {}),
      ...(user.pictureUrl ? { pictureUrl: user.pictureUrl } : {}),
    }
  }
  const site = process.env.URL ?? new URL(req.url).origin
  return handleRegistry(req, {
    store,
    caller,
    inbox,
    fcm: createFcm(process.env.FIREBASE_SERVICE_ACCOUNT),
    // The Android app's WebView runs on https://localhost.
    origins: [new URL(site).origin, "https://localhost"],
  })
}
