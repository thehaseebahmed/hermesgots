/**
 * Where a step's values come from, and the fields they are typed in: a tool's arguments as its schema
 * asks for them, inputs given by name, and the test an If or a Repeat checks.
 */
import { PlusIcon, XIcon } from "lucide-react"
import { useState, type ReactNode } from "react"

import {
  TEST_OPS,
  takesRight,
  type Field,
  type Input,
  type Inputs,
  type Step,
  type Test,
  type TestOp,
} from "@/lib/automation-plan"
import { cn } from "@/lib/utils"
import { Switch } from "@/components/ui/switch"
import { INPUT } from "./page-frame"

export interface Usable {
  results: Step[]
  items: Step[]
}

const AREA = cn(INPUT, "h-auto resize-y py-3 font-mono text-base")

const held = (input?: Input) => (input?.from === "value" ? input.value : undefined)

const typed = (value: unknown): Input | undefined =>
  value === undefined || value === "" ? undefined : { from: "value", value }

/** Anything as JSON: kept only while it reads as JSON. */
function JsonValue({
  name,
  value,
  onChange,
}: {
  name: string
  value: unknown
  onChange: (value: unknown) => void
}) {
  const [words, setWords] = useState(() =>
    value === undefined ? "" : JSON.stringify(value, null, 2),
  )
  const [bad, setBad] = useState(false)
  return (
    <>
      <textarea
        aria-label={name}
        rows={3}
        placeholder="JSON"
        className={AREA}
        value={words}
        onChange={(e) => {
          setWords(e.target.value)
          let next: unknown
          let failed = false
          try {
            next = e.target.value.trim() ? JSON.parse(e.target.value) : undefined
          } catch {
            failed = true
          }
          setBad(failed)
          onChange(next)
        }}
      />
      {bad && <span className="text-sm text-warning-ink">Not JSON yet</span>}
    </>
  )
}

/** A number as it is typed, so a sign or a point on its own isn't lost. */
function NumberValue({
  name,
  value,
  onChange,
}: {
  name: string
  value: unknown
  onChange: (value: number | undefined) => void
}) {
  const [words, setWords] = useState(value === undefined ? "" : String(value))
  return (
    <input
      aria-label={name}
      inputMode="decimal"
      className={INPUT}
      value={words}
      onChange={(e) => {
        setWords(e.target.value)
        const next = Number(e.target.value)
        onChange(e.target.value.trim() && Number.isFinite(next) ? next : undefined)
      }}
    />
  )
}

function FixedValue({
  field,
  value,
  onChange,
}: {
  field: Field
  value: unknown
  onChange: (value: unknown) => void
}) {
  const { name, type, options = [] } = field
  if (type === "switch")
    return (
      <span className="inline-flex h-11 items-center">
        <Switch aria-label={name} checked={value === true} onCheckedChange={onChange} />
      </span>
    )
  if (type === "select")
    return (
      <select
        aria-label={name}
        className={INPUT}
        value={value === undefined ? "" : String(value)}
        onChange={(e) => onChange(options.find((o) => String(o) === e.target.value))}
      >
        <option value="">Not set</option>
        {options.map((o) => (
          <option key={o} value={String(o)}>
            {o}
          </option>
        ))}
      </select>
    )
  if (type === "json") return <JsonValue name={name} value={value} onChange={onChange} />
  if (type === "number") return <NumberValue name={name} value={value} onChange={onChange} />
  return (
    <input
      aria-label={name}
      className={INPUT}
      value={typeof value === "string" ? value : value === undefined ? "" : JSON.stringify(value)}
      onChange={(e) => onChange(e.target.value)}
    />
  )
}

/** A fixed value, an earlier step's result, or inside For each, the current item. */
export function InputChooser({
  field,
  input,
  usable,
  onChange,
}: {
  field: Field
  input?: Input
  usable: Usable
  onChange: (input: Input | undefined) => void
}) {
  const from = !input || input.from === "value" ? "value" : `${input.from}:${input.step}`
  const options = [
    ...usable.results.map((s) => [`step:${s.id}`, `Result of “${s.title}”`]),
    ...usable.items.map((s) => [`item:${s.id}`, `Current item of “${s.title}”`]),
  ]
  return (
    <div className="flex flex-col gap-1.5">
      {(options.length > 0 || from !== "value") && (
        <select
          aria-label={`${field.name}, from`}
          className="h-11 w-full truncate rounded-xl bg-transparent px-1 text-sm font-medium text-muted-foreground outline-none focus:bg-muted"
          value={from}
          onChange={(e) => {
            const [kind, step] = e.target.value.split(":")
            onChange(step ? { from: kind as "step" | "item", step } : undefined)
          }}
        >
          <option value="value">A fixed value</option>
          {options.map(([key, words]) => (
            <option key={key} value={key}>
              {words}
            </option>
          ))}
          {from !== "value" && !options.some(([key]) => key === from) && (
            <option value={from}>A step that can’t be used</option>
          )}
        </select>
      )}
      {!input || input.from === "value" ? (
        <FixedValue field={field} value={held(input)} onChange={(v) => onChange(typed(v))} />
      ) : (
        <label className="flex flex-col gap-1.5">
          <span className="text-sm text-muted-foreground">Field, such as a.b.0</span>
          <input
            aria-label={`${field.name}, field`}
            className={cn(INPUT, "font-mono text-base")}
            value={input.field ?? ""}
            onChange={(e) => onChange({ ...input, field: e.target.value || undefined })}
          />
        </label>
      )}
    </div>
  )
}

