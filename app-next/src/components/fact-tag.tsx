/**
 * How true a frame is today, in four words a reader can trust: what the app and the plugin already
 * do, what only the app has to build, what needs the plugin to do more, and what nothing can do yet.
 * Every redesign story wears one, so no screen passes for something the product can already ship.
 */
import { cn } from "@/lib/utils"
import { FACT_LABEL, type Fact } from "./facts"

const TONE: Record<Fact, string> = {
  today: "bg-primary/12 text-primary dark:bg-success/15 dark:text-success",
  app: "bg-info/12 text-info",
  plugin: "bg-warning/20 text-warning-ink",
  future: "bg-muted text-muted-foreground",
}

export function FactTag({ fact, className }: { fact: Fact; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex h-6 shrink-0 items-center rounded-full px-2.5 text-xs font-semibold",
        TONE[fact],
        className,
      )}
    >
      {FACT_LABEL[fact]}
    </span>
  )
}
