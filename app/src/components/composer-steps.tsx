import { ChevronUpIcon, CircleCheckIcon, CircleIcon, PauseIcon } from "lucide-react"
import { useId, useState } from "react"

import { progressOf, type SessionTodos } from "@/chat-next/todos"
import type { Todo } from "@/lib/chat-records"
import { cn } from "@/lib/utils"
import { StepRing, WorkSpinner } from "./work-marks"

export function ComposerSteps({
  todos,
  live,
}: {
  todos: Pick<SessionTodos, "items" | "progress">
  live?: boolean
}) {
  const [open, setOpen] = useState(false)
  const listId = useId()
  const { done, total } = progressOf(todos)
  if (!total) return null

  const count = `${done}/${total}`
  const steps = total === 1 ? "step" : "steps"
  return (
    <div className="border-b border-border">
      <button
        type="button"
        aria-label={`${done} of ${total} ${steps} done`}
        aria-expanded={open}
        aria-controls={listId}
        onClick={() => setOpen((value) => !value)}
        className="flex min-h-11 w-full items-center gap-2 rounded-t-[26px] px-4 text-left text-sm hover:bg-accent focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
      >
        <span aria-hidden className="flex shrink-0">
          <StepRing done={done} total={total} size={20} bare />
        </span>
        <span className="flex-1 font-semibold">Steps</span>
        <span aria-hidden className="text-muted-foreground tabular-nums">
          {count}
        </span>
        <ChevronUpIcon
          aria-hidden
          className={cn(
            "size-4 shrink-0 text-muted-foreground transition-transform motion-reduce:transition-none",
            open && "rotate-180",
          )}
        />
      </button>
      <ul
        id={listId}
        hidden={!open}
        className="max-h-[min(14rem,30dvh)] list-none overflow-y-auto overscroll-contain border-t border-border px-4 py-1"
      >
        {todos.items
          .filter((item) => item.status !== "cancelled")
          .map((item) => (
            <StepRow key={item.id} item={item} live={live} />
          ))}
      </ul>
    </div>
  )
}

function StepRow({ item, live }: { item: Todo; live?: boolean }) {
  const done = item.status === "completed"
  const started = item.status === "in_progress"
  return (
    <li
      className="flex items-start gap-2.5 py-1.5 text-sm wrap-anywhere"
      style={{ paddingInlineStart: `${item.depth}rem` }}
    >
      {done ? (
        <CircleCheckIcon
          role="img"
          aria-label="Completed"
          className="mt-0.5 size-4 shrink-0 text-success-ink"
        />
      ) : started && live ? (
        <span role="img" aria-label="In progress" className="mt-0.5 size-4 shrink-0">
          <WorkSpinner className="size-full" />
        </span>
      ) : started ? (
        <PauseIcon
          role="img"
          aria-label="Stopped"
          className="mt-0.5 size-4 shrink-0 text-muted-foreground"
        />
      ) : (
        <CircleIcon
          role="img"
          aria-label="Pending"
          className="mt-0.5 size-4 shrink-0 text-muted-foreground"
        />
      )}
      <span className={cn(done && "text-muted-foreground", started && "font-medium")}>
        {item.content}
      </span>
    </li>
  )
}
