/**
 * The chat log's skeleton while a thread is read, or for a chat this device has no copy of: the same
 * column and rhythm as a short conversation, with your bubbles on the right and the bot's words on
 * the left. It pulses through `m-skeleton-block` and holds still under reduced motion.
 */
export function ChatSkeleton({
  /** What screen readers hear while the chat is read or absent. */
  label,
}: {
  label: string
}) {
  return (
    <div
      role="status"
      data-skeleton="chat"
      className="m-skeleton mx-auto flex w-full max-w-[672px] flex-col gap-4"
    >
      <span className="sr-only">{label}</span>
      <span aria-hidden className="m-skeleton-block mx-auto h-3 w-16 rounded-full" />
      <div aria-hidden className="flex justify-end">
        <div className="flex w-3/5 max-w-[448px] flex-col gap-1.5 rounded-[22px] bg-muted px-4 py-2.5">
          <span className="m-skeleton-block h-4 w-full rounded-full" />
          <span className="m-skeleton-block h-4 w-2/3 rounded-full" />
        </div>
      </div>
      <div aria-hidden className="flex flex-col gap-1.5">
        <span className="m-skeleton-block h-4 w-full rounded-full" />
        <span className="m-skeleton-block h-4 w-11/12 rounded-full" />
        <span className="m-skeleton-block h-4 w-3/4 rounded-full" />
      </div>
    </div>
  )
}
