/**
 * An automation as a map, drawn with React Flow (`@xyflow/react`), the React library from the makers
 * of the one n8n's editor uses. The map lays itself out: the main line runs straight down, a side
 * path stands beside it, and a path back to a loop runs up beside it. Nothing is dragged into place, so a
 * thumb never has to arrange anything; it pans, pinches and taps.
 */
import "@xyflow/react/dist/base.css"

import {
  BaseEdge,
  EdgeLabelRenderer,
  Handle,
  Position,
  ReactFlow,
  ReactFlowProvider,
  getSmoothStepPath,
  useReactFlow,
  type Edge,
  type EdgeProps,
  type FitViewOptions,
  type Node,
  type NodeProps,
} from "@xyflow/react"
import { PlusIcon, RotateCcwIcon } from "lucide-react"
import { useEffect, useMemo, type CSSProperties } from "react"

import {
  isBack,
  onwardOf,
  placesOf,
  stepById,
  targetsOf,
  whenWords,
  type Automation,
  type Path,
  type Run,
  type RunStep,
} from "@/lib/automation-plan"
import { cn } from "@/lib/utils"
import { StepMark, WhenMark, subOf } from "./automation-marks"
import { entriesOf } from "./automation-runs"
import type { Bot } from "./bots"

/** A card on the map, and the room round it for the lines and their words. */
const CARD = { w: 236, h: 64, x: 48, y: 60 }

/** The page shows through the map, and through its makers' credit. */
const SURFACE = {
  "--xy-background-color": "transparent",
  "--xy-attribution-background-color": "transparent",
} as CSSProperties

/** The whole map, with room on the left for the ways back and their words. */
const WHOLE: FitViewOptions = {
  padding: { left: "16%", right: 20, top: 24, bottom: 24 },
  maxZoom: 1,
}

interface CardData extends Record<string, unknown> {
  title: string
  sub: string
  /** What the step still needs, in its sub's place. */
  need?: string
  state?: RunStep["state"]
  /** Something is running or ran, so a step without a part in it steps back. */
  faded: boolean
  picked: boolean
  /** A step can be tapped onto another to link them. */
  links: boolean
  automation: Automation
  bots: Bot[]
  onPick?: (id: string) => void
}

interface LineData extends Record<string, unknown> {
  path: Path | null
  back: boolean
  taken: boolean
  live: boolean
  /** How far out from the cards a path back runs, so two of them don't share a line. */
  out: number
  onAdd?: () => void
}

type CardNode = Node<CardData, "step">
type LineEdge = Edge<LineData, "path">

const SIDES = { t: Position.Top, r: Position.Right, b: Position.Bottom, l: Position.Left } as const

function StepNode({ id, data }: NodeProps<CardNode>) {
  const { title, sub, need, state, faded, picked, links, automation, bots, onPick } = data
  const step = stepById(automation, id)
  const mark = step ? (
    <StepMark step={step} bots={bots} state={state} size={40} />
  ) : (
    <WhenMark when={automation.when} size={40} />
  )
  return (
    <>
      {Object.entries(SIDES).map(([side, position]) => (
        <span key={side} className="contents">
          <Handle
            id={side}
            type="target"
            position={position}
            isConnectable={links && side === "t"}
            className="opacity-0"
          />
          <Handle
            id={`${side}-out`}
            type="source"
            position={position}
            isConnectable={links && side === "b"}
            aria-label={links && side === "b" ? `Link ${title} to another step` : undefined}
            className={cn(
              links && side === "b"
                ? "size-3 rounded-full border-2 border-background bg-foreground/50 after:absolute after:-inset-4"
                : "opacity-0",
            )}
          />
        </span>
      ))}
      <button
        type="button"
        aria-pressed={picked}
        onClick={() => onPick?.(id)}
        className={cn(
          "flex size-full items-center gap-3 rounded-[20px] bg-card px-3 text-left text-card-foreground shadow-sm ring-1 ring-border transition-opacity",
          picked && "ring-2 ring-(--hub)",
          faded && "opacity-45",
          state === "failed" && "ring-2 ring-destructive",
        )}
      >
        {mark}
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[15px] leading-tight font-semibold">{title}</span>
          <span
            className={cn(
              "block truncate text-[13px]",
              need ? "text-warning-ink" : "text-muted-foreground",
            )}
          >
            {need ?? sub}
          </span>
        </span>
      </button>
    </>
  )
}

