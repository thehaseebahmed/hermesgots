import { Navigate, type NavigateProps } from "react-router"

import { useBootHold } from "@/lib/boot"

/** The app's mark, pulsing while there is nothing to draw yet: who is signed in, or the bots. */
export function Mark() {
  useBootHold()
  return (
    <main className="flex min-h-dvh items-center justify-center bg-background">
      <img src="/mark.svg" alt="Gots" width={96} height={96} className="setup-pulse size-24" />
    </main>
  )
}

/** The app's name at the top of Lineup's rail, where a bot's face stands in Spotlight. */
// oxlint-disable-next-line react/only-export-components
export const RAIL_NAME = <span className="text-lg font-bold tracking-tight">Gots</span>

/**
 * The app's name, where Lineup has no bot to head the sidebar, and its Netlify credit. A press on
 * the name goes to Bots.
 */
export function GotsHead({ onHome }: { onHome?: () => void }) {
  return (
    <div className="flex flex-col">
      <button
        type="button"
        aria-label="Gots, go to Bots"
        onClick={onHome}
        className="flex h-14 w-full shrink-0 items-center rounded-2xl px-3 text-left text-[28px] leading-none font-bold tracking-tight hover:bg-accent"
      >
        Gots
      </button>
      <a
        href="https://www.netlify.com/"
        target="_blank"
        rel="noreferrer"
        className="inline-block min-h-11 w-fit rounded-full px-3 pt-1 text-xs text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      >
        Powered by <span className="underline underline-offset-2">Netlify</span>
      </a>
    </div>
  )
}

/**
 * A redirect that keeps the mark up until it lands. A bare `Navigate` draws nothing for a frame or
 * two, which the intro (`lib/boot.ts`) would take for the first screen.
 */
export function Redirect(props: NavigateProps) {
  return (
    <>
      <Navigate {...props} />
      <Mark />
    </>
  )
}
