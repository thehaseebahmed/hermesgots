export type WireFrame = Record<string, unknown>
export const recordOf = (value: unknown): WireFrame =>
  value && typeof value === "object" ? (value as WireFrame) : {}
export const textOf = (value: unknown) => (typeof value === "string" ? value : "")
