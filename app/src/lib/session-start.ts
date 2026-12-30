import type { Conversation } from "@/lib/db"

/**
 * The project folder paths a Code session was started in, carried on its workspace call.
 *
 * Every call carries it, not only the first: the host answers from the session's own record once it
 * has one, and ignores the list, while a host that lost that record has nothing but this copy to
 * rebuild the set from — without it, the next call would fall back to every repository of the
 * project and quietly widen a session the reader had narrowed. Import-free but for the type, so
 * `scripts/test-session-start.mjs` runs it as a pure rule.
 */
export function startReposOf(
  conversation: Pick<Conversation, "startRepos" | "worktree">,
): string[] | undefined {
  return conversation.startRepos
}
