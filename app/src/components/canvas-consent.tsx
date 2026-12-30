/**
 * A canvas's own record and its tools (ADR 0114, issue #933): the options the canvas's header opens —
 * the canvas's mark and name, and, under them, the reader's answers about the tools this version
 * declared. Every change but a tool's is the canvas's record on the host, so the same page is named
 * the same way on every device; nothing here is kept on this one alone. Pin, Archive and Delete are
 * the canvas chat head's now (G7, G9), so this sheet holds none of them.
 */
import { useCallback, useEffect, useRef, useState } from "react"

import { Popup, PopupContent, PopupHeader, PopupTitle } from "@/components/popup"
import { Banner } from "@/components/banner"
import { Button } from "@/components/ui/button"
import { CanvasMark } from "@/components/canvas-mark"
import { CanvasMarkPicker } from "@/components/canvas-mark-picker"
import {
  CanvasWidgetPreview,
  CanvasWidgetRefreshPicker,
} from "@/components/canvas-widget-preview"

import { Caption, Group, SwitchRow, ValueRow } from "@/components/settings-chrome"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { CANVAS_READS, TRUST_WORDS, grantAction, hostGrant, isHostGrant } from "@/lib/canvas-bridge"
import type { CanvasMode } from "@/lib/canvas-document"
import { formatWidgetRefresh, formatWidgetSizes } from "@/lib/canvas-widget"
import type { Canvas, CanvasChanges } from "@/lib/canvases"
import type { Profile } from "@/lib/db"
import type { RefusalHold } from "@/lib/refusal"

/** The plugin's own cap on a canvas's title (`canvases.py`'s `TITLE_CHARS`), mirrored by the field. */
const TITLE_CHARS = 60

/**
 * How long a name waits for the typing to stop before it writes itself. Short enough to read as
 * autosave, long enough that a name typed at speed is one write rather than one a letter.
 */
const NAME_WRITE_MS = 700

/** One tool waiting for an answer, and the two ways the call held on it can settle. */
export interface ConsentAsk {
  tool: string
  /** The page's answer: what the reader chose, and what the host said to it. */
  resolve: (allow: boolean) => void
  /** The host's own refusal of the grant — a version rewritten while the dialog was up — which is
   * neither the reader's yes nor their no. */
  fail: (error: unknown) => void
}

/**
 * The ask on screen, and where it stands among the ones still waiting: the queue's own index, so a
 * batch reads 1 of 2 and the question that follows it is counted afresh.
 */
export interface ShownAsk extends ConsentAsk {
  position: number
}

/**
 * The asks a page's tool calls are waiting on, one shown at a time. `ask` never settles until the
 * reader answers; `answer` hands the tool to `onAnswer`, which posts the grant, and resolves the
 * page's promise with what that write settled on — Allow true, Don't allow false. A write the host
 * refused rejects it with the host's own failure, so the page is never told the reader said no.
 */
export function useCanvasConsent(onAnswer: (tool: string, allow: boolean) => Promise<boolean>) {
  const [queue, setQueue] = useState<ConsentAsk[]>([])

  const ask = useCallback(
    (tool: string) =>
      new Promise<boolean>((resolve, reject) => {
        setQueue((waiting) => [...waiting, { tool, resolve, fail: reject }])
      }),
    [],
  )

  const answer = useCallback(
    async (allow: boolean) => {
      const current = queue[0]
      if (!current) return
      try {
        current.resolve(await onAnswer(current.tool, allow))
      } catch (error) {
        current.fail(error)
      } finally {
        // Out of the queue however the write went: a page waiting on a dialog that has gone would
        // wait for ever, and the next ask draws at once rather than behind an answered one.
        setQueue((waiting) => waiting.filter((one) => one !== current))
      }
    },
    [queue, onAnswer],
  )

  // Counted from the queue itself, never from the place an ask took when it arrived: a question
  // answered long ago must not leave the next one reading 3 of 3. One waiting is no count at all.
  const head = queue[0]
  const current = head ? { ...head, position: queue.indexOf(head) + 1 } : null
  return { current, total: queue.length, ask, answer }
}

/**
 * The question a page's tool call waits on: an Android-style centred dialog naming the canvas and
 * the tool, Allow or Don't allow, and — while more than one tool waits — which ask this is.
 *
 * Don't allow is the dialog's own dismissal rather than a button's handler: the cancel button, Escape
 * and a tap outside are one path, so one press can only ever answer once.
 */
