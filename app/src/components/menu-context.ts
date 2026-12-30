import { createContext } from "react"

/** Set by a menu around its rows, so each `SheetRow` is a `menuitem` without saying so itself. */
export const InMenu = createContext(false)

/** Set by a Base UI menu, so each `SheetRow` is a `Menu.Item` the menu can move through. */
export const InBaseMenu = createContext(false)
