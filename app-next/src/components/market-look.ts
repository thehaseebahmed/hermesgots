/** The glyph and tint a listing wears where it has no brand and no picture, from its tags and name. */
import {
  AudioLinesIcon,
  BookOpenIcon,
  BotIcon,
  BoxIcon,
  BrainIcon,
  BugIcon,
  CalendarIcon,
  ChartCandlestickIcon,
  ClapperboardIcon,
  CodeXmlIcon,
  CookingPotIcon,
  CpuIcon,
  DatabaseIcon,
  DumbbellIcon,
  FileTextIcon,
  FlaskConicalIcon,
  GamepadIcon,
  GlobeIcon,
  GraduationCapIcon,
  HouseIcon,
  ImageIcon,
  LayoutDashboardIcon,
  LightbulbIcon,
  type LucideIcon,
  MailIcon,
  MapIcon,
  MessageCircleIcon,
  MicIcon,
  MonitorIcon,
  Music2Icon,
  PaletteIcon,
  PenLineIcon,
  PlugIcon,
  PuzzleIcon,
  RocketIcon,
  RssIcon,
  SearchIcon,
  ServerIcon,
  ShapesIcon,
  ShieldCheckIcon,
  ShoppingCartIcon,
  SparklesIcon,
  TypeIcon,
  WorkflowIcon,
} from "lucide-react"

import type { MarketKind, Tint } from "./market-item"

/** The first row one of the listing's words is in wins, so the narrower words come first. */
const LOOKS: readonly [string, LucideIcon][] = [
  ["flashcards quiz learning education study tutor", GraduationCapIcon],
  ["fitness workout nutrition health medical bci", DumbbellIcon],
  ["recipe cooking food meal", CookingPotIcon],
  [
    "stocks finance trading market dcf valuation excel accounting crypto blockchain",
    ChartCandlestickIcon,
  ],
  ["font typography", TypeIcon],
  ["music song audio-generation", Music2Icon],
  ["tts speech audio voice", AudioLinesIcon],
  ["call calls phone transcription stt", MicIcon],
  ["video animation presenter film", ClapperboardIcon],
  ["pixel paint art palette", PaletteIcon],
  ["diagram diagrams excalidraw svg visualization", ShapesIcon],
  ["image images photo picture", ImageIcon],
  ["3d cad mesh model3d", BoxIcon],
  ["ideation ideas brainstorming", LightbulbIcon],
  ["game games minecraft gaming", GamepadIcon],
  ["dashboard dashboards", LayoutDashboardIcon],
  ["presentation slides docx pdf document documents ocr", FileTextIcon],
  ["writing editing blog english copywriting", PenLineIcon],
  ["wiki knowledge notes obsidian book books", BookOpenIcon],
  ["paper papers research science bioinformatics chemistry", FlaskConicalIcon],
  ["rss feed feeds news", RssIcon],
  ["search find", SearchIcon],
  ["shopping commerce store ecommerce", ShoppingCartIcon],
  ["calendar scheduling meeting meetings", CalendarIcon],
  ["email mail gmail inbox", MailIcon],
  ["maps map travel location", MapIcon],
  ["home smart-home iot", HouseIcon],
  ["security audit privacy osint pentest", ShieldCheckIcon],
  ["debug debugging debugger testing", BugIcon],
  ["deploy deployment publish hosting", RocketIcon],
  ["database sql postgres", DatabaseIcon],
  ["docker devops server kubernetes sysadmin", ServerIcon],
  ["desktop computer", MonitorIcon],
  ["memory", BrainIcon],
  ["automation workflow workflows", WorkflowIcon],
  ["platform messaging chat social", MessageCircleIcon],
  ["web browser scraping frontend react", GlobeIcon],
  ["agents agent delegation", BotIcon],
  ["mlops training inference llm models ai", CpuIcon],
  ["code coding git github development software", CodeXmlIcon],
]
const GLYPHS = new Map(
  LOOKS.flatMap(([words, glyph], at) => words.split(" ").map((w) => [w, { glyph, at }] as const)),
)
const PLAIN: Record<MarketKind, LucideIcon> = {
  skill: SparklesIcon,
  mcp: PlugIcon,
  plugin: PuzzleIcon,
  canvas: ShapesIcon,
}
const TINTS: Tint[] = ["green", "orange", "blue", "violet", "teal"]

export function lookOf(one: { id: string; kind: MarketKind; name: string }, tags: string[]) {
  const words = [...tags, ...one.name.split(/[\s/_-]+/)].map((word) => word.toLowerCase())
  const found = words.flatMap((word) => GLYPHS.get(word) ?? []).toSorted((a, b) => a.at - b.at)[0]
  // The same listing keeps its colour on every page, from its id alone.
  let sum = 0
  for (const letter of one.id) sum = (sum * 31 + letter.charCodeAt(0)) % 9973
  return { glyph: found?.glyph ?? PLAIN[one.kind], tint: TINTS[sum % TINTS.length] }
}