export function CanvasConsentDialog({
  canvasTitle,
  ask,
  total,
  onAnswer,
}: {
  canvasTitle: string
  ask: ShownAsk | null
  total: number
  onAnswer: (allow: boolean) => void
}) {
  if (!ask) return null
  return (
    <AlertDialog
      open
      onOpenChange={(open) => {
        if (!open) onAnswer(false)
      }}
    >
      <AlertDialogContent size="sm" data-canvas-consent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            Allow {canvasTitle} to {grantAction(ask.tool)}?
          </AlertDialogTitle>
          {total > 1 && (
            <AlertDialogDescription>
              {ask.position} of {total}
            </AlertDialogDescription>
          )}
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel data-consent="deny">Don't allow</AlertDialogCancel>
          <AlertDialogAction data-consent="allow" onClick={() => onAnswer(true)}>
            Allow
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

/**
 * A canvas's options: the record's place and the answers its version carries, changed after the fact.
 *
 * The name is the sheet's own first row — a field and a Save, the way a project's Edit screen draws
 * its name — since a text value is never written as it is typed, and nothing is sent until the Save
 * beside it. Under it, where the host keeps a vault, Back up to a wiki, which writes the moment it is
 * flipped. Under that, one row per tool of the union: every tool this version declares, and every
 * tool the host holds an answer for that this version no longer declares, which is still the
 * reader's to revoke. Pin, Archive and Delete are the canvas chat head's (G7, G9), and the delete's
 * question travelled with the row that opens it; the way to the canvas's chat is the head's Edit
 * control beside them, and Export is a row of the same menu (ADR 0234), so no row here leads to
 * either.
 *
 * The backup row is drawn only where the host advertises `canvas_vault` (`vaultable`): a plugin from
 * before it has no writer, and a switch that writes nothing is a promise the host can't keep. The
 * mark row is drawn on the same rule (`markable`), since its picker writes a field an older record
 * has no room for.
 *
 * Every control is disabled while one of the sheet's writes is out, so a second tap can't be lost:
 * two answers for one canvas would land in either order, and a switch that moves under a tap is no
 * switch.
 */
export function CanvasOptions({
  open,
  onOpenChange,
  canvas,
  profile,
  mode = "light",
  vaultable,
  markable,
  widgetable = false,
  onGrant,
  onUpdate,
  onAddWidget,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  canvas: Canvas | undefined
  /** Bot profile owning this canvas, needed for host-side widget previews. */
  profile?: Profile
  /** Current colour mode for opening the widget preview. */
  mode?: CanvasMode
  /** Whether this bot's host keeps a vault, which is what offers the backup switch. */
  vaultable: boolean
  /** Whether this bot's host keeps a mark on the record, which is what offers the mark row. */
  markable: boolean
  /** Whether this bot's host advertises `canvas_widgets` (Chromium + harness ready). */
  widgetable?: boolean
  onGrant: (tool: string, allow: boolean) => Promise<boolean>
  /** Writes the canvas's own record; the host's answer is what the screens redraw from. */
  onUpdate: (changes: CanvasChanges) => Promise<void>
  /** Opens the canvas chat prefilled to ask the bot to build a widget view. */
  onAddWidget?: () => void
}) {
  const [saving, setSaving] = useState<string | null>(null)
  const [marking, setMarking] = useState(false)
  const [previewingWidget, setPreviewingWidget] = useState(false)
  const [pickingRefresh, setPickingRefresh] = useState(false)
  // The mark's own box in the name block: the picker opens anchored to it, so a laptop draws the
  // card beside it (the model selector's rule) and a phone draws a sheet.
  const markButton = useRef<HTMLButtonElement>(null)
  const nameField = useRef<HTMLInputElement>(null)
  const busy = saving !== null
  // The name as the field holds it, and the canvas it was typed for: a sheet opened on another
  // canvas, or a name dropped by closing this one, draws the record's own words again. The record's
  // title moving under a draft — the write that draft made landing — leaves it where it is.
  const title = canvas?.title ?? ""
  const here = canvas?.id ?? ""
  const [draft, setDraft] = useState<{ against: string; name: string } | null>(null)
  const name = draft?.against === here ? draft.name : title
  // The host writes one line: whitespace folded, then its cap. The field's ink is what a Save would
  // send, so a name left as it was — or one of nothing but spaces — is no write at all.
  const trimmed = name.trim().replace(/\s+/g, " ")
  const renaming = trimmed.length > 0 && trimmed !== title

  useEffect(() => {
    if (!open) return
    // After the pop-up's own commit: its content mounts on open, so the field is here a frame later.
    const frame = requestAnimationFrame(() => nameField.current?.focus())
    return () => cancelAnimationFrame(frame)
  }, [open])

  const widget = canvas?.widget
  // A foreign page asks before each of the four reads of the bot's own, so each is a row whether
  // or not it has been answered; a trusted canvas reads freely and lists none of them.
  const reads = canvas?.foreign ? CANVAS_READS.map(hostGrant) : []
  const declared = canvas?.tools ?? []
  const held = (canvas?.grants ?? []).filter((row) => canvas?.foreign || !isHostGrant(row.tool))
  const rows = [
    ...declared.map((tool) => ({ tool, answerable: true, read: false })),
    ...reads.map((tool) => ({ tool, answerable: true, read: true })),
    ...held
      .filter((row) => !declared.includes(row.tool) && !isHostGrant(row.tool))
      .map((row) => ({ tool: row.tool, answerable: false, read: false })),
  ]

  const change = async (key: string, write: () => Promise<void>) => {
    if (busy) return
    setSaving(key)
    try {
      await write()
    } catch {
      // The refusal was said where it was read; the row redraws from the record the host holds.
    } finally {
      setSaving(null)
    }
  }

  /**
   * The name's own write, which the field makes for itself: a moment after the typing stops, at once
   * when it is left or Enter is pressed, and once more as the sheet closes on words not yet sent.
   * Nothing is written for a name the record already holds, or for one of nothing.
   */
  const writeName = () => {
    if (!renaming || busy) return
    void change("name", () => onUpdate({ title: trimmed }))
  }

  // Every render re-arms this: a keystroke is a render, so the timer that fires is the one the last
  // keystroke armed. A write that is out takes the guard, and the render its answer causes arms the
  // timer again for whatever was typed while it was away.
  useEffect(() => {
    if (!open || !renaming || busy) return
    const timer = setTimeout(writeName, NAME_WRITE_MS)
    return () => clearTimeout(timer)
  })

  /** Closing the sheet sends what is waiting and drops the draft: the record's words are what stand. */
  const setOpen = (next: boolean) => {
    if (!next) {
      writeName()
      setDraft(null)
    }
    onOpenChange(next)
  }

  return (
    <>
      <Popup open={open} onOpenChange={setOpen}>
        <PopupContent>
          <PopupHeader>
            <PopupTitle>Options</PopupTitle>
          </PopupHeader>
          <div data-canvas-options className="flex flex-col gap-4 px-4 pb-4">
            {/* The mark and the name in one row, the way a project's Edit screen draws its own: the
                box at the head is the canvas's face, and a tap on it picks another (issues #1065,
                #1074); the name writes itself a moment after the typing stops, so this row is the
                whole of what the record's name is. */}
            <section data-canvas-name-block className="flex flex-col gap-2">
              <label htmlFor="canvas-name" className="px-1 text-sm font-medium">
                Name
              </label>
              <div className="flex items-center gap-3 rounded-3xl bg-muted p-2">
                <button
                  ref={markButton}
                  type="button"
                  data-canvas-mark-open
                  aria-label="Change icon"
                  disabled={!canvas || busy}
                  onClick={() => setMarking(true)}
                  className="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-background/60 transition-colors outline-none hover:bg-background focus-visible:ring-2 focus-visible:ring-ring/50 disabled:opacity-60"
                >
                  <CanvasMark mark={canvas?.mark} />
                </button>
                <input
                  ref={nameField}
                  id="canvas-name"
                  autoComplete="off"
                  maxLength={TITLE_CHARS}
                  value={name}
                  disabled={!canvas || busy}
                  onChange={(event) => setDraft({ against: here, name: event.target.value })}
                  onKeyDown={(event) => {
                    // Enter is the write, at once: a phone's keyboard has no room for a second press,
                    // and nothing on this row asks for one.
                    if (event.key !== "Enter") return
                    event.preventDefault()
                    writeName()
                  }}
                  // Leaving the field writes what it holds rather than waiting the rest of the pause.
                  onBlur={writeName}
                  className="h-11 min-w-0 flex-1 bg-transparent pr-3 text-base outline-none disabled:opacity-60"
                />
              </div>
            </section>

            {vaultable && (
              <Group>
                <SwitchRow
                  id="canvas-vault"
                  title="Back up to a wiki"
                  subtitle="Copy its data into a markdown vault on this bot's host, kept up to date while it's on."
                  checked={canvas?.vault === true}
                  disabled={!canvas || busy}
                  onCheckedChange={(checked) =>
                    void change("vault", () => onUpdate({ vault: checked }))
                  }
                />
              </Group>
            )}

            {widgetable && canvas && (widget ? (
              <div data-canvas-widget-section className="flex flex-col gap-2">
                <Caption>Widget</Caption>
                <Group>
                  <ValueRow
                    title="Refresh interval"
                    value={formatWidgetRefresh(widget.refreshMinutes)}
                    data-canvas-widget-refresh=""
                    busy={saving === "widget"}
                    disabled={busy}
                    onClick={() => setPickingRefresh(true)}
                  />
                  {profile && (
                    <ValueRow
                      title="Preview widget"
                      value={formatWidgetSizes(widget.sizes)}
                      data-canvas-widget-preview-open=""
                      disabled={busy}
                      onClick={() => setPreviewingWidget(true)}
                    />
                  )}
                </Group>
              </div>
            ) : onAddWidget ? (
              <div data-canvas-widget-section className="flex flex-col gap-2">
                <Group>
                  <ValueRow
                    title="Add a widget"
                    purpose="Ask this bot to build a home-screen widget view"
                    data-canvas-widget-add=""
                    disabled={busy}
                    onClick={() => {
                      setOpen(false)
                      onAddWidget()
                    }}
                  />
                </Group>
              </div>
            ) : null)}

            {/* Nothing where a version declares no tools and holds no grant: an empty card's fill
                reads as a gap, which is the same noise as a sentence apologising for it. */}
            {rows.length > 0 && (
              <div className="flex flex-col gap-2">
                <Caption>Tools</Caption>
                <Group>
                  {rows.map(({ tool, answerable, read }) => {
                    const answer = held.find((row) => row.tool === tool)?.allowed
                    const action = grantAction(tool)
                    return (
                      <SwitchRow
                        key={tool}
                        id={`canvas-tool-${tool}`}
                        title={read ? action[0].toUpperCase() + action.slice(1) : tool}
                        data-canvas-tool={tool}
                        subtitle={
                          !answerable
                            ? "Not declared by this version"
                            : answer === true
                              ? "Allowed"
                              : answer === false
                                ? "Not allowed"
                                : "Not asked yet"
                        }
                        checked={answer === true}
                        disabled={busy}
                        onCheckedChange={(checked) =>
                          void change(tool, () => onGrant(tool, checked).then(() => undefined))
                        }
                      />
                    )
                  })}
                </Group>
              </div>
            )}
          </div>
        </PopupContent>
      </Popup>

      {canvas && (
        <CanvasMarkPicker
          key={canvas.id}
          open={marking}
          onOpenChange={setMarking}
          anchor={markButton}
          canvas={canvas}
          markable={markable}
          onUpdate={onUpdate}
        />
      )}

      {canvas && widget && (
        <CanvasWidgetRefreshPicker
          open={pickingRefresh}
          onOpenChange={setPickingRefresh}
          value={widget.refreshMinutes}
          disabled={busy}
          onPick={(minutes) =>
            void change("widget", () => onUpdate({ widget_refresh_minutes: minutes }))
          }
        />
      )}

      {canvas && widget && profile && (
        <CanvasWidgetPreview
          open={previewingWidget}
          onOpenChange={setPreviewingWidget}
          canvasId={canvas.id}
          canvasTitle={canvas.title}
          widget={widget}
          profile={profile}
          initialMode={mode}
        />
      )}
    </>
  )
}

/**
 * The line a canvas from elsewhere stands under, and the one way to lift it (ADR 0178): the page was
 * written somewhere else, so it runs restricted — no web images, and the bot's own reads asked first —
 * until the reader trusts it here, where they are looking at what it is. Trusting is behind a
 * confirmation, since what it lifts can't be put back from the page.
 */
export function ForeignBanner({
  canvas,
  hold,
  onTrust,
}: {
  canvas: Canvas
  /** The page's own refusal: a trust the host refused is said there, and the banner stays. */
  hold: RefusalHold
  onTrust: () => Promise<unknown>
}) {
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)
  const trust = async () => {
    if (busy) return
    setBusy(true)
    try {
      if (await hold.write("trust the canvas", onTrust)) setAsking(false)
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      <Banner
        tone="warning"
        className="mb-2"
        actionKind="button"
        action={
          <Button
            size="sm"
            variant="outline"
            type="button"
            data-canvas-trust
            disabled={busy}
            onClick={() => setAsking(true)}
          >
            Trust
          </Button>
        }
      >
        <span data-canvas-foreign>
          Imported canvas. It can&apos;t load web images or read your chats without asking.
        </span>
      </Banner>
      <AlertDialog open={asking} onOpenChange={setAsking}>
        <AlertDialogContent size="sm" data-canvas-trust-confirm>
          <AlertDialogHeader>
            <AlertDialogTitle>Trust {canvas.title}?</AlertDialogTitle>
            {/* The one place the fence is named: a confirmation that lowers it says what it held. */}
            <AlertDialogDescription>{TRUST_WORDS}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Not now</AlertDialogCancel>
            <AlertDialogAction data-canvas-trust-yes disabled={busy} onClick={() => void trust()}>
              Trust it
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