function PathLine({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  data,
}: EdgeProps<LineEdge>) {
  const back = Boolean(data?.back)
  const [line, labelX, labelY] = getSmoothStepPath({
    sourceX,
    sourceY,
    targetX,
    targetY,
    sourcePosition,
    targetPosition,
    borderRadius: 18,
    offset: back ? data?.out : 20,
  })
  if (!data) return null
  const { path, taken, live, onAdd } = data
  return (
    <>
      <BaseEdge
        id={id}
        path={line}
        style={{
          stroke: live ? "var(--success)" : taken ? "var(--foreground)" : "var(--input)",
          strokeWidth: 2,
          strokeLinecap: "round",
          strokeDasharray: live ? "6 7" : back ? "1 6" : undefined,
        }}
        className={live ? "automation-live" : undefined}
      />
      {(path?.name || onAdd) && (
        <EdgeLabelRenderer>
          <div
            className="nodrag nopan pointer-events-auto absolute flex items-center gap-1"
            style={{
              // A way back says its name in the gap over the step it leaves, clear of the cards it passes.
              transform: `translate(-50%, -50%) translate(${labelX}px, ${back ? sourceY - (CARD.h + CARD.y) / 2 : labelY}px)`,
            }}
          >
            {path?.name && (
              <span className="inline-flex items-center gap-1 rounded-full bg-background px-2 py-0.5 text-[13px] font-medium whitespace-nowrap ring-1 ring-border">
                {back && <RotateCcwIcon aria-hidden className="size-3" />}
                {path.name}
              </span>
            )}
            {onAdd && !back && (
              <AddDot label={`Add a step after ${path?.name || "this"}`} onAdd={onAdd} />
            )}
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  )
}

/** The + on a line: 28 px to look at, 44 px to press. */
export function AddDot({ label, onAdd }: { label: string; onAdd: () => void }) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onAdd}
      className="relative inline-flex size-7 shrink-0 items-center justify-center rounded-full bg-background text-muted-foreground ring-1 ring-border after:absolute after:-inset-2 hover:bg-accent"
    >
      <PlusIcon aria-hidden className="size-4" />
    </button>
  )
}

const NODE_TYPES = { step: StepNode }
const EDGE_TYPES = { path: PathLine }

interface MapProps {
  automation: Automation
  bots: Bot[]
  run?: Run
  /** The step whose settings are open. */
  picked?: string
  onPick?: (id: string) => void
  onAdd?: (from: string, path: string | null) => void
  needs: Record<string, string>
  /** Tap one step's dot, then another step. */
  onLink?: (from: string, to: string) => void
  className?: string
}

export function AutomationMap(props: MapProps) {
  return (
    <div className={cn("relative size-full", props.className)}>
      <ReactFlowProvider>
        <Map {...props} />
      </ReactFlowProvider>
    </div>
  )
}

