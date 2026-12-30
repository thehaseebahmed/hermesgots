/**
 * A room's routes on its Host's plugin (`plugin/rooms.py`, ADR 0117), read into the app's words. A
 * room is the Host's (ADR 0115): its log, its roster and what it waits on are read from here, and its
 * create, rename, send, answers, stop and disband are the Host's own calls. Every write carries an id
 * this app minted, so a retry after a dropped answer is the same message, file or stop.
 */
import { WRITE_TIMEOUT_MS, READ_TIMEOUT_MS } from "@/lib/freshness"
import { pluginCall, pluginUpload, PluginRefused, type HostConnection } from "@/lib/plugin-info"
import type { RoomAttachment, RoomEvent, RoomKind, RoomMember } from "@/lib/room-log"

const root = (roomId: string) => `/rooms/${encodeURIComponent(roomId)}`
const writeSignal = () => AbortSignal.timeout(WRITE_TIMEOUT_MS)

type Raw = Record<string, unknown>
const text = (raw: Raw, key: string) =>
  typeof raw[key] === "string" ? (raw[key] as string) : undefined
const objects = (value: unknown): Raw[] =>
  Array.isArray(value)
    ? value.filter((one): one is Raw => Boolean(one) && typeof one === "object")
    : []

export function memberOf(raw: Raw): RoomMember {
  return {
    ...(text(raw, "memberId") ? { memberId: text(raw, "memberId") } : {}),
    ...(text(raw, "profile") ? { profile: text(raw, "profile") } : {}),
    ...(text(raw, "handle") ? { handle: text(raw, "handle") } : {}),
    ...(text(raw, "displayName") ? { displayName: text(raw, "displayName") } : {}),
  }
}

const KINDS: readonly RoomKind[] = ["image", "pdf", "file"]

/** One file a message carries, or nothing where it names no file a screen could draw. */
export function attachmentOf(raw: Raw): RoomAttachment | undefined {
  const { attachmentId, name, size } = raw
  if (typeof attachmentId !== "string" || !attachmentId) return undefined
  if (typeof name !== "string" || !name) return undefined
  if (typeof size !== "number" || !Number.isFinite(size) || size <= 0) return undefined
  return {
    attachmentId,
    kind: KINDS.find((one) => one === raw.kind) ?? "file",
    name,
    size,
    mime: text(raw, "mime") || "application/octet-stream",
  }
}

/** One row of the log, or nothing where it has no sequence or kind to be placed by. */
export function eventOf(raw: Raw): RoomEvent | undefined {
  if (typeof raw.seq !== "number" || typeof raw.kind !== "string" || !raw.kind) return undefined
  const files = objects(raw.attachments).flatMap((one) => attachmentOf(one) ?? [])
  const keep = (key: string) => (text(raw, key) !== undefined ? { [key]: text(raw, key) } : {})
  return {
    seq: raw.seq,
    eventId: text(raw, "eventId") ?? String(raw.seq),
    kind: raw.kind,
    ...keep("text"),
    ...keep("memberId"),
    ...keep("name"),
    ...keep("status"),
    ...keep("reason"),
    ...keep("error"),
    ...(files.length ? { attachments: files } : {}),
  }
}

/** An approval a member waits on: the Host's coordinates for resolving exactly it. */
export interface RoomApproval {
  kind: "approval"
  memberId: string
  taskId: string
  generation: number
  requestId: string
  command?: string
  description?: string
}

export interface RoomQuestion {
  id: string
  question: string
  choices?: string[]
  multiSelect?: boolean
}

/** A question a member waits on (only where the host advertises `rooms_questions`). */
export interface RoomAsked {
  kind: "question"
  memberId: string
  questionId: string
  questions: RoomQuestion[]
}

export type RoomAsk = RoomApproval | RoomAsked

/** One read of a room: the log's delta, who the Host has at work, and what the room takes. */
export interface RoomRead {
  room: { id: string; name: string; members: RoomMember[] }
  events: RoomEvent[]
  cursor: number
  latestSeq: number
  hasMore: boolean
  working: boolean
  activity: { memberId: string; status: string }[]
  waiting: RoomAsk[]
  canStop: boolean
  canSend: boolean
}

