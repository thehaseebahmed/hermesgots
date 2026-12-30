import type { ReactNode } from "react"

/** A labelled block of a mission's brief, its scope or its delivered page. */
export function Section({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      <span className="text-sm font-medium">{label}</span>
      {children}
    </div>
  )
}