function Map({ automation, bots, needs, run, picked, onPick, onAdd, onLink }: MapProps) {
  const spots = useMemo(() => {
    const at = placesOf(automation)
    const spot = (row: number, col: number) => ({
      x: col * (CARD.w + CARD.x),
      y: row * (CARD.h + CARD.y),
    })
    return Object.fromEntries([
      ["when", { ...spot(0, 0), row: 0, col: 0 }],
      ...Object.entries(at).map(([id, p]) => [id, { ...spot(p.row, p.col), ...p }]),
    ]) as Record<string, { x: number; y: number; row: number; col: number }>
  }, [automation])

  const nodes = useMemo<CardNode[]>(() => {
    const card = (id: string, title: string, sub: string, need?: string): CardNode => ({
      id,
      type: "step",
      position: { x: spots[id].x, y: spots[id].y },
      width: CARD.w,
      height: CARD.h,
      style: { pointerEvents: "all" },
      data: {
        title,
        sub,
        need,
        state: entriesOf(run?.steps, id).at(-1)?.state,
        faded: Boolean(run) && id !== "when" && !entriesOf(run?.steps, id).length,
        picked: picked === id,
        links: Boolean(onLink),
        automation,
        bots,
        onPick,
      },
    })
    return [
      card(
        "when",
        whenWords(automation.when),
        automation.when.kind === "clock" ? "Timer" : "When you tap Try it",
      ),
      ...automation.steps.map((s) =>
        card(s.id, s.title, subOf(automation, s, bots), run ? undefined : needs[s.id]),
      ),
    ]
  }, [automation, bots, needs, run, picked, onPick, onLink, spots])

  const edges = useMemo<LineEdge[]>(() => {
    let out = 14
    const line = (from: string, path: Path | null, to: string): LineEdge => {
      const a = spots[from]
      const b = spots[to]
      const back = Boolean(path) && isBack(automation, from, to)
      if (back) out += 14
      // A step nothing leads to stands at the foot, so its way on can run up the page.
      const up = !back && b.row <= a.row
      // A way back from a side column runs up beside it, else up the left edge.
      const side = a.col > b.col ? "r" : "l"
      const sourceHandle = back ? side : up || b.col > a.col ? "r" : "b"
      const targetHandle = back ? side : up || b.col < a.col ? "r" : "t"
      const next = entriesOf(run?.steps, to)
      const went =
        from === "when"
          ? Boolean(run)
          : entriesOf(run?.steps, from).some((e) => e.went === path?.id) && next.length > 0
      return {
        id: `${from}-${path?.id ?? "on"}`,
        type: "path",
        source: from,
        target: to,
        sourceHandle: `${sourceHandle}-out`,
        targetHandle,
        data: {
          path,
          back,
          taken: went,
          live: went && next.at(-1)?.state === "running",
          out,
          onAdd: onAdd && (() => onAdd(from, path?.id ?? null)),
        },
      }
    }
    return [
      ...(spots[automation.first] ? [line("when", null, automation.first)] : []),
      ...automation.steps.flatMap((s) =>
        s.paths.flatMap((p) => (p.to && p.to !== s.id && spots[p.to] ? [line(s.id, p, p.to)] : [])),
      ),
    ]
  }, [automation, run, onAdd, spots])

  const { fitView } = useReactFlow()
  const shape = Object.values(spots)
    .map((p) => `${p.row}:${p.col}`)
    .join()
  useEffect(() => void fitView(WHOLE), [fitView, shape])

  return (
    <ReactFlow
      nodes={nodes}
      edges={edges}
      nodeTypes={NODE_TYPES}
      edgeTypes={EDGE_TYPES}
      fitView
      fitViewOptions={WHOLE}
      minZoom={0.4}
      maxZoom={1.4}
      nodesDraggable={false}
      nodesFocusable={false}
      edgesFocusable={false}
      elementsSelectable={false}
      nodesConnectable={Boolean(onLink)}
      connectOnClick={Boolean(onLink)}
      onConnect={(link) => onLink?.(link.source, link.target)}
      isValidConnection={(link) => {
        const from = stepById(automation, link.source)
        if (!from) return link.target !== "when"
        const path = onwardOf(from)!.id
        return targetsOf(automation, from.id, path).some((s) => s.id === link.target)
      }}
      // A line let go anywhere on a card takes that card.
      connectionRadius={60}
      zoomOnDoubleClick={false}
      attributionPosition="top-right"
      // Everything on it is drawn with the app's own tokens, so its own dark mode stays out of it.
      forceColorMode="light"
      style={SURFACE}
      aria-label={`${automation.name}, as a map`}
    />
  )
}
