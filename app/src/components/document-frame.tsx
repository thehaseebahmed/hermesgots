import { useState, type ComponentProps, type Ref } from "react"

/**
 * A sandboxed frame that holds one document for its whole life: a new document is a new frame. A
 * frame whose `srcdoc` changes after it loaded navigates, and every navigation of a frame is an
 * entry in the tab's history, so Back would step the frame back instead of leaving the page — the
 * app's own back then waits on a page change that never comes, and every move after it is stuck.
 * Until there is a document, an empty box takes the frame's place.
 */
export function DocumentFrame({
  doc,
  ref,
  className,
  ...rest
}: Omit<ComponentProps<"iframe">, "srcDoc" | "src"> & {
  doc: string | undefined
  ref?: Ref<HTMLIFrameElement>
}) {
  const [was, setWas] = useState(doc)
  const [drawn, setDrawn] = useState(0)
  if (was !== doc) {
    setWas(doc)
    setDrawn((n) => n + 1)
  }
  if (doc === undefined) return <div aria-hidden className={className} />
  return <iframe key={drawn} ref={ref} srcDoc={doc} className={className} {...rest} />
}
