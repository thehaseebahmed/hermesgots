/**
 * The A2A v1.0 field names, and nothing else: no socket, no store, no run. A protocol change edits
 * this file alone, and a test can read a task without starting a host.
 */

export const TASK_STATE = {
  submitted: "TASK_STATE_SUBMITTED",
  working: "TASK_STATE_WORKING",
  completed: "TASK_STATE_COMPLETED",
  failed: "TASK_STATE_FAILED",
  canceled: "TASK_STATE_CANCELED",
  rejected: "TASK_STATE_REJECTED",
  inputRequired: "TASK_STATE_INPUT_REQUIRED",
} as const

export type TaskState = (typeof TASK_STATE)[keyof typeof TASK_STATE]

export const ERR = {
  parse: -32700,
  invalidRequest: -32600,
  methodNotFound: -32601,
  invalidParams: -32602,
  internal: -32603,
  taskNotFound: -32001,
  taskNotCancelable: -32002,
  unauthorized: -32050,
} as const

export interface WirePart {
  text?: string
  mediaType?: string
  data?: unknown
  file?: { name?: string; uri?: string; bytes?: string; mimeType?: string }
}

export interface WireMessage {
  role?: string
  parts?: WirePart[]
  messageId?: string
  contextId?: string
}

export interface WireTask {
  id: string
  contextId: string
  status: { state: TaskState; timestamp: string; message?: WireMessage }
  artifacts: { artifactId: string; parts: WirePart[] }[]
}

/** The methods this host answers, long name first, the pre-1.0 alias second. */
export const METHOD_TABLE: Record<string, string> = {
  SendMessage: "send",
  "message/send": "send",
  SendStreamingMessage: "stream",
  "message/stream": "stream",
  SubscribeToTask: "subscribe",
  "tasks/subscribe": "subscribe",
  GetTask: "get",
  "tasks/get": "get",
  ListTasks: "list",
  "tasks/list": "list",
  CancelTask: "cancel",
  "tasks/cancel": "cancel",
  CreateTaskPushNotificationConfig: "push_create",
  "tasks/pushNotificationConfig/create": "push_create",
  "tasks/pushNotificationConfig/set": "push_create",
  "tasks/pushNotification/set": "push_create",
  GetTaskPushNotificationConfig: "push_get",
  "tasks/pushNotificationConfig/get": "push_get",
  ListTaskPushNotificationConfigs: "push_list",
  "tasks/pushNotificationConfig/list": "push_list",
  DeleteTaskPushNotificationConfig: "push_delete",
  "tasks/pushNotificationConfig/delete": "push_delete",
}

export function textPart(text: string): WirePart {
  return { text, mediaType: "text/plain" }
}

export function agentMessage(text: string): WireMessage {
  return { role: "ROLE_AGENT", parts: [textPart(text)] }
}

export function userMessage(text: string): WireMessage {
  return { role: "ROLE_USER", parts: [textPart(text)] }
}

export function timestamp(at: number): string {
  return new Date(at).toISOString()
}

export function taskOf(input: {
  id: string
  contextId: string
  state: TaskState
  text: string
  at: number
  /** A completed task carries its answer as an artifact as well as in the status message. */
  artifact: boolean
}): WireTask {
  return {
    id: input.id,
    contextId: input.contextId,
    status: {
      state: input.state,
      timestamp: timestamp(input.at),
      message: agentMessage(input.text),
    },
    artifacts: input.artifact
      ? [{ artifactId: `${input.id}-reply`, parts: [textPart(input.text)] }]
      : [],
  }
}

/** One text for the agent: text parts in order, a data part as its JSON, a file part by name. */
export function promptOf(message: WireMessage): string {
  const parts = Array.isArray(message.parts) ? message.parts : []
  const pieces: string[] = []
  for (const part of parts) {
    if (typeof part?.text === "string" && part.text.length > 0) {
      pieces.push(part.text)
      continue
    }
    if (part?.data !== undefined) {
      pieces.push(JSON.stringify(part.data))
      continue
    }
    if (part?.file) {
      const file = part.file
      const where = file.uri ?? (file.name ? `named ${file.name}` : "a file")
      pieces.push(`[file: ${where}${file.mimeType ? `, ${file.mimeType}` : ""}]`)
    }
  }
  return pieces.join("\n\n")
}

export function envelope(id: unknown, result: unknown) {
  return { jsonrpc: "2.0", id: id ?? null, result }
}

export function refusal(id: unknown, code: number, message: string, data?: unknown) {
  return {
    jsonrpc: "2.0",
    id: id ?? null,
    error: { code, message, ...(data === undefined ? {} : { data }) },
  }
}

/** Absent, `1.0` and `1.0.0` are the versions this host answers. */
export function versionAccepted(raw: string | undefined): boolean {
  if (raw === undefined || raw.trim() === "") return true
  const value = raw.trim()
  return value === "1.0" || value === "1.0.0"
}
