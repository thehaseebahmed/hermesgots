/**
 * Whether a reply's thinking reads at all (ADR 0206): Appearance's **Show thoughts**, carried by the
 * account and on by default.
 *
 * Three answers, and the third is the point. `true` draws it, `false` hides it, and `undefined` is
 * the settings row not having answered yet — which a thread draws as hidden, so a reader who turned
 * thoughts off never sees one for the frame or two before the row is read. Where nothing provides a
 * value at all — a message mounted on its own — the switch reads as on, which is how it ships.
 *
 * The context lives here rather than beside its provider so the provider's module exports one
 * component and nothing else (`react(only-export-components)`).
 */
import { createContext, useContext } from "react"

/** The switch's answer, and `undefined` until the settings row answers. */
export const ShowThoughts = createContext<boolean | undefined>(true)

export const useShowThoughts = () => useContext(ShowThoughts)
