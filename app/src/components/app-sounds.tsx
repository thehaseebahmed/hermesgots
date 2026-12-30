/** The sounds buttons, switches, tabs and sheets make by themselves, off while a microphone is open. */
import { Sounds } from "tonette"

import { useHushed } from "@/lib/sounds"

export function AppSounds() {
  const hushed = useHushed()
  // Without Web Audio there is nothing to sound, and listening for presses would be for nothing.
  if (hushed || typeof AudioContext === "undefined") return null
  return <Sounds />
}