function approvalOf(raw: Raw): RoomApproval | undefined {
  const memberId = text(raw, "memberId")
  const taskId = text(raw, "taskId")
  const requestId = text(raw, "requestId")
  const { generation } = raw
  if (!memberId || !taskId || !requestId) return undefined
  if (typeof generation !== "number" || !Number.isInteger(generation) || generation < 0)
    return undefined
  return {
    kind: "approval",
    memberId,
    taskId,
    generation,
    requestId,
    ...(text(raw, "command") ? { command: text(raw, "command") } : {}),
    ...(text(raw, "description") ? { description: text(raw, "description") } : {}),
  }
}

function askedOf(raw: Raw): RoomAsked | undefined {
  const memberId = text(raw, "memberId")
  const questionId = text(raw, "questionId")
  if (!memberId || !questionId) return undefined
  const questions: RoomQuestion[] = []
  for (const one of objects(raw.questions)) {
    const id = text(one, "id")
    const question = text(one, "question")
    if (!id || !question) continue
    const choices = (Array.isArray(one.choices) ? one.choices : []).filter(
      (choice): choice is string => typeof choice === "string" && Boolean(choice),
    )
    questions.push({
      id,
      question,
      ...(choices.length ? { choices, multiSelect: one.multiSelect === true } : {}),
    })
  }
  return questions.length ? { kind: "question", memberId, questionId, questions } : undefined
}

export function readOf(body: unknown): RoomRead {
  const held = (body ?? {}) as Raw
  const room = (held.room ?? {}) as Raw
  const count = (key: string) => (typeof held[key] === "number" ? (held[key] as number) : 0)
  return {
    room: {
      id: text(room, "id") ?? "",
      name: text(room, "name") ?? "",
      members: objects(room.members).map(memberOf),
    },
    events: objects(held.events).flatMap((one) => eventOf(one) ?? []),
    cursor: count("cursor"),
    latestSeq: count("latestSeq"),
    hasMore: Boolean(held.hasMore),
    working: held.working === true,
    activity: objects(held.activity).flatMap((one) =>
      typeof one.memberId === "string" && typeof one.status === "string"
        ? [{ memberId: one.memberId, status: one.status }]
        : [],
    ),
    waiting: objects(held.waiting).flatMap(
      (one) => (one.kind === "approval" ? approvalOf(one) : askedOf(one)) ?? [],
    ),
    canStop: held.canStop === true,
    canSend: held.canSend === true,
  }
}

/** One page of a room from `since`, the newest sequence this device drew. */
export async function readRoom(
  host: HostConnection,
  roomId: string,
  since?: number,
  signal?: AbortSignal,
): Promise<RoomRead> {
  const query = since ? `?since=${since}` : ""
  return readOf(
    await pluginCall(host, `${root(roomId)}${query}`, {
      signal: signal ?? AbortSignal.timeout(READ_TIMEOUT_MS),
    }),
  )
}

/** One message into the room, under the id this device minted; the Host's own row back. */
export async function sendToRoom(
  host: HostConnection,
  roomId: string,
  eventId: string,
  words: string,
  attachments: RoomAttachment[] = [],
): Promise<RoomEvent | undefined> {
  const answer = await pluginCall<{ event?: unknown }>(host, `${root(roomId)}/send`, {
    body: { event_id: eventId, text: words, ...(attachments.length ? { attachments } : {}) },
    signal: writeSignal(),
  })
  return answer.event && typeof answer.event === "object" ? eventOf(answer.event as Raw) : undefined
}

/** One file into the room's store under the upload id the caller minted; its manifest back. */
export async function uploadToRoom(
  host: HostConnection,
  roomId: string,
  file: Blob & { name: string },
  uploadId: string,
): Promise<RoomAttachment> {
  const query = new URLSearchParams({ upload_id: uploadId, name: file.name })
  const answer = await pluginUpload<{ attachment?: unknown }>(
    host,
    `${root(roomId)}/attachment?${query.toString()}`,
    file,
    writeSignal(),
  )
  const drawn =
    answer.attachment && typeof answer.attachment === "object"
      ? attachmentOf(answer.attachment as Raw)
      : undefined
  if (!drawn) throw new PluginRefused("The host answered without the room’s file.", 502)
  return drawn
}

