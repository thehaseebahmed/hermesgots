/**
 * A listing's picture as an address an `<img>` can draw. The host fetches the real ones, so a page
 * gives `MarketPictures` its way of asking; Storybook's listings carry their own address.
 */
import { useTheme } from "next-themes"
import {
  createContext,
  createElement,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react"

import type { MarketItem } from "./market-item"

/** Answers a picture's address, or nothing for one the host couldn't get. */
export type PictureOf = (id: string, cover: boolean) => Promise<string | undefined>

const Pictures = createContext<PictureOf | undefined>(undefined)

/** Answers a canvas's screenshot's address, in the theme asked for, or nothing. */
export type ScreenOf = (
  id: string,
  number: number,
  theme: "light" | "dark",
) => Promise<string | undefined>

const Screens = createContext<ScreenOf | undefined>(undefined)

/** Gives the listings under it the host's way of asking for pictures, and screenshots where it has one. */
export function MarketPictures({
  value,
  screens,
  children,
}: {
  value: PictureOf | undefined
  screens?: ScreenOf
  children?: ReactNode
}) {
  return createElement(
    Pictures.Provider,
    { value },
    createElement(Screens.Provider, { value: screens }, children),
  )
}

/** One screenshot of a canvas, in the app's own light or dark. */
export function useScreen(item: MarketItem, number: number): string | undefined {
  const read = useContext(Screens)
  const { resolvedTheme } = useTheme()
  const theme = resolvedTheme === "dark" ? "dark" : "light"
  const [got, setGot] = useState<{ key: string; src?: string }>()
  const own = Array.isArray(item.screens) ? item.screens[number - 1] : undefined
  const key = `${item.id}\n${number}\n${theme}`
  useEffect(() => {
    if (!read || own !== undefined) return
    let gone = false
    void read(item.id, number, theme).then((src) => {
      if (!gone) setGot({ key, src })
    })
    return () => {
      gone = true
    }
  }, [read, own, item.id, number, theme, key])
  return own ?? (got?.key === key ? got.src : undefined)
}

export function usePicture(item: MarketItem, cover = false): string | undefined {
  const read = useContext(Pictures)
  const [got, setGot] = useState<{ key: string; src?: string }>()
  const given = cover ? item.cover : item.picture
  const own = typeof given === "string" ? given : undefined
  // A brand's mark is drawn in place of a picture, so none is asked for.
  const wanted = own === undefined && given === true && (cover || !item.mark)
  const key = `${item.id}\n${cover}`
  useEffect(() => {
    if (!read || !wanted) return
    let gone = false
    void read(item.id, cover).then((src) => {
      if (!gone) setGot({ key, src })
    })
    return () => {
      gone = true
    }
  }, [read, wanted, item.id, cover, key])
  return own ?? (got?.key === key ? got.src : undefined)
}
