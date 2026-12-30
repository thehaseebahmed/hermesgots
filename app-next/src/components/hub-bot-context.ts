import { createContext } from "react"
import type { Bot } from "./bots"

/** The bot whose hub supplies the shared navigation marks. */
export const HubBotContext = createContext<Bot | null>(null)
