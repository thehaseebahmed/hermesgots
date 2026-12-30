import { randomUUID } from "node:crypto"
import { writeFileSync } from "node:fs"
import path from "node:path"
import type {
  Options,
  PermissionResult,
  PermissionUpdate,
  Query,
  SDKMessage,
  SDKUserMessage,
} from "@anthropic-ai/claude-agent-sdk"

export interface RecordedClaudeCall {
  resume?: string
  permissionMode?: string
  cwd?: string
  model?: string
  executablePath?: string
  settingSources?: string[]
  includePartialMessages?: boolean
  persistSession?: boolean
  env?: Record<string, string | undefined>
}

export interface RecordedPermissionResponse {
  toolName: string
  result: PermissionResult | null
}

export interface FakeClaudeOptions {
  forceInitPermissionMode?: string
  oversizedBytes?: number
  slowDelayMs?: number
  autoModeRefusal?: "downgrade" | "throw"
  /** A live session refuses to change its model. */
  refuseModel?: string
  /** How long a `job-*` prompt's background command runs. */
  jobMs?: number
  /** How long its follow-up is quiet before its first word, then how long its words take. */
  followUpQuietMs?: number
  followUpMs?: number
  /** How long a `helper-background` prompt's helper runs on after its turn. */
  helperMs?: number
}

export const JOB_STARTED = "Started it, I'll report when it's done."
export const JOB_FOLLOW_UP = "The job finished."
/** The turn Claude Code starts by itself when a background command ends, by the prompt that ran it. */
const FOLLOW_UP_OF = new Map([
  ["job-text", "\0follow-up-text"],
  ["job-tool", "\0follow-up-tool"],
])

export const BASH_SUGGESTIONS: PermissionUpdate[] = [
  {
    type: "addRules",
    rules: [{ toolName: "Bash", ruleContent: "echo ok *" }],
    behavior: "allow",
    destination: "localSettings",
  },
  {
    type: "addDirectories",
    directories: ["/tmp/work"],
    destination: "session",
  },
]

export const THREE_QUESTIONS = [
  {
    question: "What is your favorite color?",
    header: "Color",
    options: [
      { label: "Red", description: "Warm color" },
      { label: "Blue", description: "Cool color" },
    ],
    multiSelect: false,
  },
  {
    question: "What is your favorite season?",
    header: "Season",
    options: [
      { label: "Summer", description: "Warm season" },
      { label: "Winter", description: "Cold season" },
    ],
    multiSelect: false,
  },
  {
    question: "Which traits matter most?",
    header: "Traits",
    options: [
      { label: "Fast", description: "Low latency" },
      { label: "Safe", description: "Careful checks" },
      { label: "Small", description: "Compact footprint" },
    ],
    multiSelect: true,
  },
]

function userTextOf(msg: SDKUserMessage): string {
  const content = msg.message?.content
  if (typeof content === "string") return content
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (part && typeof part === "object" && "text" in part && typeof part.text === "string") {
          return part.text
        }
        return ""
      })
      .join("")
  }
  return ""
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

class AsyncMessageQueue {
  #items: Array<{ value?: SDKMessage; done?: boolean; error?: unknown }> = []
  #waiters: Array<(item: { value?: SDKMessage; done?: boolean; error?: unknown }) => void> = []
  #ended = false

