import type { StorybookConfig } from "@storybook/react-vite"

const config: StorybookConfig = {
  stories: ["../src/**/*.stories.@(ts|tsx)"],
  framework: {
    name: "@storybook/react-vite",
    options: { builder: { viteConfigPath: ".storybook/vite.config.ts" } },
  },
  staticDirs: [
    "../public",
    { from: "./visit-example", to: "/visit-example" },
    { from: "./gallery-screens", to: "/gallery-screens" },
  ],
  core: { disableTelemetry: true },
}

export default config