export function FieldRow({
  label,
  note,
  description,
  children,
}: {
  label: string
  note?: string
  description?: string
  children: ReactNode
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-sm font-medium break-words">
        {label} {note && <span className="font-normal text-muted-foreground">{note}</span>}
      </span>
      {description && (
        <span className="line-clamp-2 text-sm text-muted-foreground">{description}</span>
      )}
      {children}
    </div>
  )
}

const without = (inputs: Inputs, name: string, input?: Input): Inputs => {
  if (input) return { ...inputs, [name]: input }
  const rest = { ...inputs }
  delete rest[name]
  return rest
}

/** A tool's arguments, each as its schema asks for it. */
export function ToolFields({
  fields,
  inputs,
  usable,
  onChange,
}: {
  fields: Field[]
  inputs: Inputs
  usable: Usable
  onChange: (inputs: Inputs) => void
}) {
  return fields.map((field) => (
    <FieldRow
      key={field.name}
      label={field.label}
      note={field.required ? "Required" : undefined}
      description={field.description}
    >
      <InputChooser
        field={field}
        input={inputs[field.name]}
        usable={usable}
        onChange={(input) => onChange(without(inputs, field.name, input))}
      />
    </FieldRow>
  ))
}

const textField = (name: string, value?: unknown): Field => ({
  name,
  label: name,
  type: value === undefined || typeof value === "string" ? "text" : "json",
  required: false,
})

/** Inputs given by name, as an Ask a bot step adds them and code reads them. */
export function NamedInputs({
  inputs,
  usable,
  onChange,
}: {
  inputs: Inputs
  usable: Usable
  onChange: (inputs: Inputs) => void
}) {
  // Kept as rows, so a name can be typed through another's and an unnamed one stays.
  const [rows, setRows] = useState(() =>
    Object.entries(inputs).map(([name, input], key) => ({
      key,
      name,
      input: input as Input | undefined,
    })),
  )
  const set = (next: typeof rows) => {
    setRows(next)
    onChange(
      Object.fromEntries(
        next.flatMap((r) => (r.name ? [[r.name, r.input ?? { from: "value", value: "" }]] : [])),
      ),
    )
  }
  return (
    <>
      {rows.map((row) => (
        <div key={row.key} className="flex flex-col gap-1 rounded-2xl p-2 ring-1 ring-border">
          <div className="flex items-center gap-1">
            <input
              aria-label="Input name"
              placeholder="Name"
              className={cn(INPUT, "min-w-0 flex-1 font-medium")}
              value={row.name}
              onChange={(e) =>
                set(rows.map((r) => (r === row ? { ...r, name: e.target.value } : r)))
              }
            />
            <button
              type="button"
              aria-label={`Remove ${row.name || "this input"}`}
              onClick={() => set(rows.filter((r) => r !== row))}
              className="inline-flex size-11 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-accent"
            >
              <XIcon aria-hidden className="size-4" />
            </button>
          </div>
          <InputChooser
            field={textField(row.name || "value", held(row.input))}
            input={row.input}
            usable={usable}
            onChange={(input) => set(rows.map((r) => (r === row ? { ...r, input } : r)))}
          />
        </div>
      ))}
      <button
        type="button"
        onClick={() =>
          set([
            ...rows,
            { key: Math.max(-1, ...rows.map((r) => r.key)) + 1, name: "", input: undefined },
          ])
        }
        className="inline-flex min-h-11 items-center gap-2 self-start rounded-full px-3 text-sm font-semibold whitespace-nowrap hover:bg-accent"
      >
        <PlusIcon aria-hidden className="size-4" />
        Add an input
      </button>
    </>
  )
}

/** What an If or a Repeat checks. */
export function TestForm({
  test,
  usable,
  onChange,
}: {
  test: Test
  usable: Usable
  onChange: (test: Test) => void
}) {
  return (
    <>
      <FieldRow label="Check">
        <InputChooser
          field={textField("Check", held(test.left))}
          input={test.left}
          usable={usable}
          onChange={(left) => onChange({ ...test, left })}
        />
      </FieldRow>
      <select
        aria-label="Comparison"
        className={INPUT}
        value={test.op}
        onChange={(e) => onChange({ ...test, op: e.target.value as TestOp })}
      >
        {(Object.keys(TEST_OPS) as TestOp[]).map((op) => (
          <option key={op} value={op}>
            {TEST_OPS[op]}
          </option>
        ))}
      </select>
      {takesRight(test.op) && (
        <FieldRow label="Against">
          <InputChooser
            field={textField("Against", held(test.right))}
            input={test.right}
            usable={usable}
            onChange={(right) => onChange({ ...test, right })}
          />
        </FieldRow>
      )}
    </>
  )
}