/** The signed address one of a room's files is drawn through (ADR 0119). */
export async function roomFileUrl(
  host: HostConnection,
  roomId: string,
  eventId: string,
  attachmentId: string,
): Promise<{ url: string; expires?: number }> {
  const answer = await pluginCall<{ url?: unknown; expires?: unknown }>(
    host,
    `${root(roomId)}/attachment/url`,
    { body: { event_id: eventId, attachment_id: attachmentId }, signal: writeSignal() },
  )
  if (typeof answer.url !== "string" || !answer.url)
    throw new PluginRefused("The host answered without an address for the file.", 502)
  const expires = Number(answer.expires)
  return { url: answer.url, ...(expires > 0 ? { expires } : {}) }
}

/** The approval a member waits on, answered Once or Deny: the Host's approve takes nothing else. */
export async function approveInRoom(
  host: HostConnection,
  roomId: string,
  approval: RoomApproval,
  choice: "once" | "deny",
) {
  await pluginCall(host, `${root(roomId)}/approve`, {
    body: {
      member_id: approval.memberId,
      task_id: approval.taskId,
      execution_generation: approval.generation,
      request_id: approval.requestId,
      choice,
    },
    signal: writeSignal(),
  })
}

/** A member's question answered, keyed by question id. */
export async function answerInRoom(
  host: HostConnection,
  roomId: string,
  asked: RoomAsked,
  answers: Record<string, string | string[]>,
) {
  await pluginCall(host, `${root(roomId)}/answer`, {
    body: { member_id: asked.memberId, question_id: asked.questionId, answers },
    signal: writeSignal(),
  })
}

/** The room's round stopped (`groups.stop`); the log says so in the Host's words. */
export async function stopRoom(host: HostConnection, roomId: string, cancelId: string) {
  await pluginCall(host, `${root(roomId)}/stop`, {
    body: { cancel_id: cancelId },
    signal: writeSignal(),
  })
}

/** A room's record as a write answers it: the same entry the chat list projects (ADR 0123). */
export interface RoomRecord {
  at: number
  deleted?: true
  value?: {
    title?: string
    createdAt?: number
    updatedAt?: number
    room?: { id: string; members: RoomMember[] }
  }
  /** The profiles a create added to the making profile's roster, said once (`widen`). */
  seated?: string[]
}

export function recordOf(raw: Raw): RoomRecord {
  if (typeof raw.at !== "number")
    throw new PluginRefused("The host answered without the room’s record.", 502)
  if (raw.deleted === true) return { at: raw.at, deleted: true }
  const held = raw.value && typeof raw.value === "object" ? (raw.value as Raw) : {}
  const room = held.room && typeof held.room === "object" ? (held.room as Raw) : undefined
  return {
    at: raw.at,
    value: {
      ...(typeof held.title === "string" ? { title: held.title } : {}),
      ...(typeof held.createdAt === "number" ? { createdAt: held.createdAt } : {}),
      ...(typeof held.updatedAt === "number" ? { updatedAt: held.updatedAt } : {}),
      ...(room && typeof room.id === "string" && room.id
        ? { room: { id: room.id, members: objects(room.members).map(memberOf) } }
        : {}),
    },
    ...(Array.isArray(raw.seated)
      ? { seated: raw.seated.filter((one): one is string => typeof one === "string" && !!one) }
      : {}),
  }
}

/** A room made on its Host (`groups.create`) under the id this app minted. */
export async function createRoom(
  host: HostConnection,
  roomId: string,
  name: string,
  members: RoomMember[],
): Promise<RoomRecord> {
  return recordOf(
    await pluginCall<Raw>(host, "/rooms", {
      body: { room_id: roomId, name, members },
      signal: writeSignal(),
    }),
  )
}
