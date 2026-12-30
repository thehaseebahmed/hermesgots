import type { ApprovalChoice, Usage } from "../model/runs.ts"

export type PermissionMode = "default" | "plan" | "accept_edits" | "auto"

export type AgentEvent =
  | { type: "session_id"; sessionId: string }
  | { type: "delta"; text: string }
  | { type: "reasoning"; text: string }
  | {
      type: "tool_started"
      toolCallId: string
      tool: string
      argumentsJson: string
      preview?: string
    }
  | {
      type: "tool_batch_started"
      calls: Array<{
        toolCallId: string
        tool: string
        argumentsJson: string
        preview?: string
      }>
    }
  | {
      type: "tool_completed"
      toolCallId: string
      tool: string
      result: string
      error?: boolean
      preview?: string
    }
  | { type: "child_pid"; pid: number }
  | { type: "completed"; output: string; usage?: Usage; sessionId?: string }
  | { type: "failed"; error: string; output?: string; usage?: Usage; sessionId?: string }
  | { type: "cancelled"; output?: string; usage?: Usage; sessionId?: string }

export interface ApprovalPrompt {
  command: string
  description?: string
  choices: ApprovalChoice[]
}

export interface ClarifyQuestionPrompt {
  question: string
  choices: string[]
  multiSelect: boolean
  questionCount?: number
}

export interface TurnRequest {
  profile: string
  sessionId: string
  runId: string
  cwd: string
  additionalDirectories?: string[]
  prompt: string
  resumeSessionId?: string
  mode?: PermissionMode
  model?: string
  /** Appended to the agent's system prompt, such as a workspace's branch and repositories. */
  instructions?: string
}

export interface TurnCallbacks {
  emit(event: AgentEvent): Promise<void>
  requestApproval(prompt: ApprovalPrompt): Promise<ApprovalChoice>
  requestClarify(prompt: ClarifyQuestionPrompt): Promise<string | null>
  isStopping(): boolean
  /** Keeps a plan written in plan mode for the user; returns where it was filed, if anywhere. */
  savePlan?(plan: string): Promise<string | null>
}

export interface AgentModelInfo {
  id: string
  displayName: string
  resolvedModel?: string
  isDefault?: boolean
}

export interface AgentTurnHandle {
  done: Promise<void>
  stop(): Promise<void>
  steer?(text: string): Promise<boolean>
}

/**
 * What a helper (a subagent the agent set to work) did, keyed by the tool call that started it.
 * A helper can outlive the turn that started it (a background agent), so these reach the host on a
 * channel of their own rather than through a turn's callbacks.
 */
export type HelperEvent =
  | {
      type: "started"
      toolCallId: string
      goal: string
      prompt: string
      model?: string
      background?: boolean
    }
  | { type: "backgrounded"; toolCallId: string }
  | { type: "text"; toolCallId: string; text: string }
  | {
      type: "tool_started"
      toolCallId: string
      callId: string
      tool: string
      argumentsJson: string
    }
  | { type: "tool_completed"; toolCallId: string; callId: string; result: string; error: boolean }
  | { type: "progress"; toolCallId: string; toolCalls: number }
  | {
      type: "ended"
      toolCallId: string
      status: "completed" | "failed" | "stopped"
      result?: string
      toolCalls?: number
    }

/** Where an agent sends its helpers' events: the chat (profile and session) that started them. */
export type HelperSink = (profile: string, sessionId: string, event: HelperEvent) => void

/**
 * Opens a run for a turn the agent started by itself, as it does when a background job ends. The
 * notice is the row that turn starts from. Undefined while another turn holds the chat.
 */
export type OwnTurnOpener = (
  profile: string,
  sessionId: string,
  notice: string,
) => Promise<
  | {
      callbacks: TurnCallbacks
      attach(handle: AgentTurnHandle): void
      /** The chat's mode now, which the user may have changed since the agent's last turn. */
      mode?: PermissionMode
    }
  | undefined
>

/** A shell command or the like the agent left running; a background helper is a helper instead. */
export interface AgentJob {
  id: string
  description: string
}

/** The tail of a running background job's output, as Claude Code keeps it. */
export interface AgentJobOutput {
  output: string
  totalBytes: number
  truncated: boolean
}

/**
 * Where an agent sends the whole list of a chat's jobs each time it changes. `lost` marks a list
 * emptied by the agent's own end, neither by the jobs' nor by the user's Stop.
 */
export type JobSink = (profile: string, sessionId: string, jobs: AgentJob[], lost: boolean) => void

export interface Agent {
  readonly kind: "claude" | "codex" | "fake"
  startTurn(request: TurnRequest, callbacks: TurnCallbacks): AgentTurnHandle
  listModels?(): Promise<AgentModelInfo[]>
  /** Takes the host's helper channel; an agent that starts no helpers needs none. */
  setHelperSink?(sink: HelperSink): void
  /** Takes the host's job channel; an agent that leaves nothing running needs none. */
  setJobSink?(sink: JobSink): void
  /** Reads the tail of a running background job's output; undefined when the job is gone. */
  readJobOutput?(
    profile: string,
    sessionId: string,
    jobId: string,
  ): Promise<AgentJobOutput | undefined>
  /** Takes the host's way to open such a run; an agent that never starts a turn itself needs none. */
  setOwnTurnOpener?(open: OwnTurnOpener): void
  /** Ends what the agent keeps for a chat the user closed, its background jobs with it. */
  endChat?(profile: string, sessionId: string): void
  shutdown(): Promise<void>
}
