/** The words a prompt's answer is sent and remembered by. */
import type { ApprovalAnswer } from "@/components/docked-cards"

/** Hermes's names for an approval's answers, and the card's. */
export const HOST: Record<ApprovalAnswer, string> = {
  no: "deny",
  once: "once",
  chat: "session",
  always: "always",
}

/** The line each answer leaves in the log, in the canvas's words. */
export const APPROVAL_SAID: Record<ApprovalAnswer, string> = {
  no: "You didn’t allow it",
  once: "You allowed it once",
  chat: "You allowed it for this chat",
  always: "You always allow this command",
}

/** "Lint, Tests and Build". */
export function listed(picks: string[]): string {
  if (picks.length < 2) return picks[0] ?? ""
  return `${picks.slice(0, -1).join(", ")} and ${picks.at(-1)}`
}

/** What a question's answer leaves in the log. */
export const pickedLine = (picks: string[]) =>
  picks.length ? `You picked ${listed(picks)}` : "You skipped this one"
