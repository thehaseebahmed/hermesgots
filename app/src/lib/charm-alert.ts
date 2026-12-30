/**
 * The rules the charm's alerts obey, kept pure — the protocol's own bounds, one link's worth of
 * writes, and no radio — so a desktop test can run them. The sender that runs with the app closed is
 * Kotlin's `CharmNotifier`, which draws the same face out of the APK; these are the same rules.
 */
import {
  CHARM_MAX_ACTIONS,
  CharmCode,
  alertFace,
  alertMessage,
  chunkSize,
  faceMessage,
  imageChunks,
  type CharmAlert,
  type CharmAlertAction,
  type CharmAlertFace,
} from "./charm-protocol.ts"
import { CharmRefused, type CharmTransport } from "./charm-sync.ts"

/**
 * The id a charm's bot entry carries: the registry's when the registry holds this bot, since that
 * is the id a push names and the id an alert is matched against, and the bot's own otherwise.
 */
export function charmBotId(profileId: string, registryId?: string): string {
  return registryId ? registryId : profileId
}

/**
 * Minutes since local midnight, which is how an alert says when it was raised: the reader's own
 * clock, so the charm's minute agrees with the one on the phone. The moment is handed in, never
 * read here, so a test builds the same frame every time.
 */
export function minuteOfDay(now: Date): number {
  return now.getHours() * 60 + now.getMinutes()
}

/**
 * The buttons an alert carries, from a notice's own: at most two, each with the label the tray
 * draws and an id a press answers by. A notice's button has no id of its own — the plugin sends a
 * label and a link (`actions_wire` in `plugin/notice.py`) — so the id is the button's place in that
 * list, which is the id the tray's own press carries too (`answerIntent`'s index on the phone).
 */
export function charmButtons(actions: readonly { label: string }[]): CharmAlertAction[] {
  return actions
    .slice(0, CHARM_MAX_ACTIONS)
    .map((action, at) => ({ id: String(at), label: action.label }))
}

/**
 * The size the card draws its face at: the glass's own, so the picture sent is the picture shown
 * rather than a larger one the charm would scale down. `CharmWire.FACE_PX` is the Kotlin copy.
 */
export const CHARM_FACE_PX = 84

/**
 * One moment, face and all: the alert, then — only where the answer's `needImage` says the charm
 * lacks that crc — the face it announced and the picture's bytes.
 *
 * The face rides the alert's own field, so it is measured and hashed once: the alert names the
 * length and crc, and a face the charm already holds costs the link nothing but that answer. A face
 * the phone does not have is not a failure: the card falls back to its accent, which the alert
 * carried too.
 */
export async function raiseAlert(link: CharmTransport, alert: CharmAlert): Promise<void> {
  const announced = alertFace(alert.face)
  const answer = await link.control(alertMessage(alert, announced))
  if (answer.code !== CharmCode.Ok) throw new CharmRefused(answer.code)
  if (!alert.face || announced.length === 0 || !answer.needImage) return
  await sendFace(link, alert.face, announced)
}

/**
 * The picture itself: `Face` with the length and crc the alert already named, then the bytes as
 * `[offset u32][bytes]` writes in order. The charm writes `/img/<crc>.jpg` once the last one is in
 * and the crc matches, which is the file the card decodes.
 */
export async function sendFace(
  link: CharmTransport,
  face: Uint8Array,
  announced: CharmAlertFace = alertFace(face),
): Promise<void> {
  const said = await link.control(faceMessage(announced.length, announced.crc))
  if (said.code !== CharmCode.Ok) throw new CharmRefused(said.code)
  // The charm already holds that crc: the file is there, and nothing else is owed.
  if (!said.needImage) return
  for (const chunk of imageChunks(face, chunkSize(link.mtu))) await link.data(chunk)
}
