/** The kinds of thing Search finds, and the icon of a place or a setting it can go to. */
import {
  AudioLinesIcon,
  BellIcon,
  CodeXmlIcon,
  FolderIcon,
  FrameIcon,
  HistoryIcon,
  LibraryBigIcon,
  MessageCircleIcon,
  MicIcon,
  PaletteIcon,
  ServerIcon,
  TelescopeIcon,
  UsersIcon,
  type LucideIcon,
} from "lucide-react"

import type { SearchKind } from "@/lib/search"
import { HUB_PLACES } from "./places"

/** Every kind, in the order the chips stand in; it never changes with the counts. */
export const SEARCH_KINDS: Record<SearchKind, { name: string; one: string; icon: LucideIcon }> = {
  chat: { name: "Chats", one: "Chat", icon: MessageCircleIcon },
  code: { name: "Code", one: "Code", icon: CodeXmlIcon },
  room: { name: "Rooms", one: "Room", icon: UsersIcon },
  meeting: { name: "Meetings", one: "Meeting", icon: AudioLinesIcon },
  research: { name: "Research", one: "Research", icon: TelescopeIcon },
  canvas: { name: "Canvas", one: "Canvas", icon: FrameIcon },
  shelf: { name: "Shelf", one: "Shelf", icon: LibraryBigIcon },
  routine: { name: "Routines", one: "Routine", icon: HistoryIcon },
  project: { name: "Projects", one: "Project", icon: FolderIcon },
}

/** The icon of a place, or of one of Settings' pages as its list wears it. */
export const DESTINATION_ICONS: Record<string, LucideIcon> = {
  ...Object.fromEntries(HUB_PLACES.map((place) => [place.id, place.icon])),
  appearance: PaletteIcon,
  dictation: MicIcon,
  hosts: ServerIcon,
  notifications: BellIcon,
}
