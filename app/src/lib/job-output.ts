/** The tail of a running background job's output, read from the host's job route. */
import type { Connection } from "@/chat-next/api"

import { pluginCall } from "./plugin-info"

export interface JobOutput {
  id: string
  description: string
  output: string
  totalBytes: number
  truncated: boolean
}

/** Reads the host's `gots.job` envelope, keeping only the fields the job view draws. */
export function parseJobOutput(raw: unknown): JobOutput | undefined {
  if (!raw || typeof raw !== "object") return undefined
  const one = raw as Record<string, unknown>
  if (one.object !== "gots.job" || typeof one.id !== "string") return undefined
  const total = one.total_bytes
  return {
    id: one.id,
    description: typeof one.description === "string" ? one.description : "Job",
    output: typeof one.output === "string" ? one.output : "",
    totalBytes: typeof total === "number" && Number.isFinite(total) && total >= 0 ? total : 0,
    truncated: one.truncated === true,
  }
}

/** Reads one running job's output tail, or undefined when the host cannot answer for it. */
export async function readJobOutput(
  connection: Connection,
  session: string,
  jobId: string,
  signal?: AbortSignal,
): Promise<JobOutput | undefined> {
  try {
    const raw = await pluginCall<unknown>(
      { baseUrl: connection.server, apiKey: connection.key },
      `/sessions/${encodeURIComponent(session)}/jobs/${encodeURIComponent(jobId)}`,
      { signal },
    )
    return parseJobOutput(raw)
  } catch {
    return undefined
  }
}
