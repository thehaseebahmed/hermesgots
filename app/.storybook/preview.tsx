import type { Decorator, Preview } from "@storybook/react-vite"
import { useEffect } from "react"

import "../src/index.css"
import { watchPresses } from "../src/lib/press"

// A story answers a tap as the app does.
watchPresses()

/**
 * The app's two modes are one class on the root, as next-themes sets it, and its theme is the
 * `data-theme` attribute `lib/theme.ts` writes. A Screens story fills the canvas edge to edge, as
 * the app fills a window; every other story sits on a little padding.
 */
const withMode: Decorator = function WithMode(Story, context) {
  const mode = context.globals.mode === "dark" ? "dark" : "light"
  const theme = context.globals.theme === "catppuccin" ? "catppuccin" : "amoled"
  useEffect(() => {
    document.documentElement.classList.toggle("dark", mode === "dark")
    document.documentElement.dataset.theme = theme
  }, [mode, theme])
  return (
    <div
      className={
        context.parameters.layout === "fullscreen"
          ? "bg-background text-foreground"
          : "bg-background p-4 text-foreground"
      }
    >
      <Story />
    </div>
  )
}

const preview: Preview = {
  decorators: [withMode],
  globalTypes: {
    mode: {
      description: "Colour mode",
      toolbar: {
        title: "Mode",
        icon: "circlehollow",
        items: [
          { value: "light", title: "Light" },
          { value: "dark", title: "Dark" },
        ],
        dynamicTitle: true,
      },
    },
    theme: {
      description: "Theme",
      toolbar: {
        title: "Theme",
        icon: "paintbrush",
        items: [
          { value: "amoled", title: "AMOLED" },
          { value: "catppuccin", title: "Catppuccin" },
        ],
        dynamicTitle: true,
      },
    },
  },
  initialGlobals: { mode: "light", theme: "amoled" },
  parameters: {
    layout: "fullscreen",
    backgrounds: { disable: true },
    controls: { matchers: { color: /(background|color)$/i, date: /Date$/i } },
    // The widths to try a screen at. A Screens story lays itself out for the width it gets
    // (`src/components/responsive.tsx`): below 1024 px a phone, from 1024 px a tablet, from
    // 1280 px a desktop. 768 px is an upright tablet, which still gets the phone layout.
    viewport: {
      options: {
        smallPhone: { name: "Small phone", styles: { width: "360px", height: "740px" }, type: "mobile" },
        phone: { name: "Phone", styles: { width: "390px", height: "844px" }, type: "mobile" },
        tabletUpright: { name: "Tablet, upright", styles: { width: "768px", height: "1024px" }, type: "tablet" },
        tablet: { name: "Tablet", styles: { width: "1024px", height: "768px" }, type: "tablet" },
        desktop: { name: "Desktop", styles: { width: "1280px", height: "800px" }, type: "desktop" },
        wideDesktop: { name: "Wide desktop", styles: { width: "1536px", height: "960px" }, type: "desktop" },
      },
    },
    // Storybook holds only the redesign, in the four rungs of its ladder. Storybook parses this list
    // out of the source, so `scripts/test-storybook-taxonomy.mjs` holds it to the story files.
    options: {
      storySort: {
        method: "alphabetical",
        order: ["Redesign", ["Foundation", "Atoms", "Molecules", "Screens"]],
      },
    },
  },
}

export default preview
