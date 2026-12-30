import { spawn, type ChildProcess } from "node:child_process"
import { randomUUID } from "node:crypto"
import type { Agent, AgentTurnHandle, TurnCallbacks, TurnRequest } from "./types.ts"

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

export class FakeAgent implements Agent {
  readonly kind = "fake" as const
  lastRequest: TurnRequest | undefined
  #sessions = new Map<string, string[]>()
  #activeStops = new Set<() => Promise<void>>()

  startTurn(request: TurnRequest, callbacks: TurnCallbacks): AgentTurnHandle {
    this.lastRequest = request
    let stopped = false
    let finished = false
    let child: ChildProcess | undefined
    let finishWait: (() => void) | undefined
    const pendingSteers: string[] = []
    const canSteer = !request.prompt.includes("slow-no-steer")

    const killChild = () => {
      if (child && !child.killed) {
        try {
          child.kill("SIGTERM")
        } catch {
          // Already exited.
        }
      }
      child = undefined
    }

    const stop = async () => {
      stopped = true
      killChild()
      finishWait?.()
    }
    const steer = async (text: string): Promise<boolean> => {
      if (!canSteer || finished || stopped || callbacks.isStopping()) return false
      pendingSteers.push(text)
      return true
    }
    this.#activeStops.add(stop)

    const done = (async () => {
      try {
        const agentSessionId = request.resumeSessionId ?? `fake-sess-${randomUUID().slice(0, 8)}`
        const memory = this.#sessions.get(agentSessionId) ?? []
        await callbacks.emit({ type: "session_id", sessionId: agentSessionId })

        const prompt = request.prompt

        if (prompt.includes("spawn-slow")) {
          child = spawn(process.execPath, ["-e", "setTimeout(() => {}, 60000)"], {
            stdio: "ignore",
          })
          if (child.pid) {
            await callbacks.emit({ type: "child_pid", pid: child.pid })
          }
          await callbacks.emit({ type: "delta", text: "Working..." })
          await new Promise<void>((resolve) => {
            finishWait = resolve
            const timer = setTimeout(resolve, 60_000)
            timer.unref()
          })
          killChild()
          if (stopped || callbacks.isStopping()) {
            await callbacks.emit({
              type: "cancelled",
              output: "Working...",
              sessionId: agentSessionId,
            })
            return
          }
          await callbacks.emit({
            type: "completed",
            output: "Working... done",
            sessionId: agentSessionId,
          })
          return
        }

        if (prompt.startsWith("fail:")) {
          // A turn that ends in failure, for the states a caller reads when the agent cannot answer.
          const reason = prompt.slice("fail:".length).trim() || "The agent failed."
          await callbacks.emit({ type: "delta", text: "Trying... " })
          await callbacks.emit({
            type: "failed",
            error: reason,
            output: "Trying... ",
            sessionId: agentSessionId,
          })
          return
        }

        if (prompt.startsWith("quiet:")) {
          const ms = Math.max(50, Number(prompt.slice("quiet:".length)) || 350)
          await callbacks.emit({ type: "delta", text: "Thinking... " })
          await sleep(ms)
          if (stopped || callbacks.isStopping()) {
            await callbacks.emit({ type: "cancelled", sessionId: agentSessionId })
            return
          }
          await callbacks.emit({ type: "delta", text: "done." })
          await callbacks.emit({
            type: "completed",
            output: "Thinking... done.",
            usage: { input_tokens: 10, output_tokens: 4, total_tokens: 14 },
            sessionId: agentSessionId,
          })
          return
        }

        if (prompt === "slow-stream" || prompt === "slow-no-steer") {
          const chunks = ["Part 1. ", "Part 2. ", "Part 3. ", "Part 4."]
          let out = ""
          for (const chunk of chunks) {
            if (stopped || callbacks.isStopping()) {
              await callbacks.emit({ type: "cancelled", output: out, sessionId: agentSessionId })
              return
            }
            out += chunk
            await callbacks.emit({ type: "delta", text: chunk })
            await sleep(40)
            while (pendingSteers.length > 0) {
              const s = pendingSteers.shift()!
              const addon = ` [steered: ${s}]`
              out += addon
              await callbacks.emit({ type: "delta", text: addon })
            }
          }
          await callbacks.emit({
            type: "completed",
            output: out,
            usage: { input_tokens: 12, output_tokens: 8, total_tokens: 20 },
            sessionId: agentSessionId,
          })
          return
        }

        if (prompt.toLowerCase().includes("what exact codeword")) {
          const recall = memory.find((m) => m.includes("ORBIT-742")) ? "ORBIT-742" : "UNKNOWN"
          await callbacks.emit({ type: "delta", text: recall })
          await callbacks.emit({
            type: "completed",
            output: recall,
            usage: { input_tokens: 8, output_tokens: 3, total_tokens: 11 },
            sessionId: agentSessionId,
          })
          return
        }

        memory.push(prompt)
        this.#sessions.set(agentSessionId, memory)

        await callbacks.emit({ type: "reasoning", text: "Checking the request." })
        const toolCallId = `call_${randomUUID().slice(0, 8)}`
        await callbacks.emit({
          type: "tool_started",
          toolCallId,
          tool: "terminal",
          argumentsJson: JSON.stringify({ command: "echo ok" }),
          preview: "echo ok",
        })
        await callbacks.emit({
          type: "tool_completed",
          toolCallId,
          tool: "terminal",
          result: "ok",
          error: false,
          preview: "ok",
        })

        const reply = prompt.includes("ORBIT-742") ? "Confirmed ORBIT-742." : `Echo: ${prompt}`
        const midpoint = Math.ceil(reply.length / 2)
        await callbacks.emit({ type: "delta", text: reply.slice(0, midpoint) })
        await callbacks.emit({ type: "delta", text: reply.slice(midpoint) })
        await callbacks.emit({
          type: "completed",
          output: reply,
          usage: { input_tokens: 10, output_tokens: 6, total_tokens: 16 },
          sessionId: agentSessionId,
        })
      } finally {
        finished = true
        killChild()
        this.#activeStops.delete(stop)
      }
    })()

    return { done, stop, steer }
  }

  async listModels() {
    return [
      { id: "fake-default", displayName: "Fake Default", isDefault: true },
      { id: "fake-fast", displayName: "Fake Fast" },
    ]
  }

  async shutdown(): Promise<void> {
    await Promise.allSettled([...this.#activeStops].map((fn) => fn()))
  }
}
