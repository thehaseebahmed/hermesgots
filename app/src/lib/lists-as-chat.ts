type Listable = { projectId?: string; room?: unknown; canvasId?: string; routine?: boolean }

/**
 * Whether a bot lists a row among its own chats. A project session is Code's, a canvas is its own
 * screen's, a room is its own row — drawn by the chat list, never as one of a bot's chats (ADR 0115)
 * — and a routine's run is the routines section's, never a chat's (ADR 0210).
 */
export function listsAsChat(
  chat: Pick<Listable, "projectId" | "room" | "canvasId" | "routine">,
): boolean {
  return !chat.projectId && !chat.room && !chat.canvasId && !chat.routine
}
