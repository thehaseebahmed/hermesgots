import { lazy, Suspense, type ComponentProps } from "react"

const Guide = lazy(() =>
  import("./ai-dictation-setup").then((m) => ({ default: m.NativeAIDictationGuide })),
)

/** Regular Settings and the app shell don’t load the walkthrough or practice recorder. */
export function NativeAIDictationGuide(props: ComponentProps<typeof Guide>) {
  return (
    <Suspense fallback={null}>
      <Guide {...props} />
    </Suspense>
  )
}