  push(value: SDKMessage): void {
    if (this.#ended) return
    const waiter = this.#waiters.shift()
    if (waiter) waiter({ value, done: false })
    else this.#items.push({ value, done: false })
  }

  fail(error: unknown): void {
    if (this.#ended) return
    this.#ended = true
    const waiter = this.#waiters.shift()
    if (waiter) waiter({ error })
    else this.#items.push({ error })
  }

  end(): void {
    if (this.#ended) return
    this.#ended = true
    while (this.#waiters.length > 0) {
      this.#waiters.shift()!({ done: true })
    }
    this.#items.push({ done: true })
  }

  async next(): Promise<IteratorResult<SDKMessage, void>> {
    const queued = this.#items.shift()
    const item =
      queued ??
      (await new Promise<{ value?: SDKMessage; done?: boolean; error?: unknown }>((resolve) =>
        this.#waiters.push(resolve),
      ))
    if ("error" in item && item.error !== undefined) throw item.error
    if (item.done) return { value: undefined, done: true }
    return { value: item.value as SDKMessage, done: false }
  }
}

export function createFakeClaudeQuery(fakeOptions: FakeClaudeOptions = {}) {
  const calls: RecordedClaudeCall[] = []
  const permissionResults: RecordedPermissionResponse[] = []
  const sessionMemory = new Map<string, string[]>()
  let activeSessions = 0
  let markFollowUp!: () => void
  const followUpStarted = new Promise<void>((resolve) => {
    markFollowUp = resolve
  })

  const queryFn = (params: {
    prompt: string | AsyncIterable<SDKUserMessage>
    options?: Options
  }): Query => {
    const opts = params.options ?? {}
    const sessionId = opts.resume ?? `claude-sess-${randomUUID()}`
    const memory = sessionMemory.get(sessionId) ?? []
    sessionMemory.set(sessionId, memory)

    const call: RecordedClaudeCall = {
      resume: opts.resume,
      permissionMode: opts.permissionMode,
      cwd: opts.cwd,
      model: opts.model,
      executablePath: opts.pathToClaudeCodeExecutable,
      settingSources: opts.settingSources ? [...opts.settingSources] : undefined,
      includePartialMessages: opts.includePartialMessages,
      persistSession: opts.persistSession,
      env: opts.env ? { ...opts.env } : undefined,
    }
    calls.push(call)

    const out = new AsyncMessageQueue()
    let closed = false
    let interruptWake: (() => void) | undefined
    let interruptedThisTurn = false
    let runningTurn = false
    let ownTurn = false
    let inputDone = false
    const pendingSteers: string[] = []
    const incomingTurns: string[] = []
    const jobOutputs = new Map<
      string,
      { output: string; total_bytes: number; truncated: boolean }
    >()
    const messageIds = new Map<string, string>()
    let wakeInput: (() => void) | undefined
    activeSessions += 1

    const finishSession = () => {
      if (closed) return
      closed = true
      inputDone = true
      activeSessions = Math.max(0, activeSessions - 1)
      interruptWake?.()
      wakeInput?.()
      out.end()
    }

    const emitInit = () => {
      const initMode =
        fakeOptions.autoModeRefusal === "downgrade" && call.permissionMode === "auto"
          ? "default"
          : (fakeOptions.forceInitPermissionMode ?? call.permissionMode ?? "default")
      out.push({
        type: "system",
        subtype: "init",
        cwd: opts.cwd ?? "/tmp",
        session_id: sessionId,
        permissionMode: initMode,
        tools: ["Bash", "AskUserQuestion", "Read", "Write"],
        mcp_servers: [],
        model: opts.model ?? "claude-opus-5-5",
        slash_commands: [],
        apiKeySource: "user",
        claude_code_version: "2.1.346",
        output_style: "default",
        agents: [],
        skills: [],
        plugins: [],
        uuid: randomUUID(),
      } as unknown as SDKMessage)
    }

    const emitTextDelta = (text: string, msgId: string) => {
      out.push({
        type: "stream_event",
        event: {
          type: "content_block_delta",
          index: 0,
          delta: { type: "text_delta", text },
        },
        parent_tool_use_id: null,
        uuid: randomUUID(),
        session_id: sessionId,
        api_message_id: msgId,
      } as unknown as SDKMessage)
    }

    const emitSuccessResult = (
      text: string,
      usage?: Record<string, number>,
      extra: Record<string, unknown> = {},
    ) => {
      out.push({
        type: "result",
        subtype: "success",
        is_error: false,
        duration_ms: 25,
        duration_api_ms: 20,
        num_turns: 1,
        result: text,
        stop_reason: "end_turn",
        total_cost_usd: 0.01,
        session_id: sessionId,
        usage: usage ?? {
          input_tokens: 4,
          cache_creation_input_tokens: 12437,
          cache_read_input_tokens: 30120,
          output_tokens: 19,
        },
        modelUsage: {},
        permission_denials: [],
        uuid: randomUUID(),
        ...extra,
      } as unknown as SDKMessage)
    }

    const emitToolUseAndResult = (
      toolUseId: string,
      toolName: string,
      input: Record<string, unknown>,
      resultText: string,
      isError = false,
    ) => {
      const msgId = `msg_${randomUUID().slice(0, 8)}`
      // Task 1 finding #1: stream_event content_block_start arrives with empty input: {}
      out.push({
        type: "stream_event",
        event: {
          type: "content_block_start",
          index: 1,
          content_block: { type: "tool_use", id: toolUseId, name: toolName, input: {} },
        },
        parent_tool_use_id: null,
        uuid: randomUUID(),
        session_id: sessionId,
        api_message_id: msgId,
      } as unknown as SDKMessage)

      out.push({
        type: "assistant",
        message: {
          id: msgId,
          type: "message",
          role: "assistant",
          model: opts.model ?? "claude-opus-5-5",
          content: [{ type: "tool_use", id: toolUseId, name: toolName, input }],
          stop_reason: null,
          stop_sequence: null,
          usage: { input_tokens: 2, output_tokens: 5 },
        },
        parent_tool_use_id: null,
        uuid: randomUUID(),
        session_id: sessionId,
      } as unknown as SDKMessage)

      out.push({
        type: "user",
        message: {
          role: "user",
          content: [
            {
              type: "tool_result",
              tool_use_id: toolUseId,
              content: resultText,
              is_error: isError,
            },
          ],
        },
        parent_tool_use_id: null,
        uuid: randomUUID(),
        session_id: sessionId,
      } as unknown as SDKMessage)
    }

    const runTurn = async (prompt: string) => {
      interruptedThisTurn = false
      const msgId = `msg_${randomUUID().slice(0, 8)}`

      if (prompt === "err-enoent") {
        const err = new Error("spawn claude ENOENT") as NodeJS.ErrnoException
        err.code = "ENOENT"
        out.fail(err)
        finishSession()
        return
      }
      if (prompt === "err-auto-refused" && fakeOptions.autoModeRefusal === "throw") {
        out.fail(new Error("Auto mode is not available for this account."))
        finishSession()
        return
      }
      if (prompt === "err-signed-out") {
        out.push({
          type: "result",
          subtype: "error_during_execution",
          is_error: true,
          duration_ms: 10,
          duration_api_ms: 0,
          num_turns: 0,
          stop_reason: null,
          total_cost_usd: 0,
          session_id: sessionId,
          usage: {
            input_tokens: 0,
            cache_creation_input_tokens: 0,
            cache_read_input_tokens: 0,
            output_tokens: 0,
          },
          modelUsage: {},
          permission_denials: [],
          errors: ["Not logged in · Please run /login"],
          uuid: randomUUID(),
        } as unknown as SDKMessage)
        return
      }
      if (prompt === "err-signed-out-success") {
        out.push({
          type: "result",
          subtype: "success",
          is_error: true,
          duration_ms: 10,
          duration_api_ms: 0,
          num_turns: 0,
          result: "Not logged in · Please run /login",
          stop_reason: null,
          total_cost_usd: 0,
          session_id: sessionId,
          usage: {
            input_tokens: 0,
            cache_creation_input_tokens: 0,
            cache_read_input_tokens: 0,
            output_tokens: 0,
          },
          modelUsage: {},
          permission_denials: [],
          uuid: randomUUID(),
        } as unknown as SDKMessage)
        return
      }
      if (prompt === "err-crash") {
        emitTextDelta("Partial ", msgId)
        out.fail(new Error("Claude Code process exited with code 1"))
        finishSession()
        return
      }
      if (prompt === "err-malformed") {
        out.push("not-an-object" as unknown as SDKMessage)
        return
      }
      if (prompt === "err-oversized") {
        emitTextDelta("x".repeat(fakeOptions.oversizedBytes ?? 5 * 1024 * 1024), msgId)
        return
      }
      if (prompt === "err-oversized-tool-result") {
        emitToolUseAndResult(
          `toolu_${randomUUID().slice(0, 8)}`,
          "Bash",
          { command: "cat huge" },
          "y".repeat(fakeOptions.oversizedBytes ?? 5 * 1024 * 1024),
        )
        emitSuccessResult("done")
        return
      }
      if (prompt === "two-approvals") {
        const canUse = params.options?.canUseTool
        const [r1, r2] = canUse
          ? await Promise.all([
              canUse(
                "Bash",
                { command: "echo one" },
                {
                  signal: new AbortController().signal,
                  toolUseID: `toolu_${randomUUID().slice(0, 8)}`,
                  requestId: randomUUID(),
                },
              ),
              canUse(
                "Bash",
                { command: "echo two" },
                {
                  signal: new AbortController().signal,
                  toolUseID: `toolu_${randomUUID().slice(0, 8)}`,
                  requestId: randomUUID(),
                },
              ),
            ])
          : [null, null]
        permissionResults.push({ toolName: "Bash", result: r1 }, { toolName: "Bash", result: r2 })
        const reply = `${r1?.behavior},${r2?.behavior}`
        emitTextDelta(reply, msgId)
        emitSuccessResult(reply)
        return
      }
      if (prompt === "stream-message-start-dedup") {
        // Real stream_event frames carry message.id on message_start, not api_message_id.
        out.push({
          type: "stream_event",
          event: { type: "message_start", message: { id: msgId } },
          parent_tool_use_id: null,
          uuid: randomUUID(),
          session_id: sessionId,
        } as unknown as SDKMessage)
        out.push({
          type: "stream_event",
          event: {
            type: "content_block_delta",
            index: 0,
            delta: { type: "text_delta", text: "Hello" },
          },
          parent_tool_use_id: null,
          uuid: randomUUID(),
          session_id: sessionId,
        } as unknown as SDKMessage)
        out.push({
          type: "stream_event",
          event: { type: "message_stop" },
          parent_tool_use_id: null,
          uuid: randomUUID(),
          session_id: sessionId,
        } as unknown as SDKMessage)
        out.push({
          type: "assistant",
          message: {
            id: msgId,
            role: "assistant",
            content: [{ type: "text", text: "Hello" }],
          },
          parent_tool_use_id: null,
          uuid: randomUUID(),
          session_id: sessionId,
        } as unknown as SDKMessage)
        emitSuccessResult("Hello")
        return
      }
      if (prompt === "spawn-child") {
        const spawner = params.options?.spawnClaudeCodeProcess
        if (spawner) {
          const child = spawner({
            command: process.execPath,
            args: ["-e", "setTimeout(() => {}, 150)"],
            cwd: params.options?.cwd,
            env: { ...process.env },
            signal: new AbortController().signal,
          })
          await new Promise((resolve) => {
            child.once("exit", () => resolve(undefined))
          })
        }
        emitTextDelta("spawned", msgId)
        emitSuccessResult("spawned")
        return
      }

      if (prompt === "wait-interrupt") {
        emitTextDelta("Working...", msgId)
        await new Promise<void>((resolve) => {
          interruptWake = resolve
          const timer = setTimeout(resolve, 60_000)
          timer.unref()
        })
        interruptWake = undefined
        if (interruptedThisTurn || closed) {
          // Task 1 finding #4: interrupt() makes Claude emit [ede_diagnostic].
          out.push({
            type: "result",
            subtype: "error_during_execution",
            is_error: true,
            duration_ms: 10,
            duration_api_ms: 10,
            num_turns: 1,
            stop_reason: null,
            total_cost_usd: 0.01,
            session_id: sessionId,
            usage: {
              input_tokens: 0,
              cache_creation_input_tokens: 0,
              cache_read_input_tokens: 0,
              output_tokens: 0,
            },
            modelUsage: {},
            permission_denials: [],
            errors: ["[ede_diagnostic] result_type=user last_content_type=n/a stop_reason=null"],
            uuid: randomUUID(),
          } as unknown as SDKMessage)
          return
        }
        emitSuccessResult("Working...")
        return
      }

      if (prompt === "slow-stream") {
        const chunks = ["Part 1. ", "Part 2. ", "Part 3. ", "Part 4."]
        let total = ""
        for (const chunk of chunks) {
          if (interruptedThisTurn || closed) break
          total += chunk
          emitTextDelta(chunk, msgId)
          await sleep(fakeOptions.slowDelayMs ?? 40)
          while (pendingSteers.length > 0) {
            const steerText = pendingSteers.shift()!
            const addon = ` [steered: ${steerText}]`
            total += addon
            emitTextDelta(addon, msgId)
          }
        }
        if (!closed && !interruptedThisTurn) emitSuccessResult(total)
        return
      }

      if (prompt.includes("todo-check")) {
        const toolUseId = `toolu_${randomUUID().slice(0, 8)}`
        emitToolUseAndResult(
          toolUseId,
          "TodoWrite",
          {
            todos: [
              { content: "Read code", status: "completed", activeForm: "Reading code" },
              { content: "Write tests", status: "in_progress", activeForm: "Writing tests" },
              { content: "Ship PR", status: "pending", activeForm: "Shipping PR" },
            ],
          },
          "Todos have been modified successfully.",
        )
        const reply = "Updated task list."
        emitTextDelta(reply, msgId)
        emitSuccessResult(reply)
        return
      }

      if (prompt === "late-steer-queued-turn") {
        emitTextDelta("First half.", msgId)
        out.push({
          type: "result",
          subtype: "success",
          is_error: false,
          duration_ms: 10,
          duration_api_ms: 10,
          num_turns: 1,
          result: "First half.",
          queued_turn_count: 1,
          stop_reason: "end_turn",
          total_cost_usd: 0,
          session_id: sessionId,
          usage: {
            input_tokens: 10,
            cache_creation_input_tokens: 0,
            cache_read_input_tokens: 0,
            output_tokens: 5,
          },
          modelUsage: {},
          permission_denials: [],
          uuid: randomUUID(),
        } as unknown as SDKMessage)
        await new Promise((resolve) => setTimeout(resolve, 30))
        const msgId2 = `msg_${randomUUID().slice(0, 8)}`
        emitTextDelta(" Steered half.", msgId2)
        out.push({
          type: "result",
          subtype: "success",
          is_error: false,
          duration_ms: 10,
          duration_api_ms: 10,
          num_turns: 1,
          result: " Steered half.",
          queued_turn_count: 0,
          stop_reason: "end_turn",
          total_cost_usd: 0,
          session_id: sessionId,
          usage: {
            input_tokens: 5,
            cache_creation_input_tokens: 0,
            cache_read_input_tokens: 0,
            output_tokens: 4,
          },
          modelUsage: {},
          permission_denials: [],
          uuid: randomUUID(),
        } as unknown as SDKMessage)
        return
      }

      // The messages below, and their order, are the ones Claude Code 2.1 sent when recorded.
      const followUp = FOLLOW_UP_OF.get(prompt)
      if (followUp) {
        const toolUseId = `toolu_${randomUUID().slice(0, 8)}`
        const taskId = `b${randomUUID().slice(0, 8)}`
        const system = (subtype: string, extra: Record<string, unknown>) =>
          out.push({
            type: "system",
            subtype,
            uuid: randomUUID(),
            session_id: sessionId,
            ...extra,
          } as unknown as SDKMessage)
        const job = { task_id: taskId, task_type: "local_bash", description: "Long job" }
        const jobOutput = "server ready on :3000\n"
        jobOutputs.set(taskId, {
          output: jobOutput,
          total_bytes: Buffer.byteLength(jobOutput),
          truncated: false,
        })
        system("background_tasks_changed", { tasks: [job] })
        system("task_started", { ...job, tool_use_id: toolUseId, is_backgrounded: true })
        emitToolUseAndResult(
          toolUseId,
          "Bash",
          { command: "sleep 2; echo finished", description: "Long job", run_in_background: true },
          `Command running in background with ID: ${taskId}.`,
        )
        emitTextDelta(JOB_STARTED, msgId)
        emitSuccessResult(JOB_STARTED)
        const timer = setTimeout(() => {
          if (closed) return
          system("task_notification", {
            task_id: taskId,
            tool_use_id: toolUseId,
            status: "completed",
            output_file: "",
            summary: 'Background command "Long job" completed (exit code 0)',
          })
          system("background_tasks_changed", { tasks: [] })
          incomingTurns.push(followUp)
          wakeInput?.()
        }, fakeOptions.jobMs ?? 60)
        timer.unref()
        return
      }
      if ([...FOLLOW_UP_OF.values()].includes(prompt)) {
        emitInit()
        markFollowUp()
        await sleep(fakeOptions.followUpQuietMs ?? 0)
        if (prompt === FOLLOW_UP_OF.get("job-tool")) {
          const input = { command: "touch followed", description: "Follow up" }
          const toolUseId = `toolu_${randomUUID().slice(0, 8)}`
          const decision = opts.canUseTool
            ? await opts.canUseTool("Bash", input, {
                signal: new AbortController().signal,
                toolUseID: toolUseId,
                requestId: `req_${randomUUID().slice(0, 8)}`,
              })
            : null
          permissionResults.push({ toolName: "Bash", result: decision })
          const allowed = decision?.behavior === "allow"
          emitToolUseAndResult(toolUseId, "Bash", input, allowed ? "ok" : "denied", !allowed)
        }
        const half = Math.ceil(JOB_FOLLOW_UP.length / 2)
        emitTextDelta(JOB_FOLLOW_UP.slice(0, half), msgId)
        await sleep(fakeOptions.followUpMs ?? 0)
        emitTextDelta(JOB_FOLLOW_UP.slice(half), msgId)
        emitSuccessResult(JOB_FOLLOW_UP, undefined, {
          origin: { kind: "task-notification", producer: "session-task" },
          queued_turn_count: 0,
        })
        return
      }

      if (prompt === "helper-stop") {
        const parentId = `toolu_${randomUUID().slice(0, 8)}`
        out.push({
          type: "assistant",
          message: {
            id: msgId,
            type: "message",
            role: "assistant",
            model: "claude-opus-5-5",
            content: [
              {
                type: "tool_use",
                id: parentId,
                name: "Agent",
                input: { description: "Read every file", prompt: "Read every file in the repo." },
              },
            ],
            stop_reason: null,
            stop_sequence: null,
            usage: { input_tokens: 2, output_tokens: 5 },
          },
          parent_tool_use_id: null,
          uuid: randomUUID(),
          session_id: sessionId,
        } as unknown as SDKMessage)
        await new Promise<void>((resolve) => {
          interruptWake = resolve
          const timer = setTimeout(resolve, 60_000)
          timer.unref()
        })
        interruptWake = undefined
        // An interrupt leaves the helper's call with an error, then the turn's own.
        out.push({
          type: "user",
          message: {
            role: "user",
            content: [
              {
                type: "tool_result",
                tool_use_id: parentId,
                content: "Interrupted",
                is_error: true,
              },
            ],
          },
          parent_tool_use_id: null,
          uuid: randomUUID(),
          session_id: sessionId,
        } as unknown as SDKMessage)
        out.push({
          type: "result",
          subtype: "error_during_execution",
          is_error: true,
          duration_ms: 10,
          duration_api_ms: 10,
          num_turns: 1,
          stop_reason: null,
          total_cost_usd: 0,
          session_id: sessionId,
          usage: { input_tokens: 0, output_tokens: 0 },
          modelUsage: {},
          permission_denials: [],
          errors: ["[ede_diagnostic] interrupted"],
          uuid: randomUUID(),
        } as unknown as SDKMessage)
        return
      }

      if (prompt === "helper-agent" || prompt === "helper-background") {
        const background = prompt === "helper-background"
        const parentId = `toolu_${randomUUID().slice(0, 8)}`
        const childCallId = `toolu_${randomUUID().slice(0, 8)}`
        const helperMsg = (message: Record<string, unknown>, type: "assistant" | "user") =>
          out.push({
            type,
            message,
            parent_tool_use_id: parentId,
            uuid: randomUUID(),
            session_id: sessionId,
          } as unknown as SDKMessage)
        const task = (subtype: string, extra: Record<string, unknown>) =>
          out.push({
            type: "system",
            subtype,
            task_id: "a1b2c3",
            tool_use_id: parentId,
            uuid: randomUUID(),
            session_id: sessionId,
            ...extra,
          } as unknown as SDKMessage)
        out.push({
          type: "assistant",
          message: {
            id: msgId,
            type: "message",
            role: "assistant",
            model: "claude-opus-5-5",
            content: [
              {
                type: "tool_use",
                id: parentId,
                name: "Agent",
                input: {
                  description: "Find the config loader",
                  prompt: "Find where the config is loaded and report the file.",
                  subagent_type: "Explore",
                  ...(background ? { run_in_background: true } : {}),
                },
              },
            ],
            stop_reason: null,
            stop_sequence: null,
            usage: { input_tokens: 2, output_tokens: 5 },
          },
          parent_tool_use_id: null,
          uuid: randomUUID(),
          session_id: sessionId,
        } as unknown as SDKMessage)
        task("task_started", {
          description: "Find the config loader",
          task_type: "local_agent",
          is_backgrounded: background,
        })
        // A helper's partial stream never reaches the chat's words.
        out.push({
          type: "stream_event",
          event: {
            type: "content_block_delta",
            index: 0,
            delta: { type: "text_delta", text: "LEAK" },
          },
          parent_tool_use_id: parentId,
          uuid: randomUUID(),
          session_id: sessionId,
        } as unknown as SDKMessage)
        helperMsg(
          {
            id: "msg_child1",
            role: "assistant",
            content: [
              { type: "tool_use", id: childCallId, name: "Grep", input: { pattern: "loadConfig" } },
            ],
          },
          "assistant",
        )
        helperMsg(
          {
            role: "user",
            content: [
              { type: "tool_result", tool_use_id: childCallId, content: "src/config.ts:4" },
            ],
          },
          "user",
        )
        task("task_progress", {
          description: "Find the config loader",
          usage: { total_tokens: 100, tool_uses: 1, duration_ms: 10 },
        })
        helperMsg(
          {
            id: "msg_child2",
            role: "assistant",
            content: [{ type: "text", text: "It's loaded in src/config.ts." }],
          },
          "assistant",
        )
        out.push({
          type: "user",
          message: {
            role: "user",
            content: [
              {
                type: "tool_result",
                tool_use_id: parentId,
                content: background
                  ? "Running in the background."
                  : "It's loaded in src/config.ts.",
              },
            ],
          },
          parent_tool_use_id: null,
          uuid: randomUUID(),
          session_id: sessionId,
        } as unknown as SDKMessage)
        if (!background) {
          task("task_notification", {
            status: "completed",
            output_file: "",
            summary: "Found it",
            usage: { total_tokens: 100, tool_uses: 1, duration_ms: 10 },
          })
        }
        const reply = background ? "Started a helper." : "The config loads in src/config.ts."
        emitTextDelta(reply, msgId)
        emitSuccessResult(reply)
        if (background) {
          setTimeout(() => {
            task("task_notification", {
              status: "failed",
              output_file: "",
              summary: "It gave up",
              usage: { total_tokens: 100, tool_uses: 3, duration_ms: 10 },
            })
          }, fakeOptions.helperMs ?? 80)
        }
        return
      }

      if (prompt === "helper-todo") {
        const parentId = `toolu_${randomUUID().slice(0, 8)}`
        const todoId = `toolu_${randomUUID().slice(0, 8)}`
        const taskId = `toolu_${randomUUID().slice(0, 8)}`
        const helperMsg = (message: Record<string, unknown>, type: "assistant" | "user") =>
          out.push({
            type,
            message,
            parent_tool_use_id: parentId,
            uuid: randomUUID(),
            session_id: sessionId,
          } as unknown as SDKMessage)
        const task = (subtype: string, extra: Record<string, unknown>) =>
          out.push({
            type: "system",
            subtype,
            task_id: "b2c3d4",
            tool_use_id: parentId,
            uuid: randomUUID(),
            session_id: sessionId,
            ...extra,
          } as unknown as SDKMessage)
        out.push({
          type: "assistant",
          message: {
            id: msgId,
            type: "message",
            role: "assistant",
            model: "claude-opus-5-5",
            content: [
              {
                type: "tool_use",
                id: parentId,
                name: "Agent",
                input: {
                  description: "Track the work",
                  prompt: "Track the work in a todo list.",
                  subagent_type: "Explore",
                },
              },
            ],
            stop_reason: null,
            stop_sequence: null,
            usage: { input_tokens: 2, output_tokens: 5 },
          },
          parent_tool_use_id: null,
          uuid: randomUUID(),
          session_id: sessionId,
        } as unknown as SDKMessage)
        task("task_started", {
          description: "Track the work",
          task_type: "local_agent",
          is_backgrounded: false,
        })
        helperMsg(
          {
            id: "msg_ht1",
            role: "assistant",
            content: [
              {
                type: "tool_use",
                id: todoId,
                name: "TodoWrite",
                input: {
                  todos: [
                    { content: "Read code", status: "completed" },
                    { content: "Write tests", status: "in_progress" },
                  ],
                },
              },
            ],
          },
          "assistant",
        )
        helperMsg(
          {
            role: "user",
            content: [
              {
                type: "tool_result",
                tool_use_id: todoId,
                content: "Todos have been modified successfully.",
              },
            ],
          },
          "user",
        )
        helperMsg(
          {
            id: "msg_ht2",
            role: "assistant",
            content: [
              {
                type: "tool_use",
                id: taskId,
                name: "TaskCreate",
                input: { subject: "Build feature", description: "Build the feature" },
              },
            ],
          },
          "assistant",
        )
        helperMsg(
          {
            role: "user",
            content: [{ type: "tool_result", tool_use_id: taskId, content: "Task #1 created" }],
          },
          "user",
        )
        helperMsg(
          {
            id: "msg_ht3",
            role: "assistant",
            content: [{ type: "text", text: "Done." }],
          },
          "assistant",
        )
        out.push({
          type: "user",
          message: {
            role: "user",
            content: [{ type: "tool_result", tool_use_id: parentId, content: "Done." }],
          },
          parent_tool_use_id: null,
          uuid: randomUUID(),
          session_id: sessionId,
        } as unknown as SDKMessage)
        task("task_notification", {
          status: "completed",
          output_file: "",
          summary: "Done",
          usage: { total_tokens: 10, tool_uses: 2, duration_ms: 10 },
        })
        const reply = "Helper done."
        emitTextDelta(reply, msgId)
        emitSuccessResult(reply)
        return
      }

      if (prompt === "task-tools-check") {
        emitToolUseAndResult(
          `toolu_${randomUUID().slice(0, 8)}`,
          "TaskCreate",
          { subject: "Build feature" },
          "Task #1 created successfully.",
        )
        emitToolUseAndResult(
          `toolu_${randomUUID().slice(0, 8)}`,
          "TaskCreate",
          { subject: "Write docs" },
          "Task #2 created successfully.",
        )
        emitToolUseAndResult(
          `toolu_${randomUUID().slice(0, 8)}`,
          "TaskUpdate",
          { taskId: "1", status: "completed" },
          "Updated task #1 status.",
        )
        const reply = "Tasks updated."
        emitTextDelta(reply, msgId)
        emitSuccessResult(reply)
        return
      }

      if (prompt === "plan-write-attempt") {
        const abort = new AbortController()
        const targetFile = path.join(opts.cwd ?? "/tmp", "blocked.txt")
        const writeInput = { file_path: targetFile, content: "blocked" }
        const writeDecision = opts.canUseTool
          ? await opts.canUseTool("Write", writeInput, {
              signal: abort.signal,
              toolUseID: `toolu_${randomUUID().slice(0, 8)}`,
              requestId: `req_${randomUUID().slice(0, 8)}`,
            })
          : null
        permissionResults.push({ toolName: "Write", result: writeDecision })
        if (writeDecision?.behavior === "allow") {
          writeFileSync(targetFile, "blocked", "utf8")
        }

        const bashInput = { command: "echo blocked > blocked.txt" }
        const bashDecision = opts.canUseTool
          ? await opts.canUseTool("Bash", bashInput, {
              signal: abort.signal,
              toolUseID: `toolu_${randomUUID().slice(0, 8)}`,
              requestId: `req_${randomUUID().slice(0, 8)}`,
            })
          : null
        permissionResults.push({ toolName: "Bash", result: bashDecision })
        if (bashDecision?.behavior === "allow") {
          writeFileSync(targetFile, "blocked-bash", "utf8")
        }

        const reply = "Plan mode checked."
        emitTextDelta(reply, msgId)
        emitSuccessResult(reply)
        return
      }

      if (prompt === "tool-vocabulary") {
        const cases: Array<[string, Record<string, unknown>, string]> = [
          ["Bash", { command: "echo hi" }, "hi"],
          ["PowerShell", { command: "Get-ChildItem" }, "a.ts"],
          ["Read", { file_path: "/repo/a.ts" }, "1\tconst a = 1"],
          [
            "Write",
            { file_path: "/repo/b.ts", content: "b\n" },
            "File created successfully at: /repo/b.ts",
          ],
          [
            "Edit",
            { file_path: "/repo/c.ts", old_string: "a", new_string: "b" },
            "The file /repo/c.ts has been updated.",
          ],
          ["Grep", { pattern: "needle", path: "/repo" }, "/repo/a.ts:1:needle"],
          ["Glob", { pattern: "**/*.ts" }, "/repo/a.ts"],
          ["WebSearch", { query: "gots app" }, "Results for gots app"],
          ["WebFetch", { url: "https://example.com", prompt: "summarize" }, "A summary"],
          ["Skill", { skill: "code-review" }, "Read the diff, then report."],
          ["CronCreate", { cron: "*/5 * * * *", prompt: "Check the inbox" }, "Created job j1"],
          ["CronDelete", { id: "j1" }, "Deleted job j1"],
          ["CronList", {}, "No jobs."],
        ]
        for (const [name, input, result] of cases) {
          emitToolUseAndResult(`toolu_${randomUUID().slice(0, 8)}`, name, input, result)
        }
        const reply = "Done"
        emitTextDelta(reply, msgId)
        emitSuccessResult(reply)
        return
      }

      if (prompt === "parallel-todo-and-bash") {
        const todoId = `toolu_${randomUUID().slice(0, 8)}`
        const bashId = `toolu_${randomUUID().slice(0, 8)}`
        out.push({
          type: "assistant",
          message: {
            id: msgId,
            type: "message",
            role: "assistant",
            model: opts.model ?? "claude-opus-5-5",
            content: [
              {
                type: "tool_use",
                id: todoId,
                name: "TodoWrite",
                input: {
                  todos: [
                    { content: "Parallel step 1", status: "completed" },
                    { content: "Parallel step 2", status: "pending" },
                  ],
                },
              },
              {
                type: "tool_use",
                id: bashId,
                name: "Bash",
                input: { command: "echo hi" },
              },
            ],
            stop_reason: "tool_use",
            stop_sequence: null,
          },
          parent_tool_use_id: null,
          uuid: randomUUID(),
          session_id: sessionId,
        } as unknown as SDKMessage)
        out.push({
          type: "user",
          message: {
            role: "user",
            content: [
              { type: "tool_result", tool_use_id: todoId, content: "Todos updated." },
              { type: "tool_result", tool_use_id: bashId, content: "hi" },
            ],
          },
          parent_tool_use_id: null,
          uuid: randomUUID(),
          session_id: sessionId,
        } as unknown as SDKMessage)
        const reply = "Done"
        emitTextDelta(reply, `msg_${randomUUID().slice(0, 8)}`)
        emitSuccessResult(reply)
        return
      }

      if (
        prompt === "approve-bash" ||
        prompt === "approve-no-suggestions" ||
        prompt === "approve-hold"
      ) {
        const toolUseId = `toolu_${randomUUID().slice(0, 8)}`
        const input =
          prompt === "approve-no-suggestions"
            ? { command: "rm -f tmp" }
            : prompt === "approve-hold"
              ? { command: "echo hold", description: "Hold for C7" }
              : { command: "echo ok > approved.txt", description: "Write approved.txt" }
        const suggestions = prompt === "approve-no-suggestions" ? undefined : BASH_SUGGESTIONS

        out.push({
          type: "assistant",
          message: {
            id: msgId,
            type: "message",
            role: "assistant",
            model: opts.model ?? "claude-opus-5-5",
            content: [{ type: "tool_use", id: toolUseId, name: "Bash", input }],
            stop_reason: null,
            stop_sequence: null,
            usage: { input_tokens: 2, output_tokens: 5 },
          },
          parent_tool_use_id: null,
          uuid: randomUUID(),
          session_id: sessionId,
        } as unknown as SDKMessage)

        const abort = new AbortController()
        const decision = opts.canUseTool
          ? await opts.canUseTool("Bash", input, {
              signal: abort.signal,
              toolUseID: toolUseId,
              requestId: `req_${randomUUID().slice(0, 8)}`,
              ...(suggestions ? { suggestions } : {}),
            })
          : null
        permissionResults.push({ toolName: "Bash", result: decision })

        const allowed = decision?.behavior === "allow"
        out.push({
          type: "user",
          message: {
            role: "user",
            content: [
              {
                type: "tool_result",
                tool_use_id: toolUseId,
                content: allowed ? "ok" : "denied",
                is_error: !allowed,
              },
            ],
          },
          parent_tool_use_id: null,
          uuid: randomUUID(),
          session_id: sessionId,
        } as unknown as SDKMessage)

        const reply = allowed ? `Approved (${decision.behavior}).` : "Denied."
        emitTextDelta(reply, msgId)
        emitSuccessResult(reply)
        return
      }

      if (prompt === "ask-three") {
        const toolUseId = `toolu_${randomUUID().slice(0, 8)}`
        const input = { questions: THREE_QUESTIONS }
        out.push({
          type: "assistant",
          message: {
            id: msgId,
            type: "message",
            role: "assistant",
            model: opts.model ?? "claude-opus-5-5",
            content: [{ type: "tool_use", id: toolUseId, name: "AskUserQuestion", input }],
            stop_reason: null,
            stop_sequence: null,
            usage: { input_tokens: 2, output_tokens: 5 },
          },
          parent_tool_use_id: null,
          uuid: randomUUID(),
          session_id: sessionId,
        } as unknown as SDKMessage)

        const abort = new AbortController()
        const decision = opts.canUseTool
          ? await opts.canUseTool("AskUserQuestion", input, {
              signal: abort.signal,
              toolUseID: toolUseId,
              requestId: `req_${randomUUID().slice(0, 8)}`,
            })
          : null
        permissionResults.push({ toolName: "AskUserQuestion", result: decision })

        out.push({
          type: "user",
          message: {
            role: "user",
            content: [
              {
                type: "tool_result",
                tool_use_id: toolUseId,
                content: "User has answered your questions.",
                is_error: false,
              },
            ],
          },
          parent_tool_use_id: null,
          uuid: randomUUID(),
          session_id: sessionId,
        } as unknown as SDKMessage)

        const reply = "Thanks for answering."
        emitTextDelta(reply, msgId)
        emitSuccessResult(reply)
        return
      }

      if (prompt.toLowerCase().includes("what exact codeword")) {
        const recall = memory.some((m) => m.includes("ORBIT-742")) ? "ORBIT-742" : "UNKNOWN"
        emitTextDelta(recall, msgId)
        emitSuccessResult(recall)
        return
      }

      memory.push(prompt)

      // Emit thinking delta followed by content_block_stop.
      out.push({
        type: "stream_event",
        event: {
          type: "content_block_delta",
          index: 0,
          delta: { type: "thinking_delta", thinking: "Checking the request." },
        },
        parent_tool_use_id: null,
        uuid: randomUUID(),
        session_id: sessionId,
        api_message_id: msgId,
      } as unknown as SDKMessage)
      out.push({
        type: "stream_event",
        event: {
          type: "content_block_stop",
          index: 0,
        },
        parent_tool_use_id: null,
        uuid: randomUUID(),
        session_id: sessionId,
        api_message_id: msgId,
      } as unknown as SDKMessage)

      emitToolUseAndResult(
        `toolu_${randomUUID().slice(0, 8)}`,
        "Bash",
        { command: "echo ok", description: "Run check" },
        "ok",
      )

      const reply = prompt.includes("ORBIT-742") ? "Confirmed ORBIT-742." : `Echo: ${prompt}`
      const mid = Math.ceil(reply.length / 2)
      emitTextDelta(reply.slice(0, mid), msgId)
      emitTextDelta(reply.slice(mid), msgId)
      emitSuccessResult(reply)
    }

    emitInit()

    void (async () => {
      try {
        if (typeof params.prompt === "string") {
          runningTurn = true
          await runTurn(params.prompt)
          runningTurn = false
        } else {
          const promptStream = params.prompt
          const readerDone = (async () => {
            try {
              for await (const msg of promptStream) {
                if (closed) break
                const text = userTextOf(msg)
                if (msg.uuid) messageIds.set(text, msg.uuid)
                if (runningTurn && !ownTurn) {
                  pendingSteers.push(text)
                } else {
                  incomingTurns.push(text)
                  wakeInput?.()
                }
              }
            } finally {
              inputDone = true
              wakeInput?.()
            }
          })()

          while (!closed) {
            if (incomingTurns.length === 0) {
              if (inputDone) break
              await new Promise<void>((resolve) => {
                wakeInput = resolve
              })
              wakeInput = undefined
              continue
            }
            const nextPrompt = incomingTurns.shift()!
            runningTurn = true
            // A message sent during Claude Code's own turn waits for a turn of its own.
            ownTurn = nextPrompt.startsWith("\0")
            const messageId = messageIds.get(nextPrompt)
            if (messageId) {
              out.push({
                type: "command_lifecycle",
                command_uuid: messageId,
                state: "started",
                uuid: randomUUID(),
                session_id: sessionId,
              } as unknown as SDKMessage)
            }
            try {
              await runTurn(nextPrompt)
            } finally {
              runningTurn = false
            }
          }
          await readerDone
        }
      } catch (err) {
        out.fail(err)
      } finally {
        finishSession()
      }
    })()

    const queryHandle = {
      async next() {
        return out.next()
      },
      async return() {
        finishSession()
        return { value: undefined, done: true as const }
      },
      async throw(err?: unknown) {
        finishSession()
        throw err
      },
      [Symbol.asyncIterator]() {
        return this
      },
      async interrupt() {
        interruptedThisTurn = true
        interruptWake?.()
        return undefined
      },
      // Both change the session that runs, as Claude Code does, so the recorded call moves with them.
      async setPermissionMode(mode: string) {
        const refused = mode === "auto" && fakeOptions.autoModeRefusal === "downgrade"
        call.permissionMode = refused ? "default" : mode
        return { mode: call.permissionMode }
      },
      async setModel(model?: string) {
        if (model && model === fakeOptions.refuseModel) throw new Error(`Unknown model: ${model}`)
        call.model = model
      },
      async getTaskOutput(taskId: string) {
        const found = jobOutputs.get(taskId)
        if (!found) throw new Error(`Unknown background task: ${taskId}`)
        return { ...found, task_id: taskId }
      },
      async supportedModels() {
        return [
          {
            value: "default",
            resolvedModel: "claude-opus-5-5",
            displayName: "Default (recommended)",
            description: "Opus 5.5",
          },
          {
            value: "opus",
            resolvedModel: "claude-opus-5-5",
            displayName: "Opus 5.5",
            description: "For complex work",
          },
          {
            value: "sonnet",
            resolvedModel: "claude-sonnet-5",
            displayName: "Sonnet",
            description: "Balanced",
          },
          {
            value: "haiku",
            resolvedModel: "claude-haiku-5-5",
            displayName: "Haiku",
            description: "Fast",
          },
        ]
      },
      close() {
        finishSession()
      },
    }

    return queryHandle as unknown as Query
  }

  return {
    queryFn,
    calls,
    permissionResults,
    followUpStarted,
    get activeSessions() {
      return activeSessions
    },
  }
}
