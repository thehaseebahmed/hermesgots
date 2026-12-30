/**
 * Catppuccin's palette (https://catppuccin.com/palette/), the app's colours: Latte in the light and
 * Mocha in the dark. Each swatch carries the palette's own hex and OKLCH values, so a canvas, a bot
 * coin or a token list can paint the same colour without recomputing it.
 */
export interface Swatch {
  name: string
  hex: string
  l: number
  c: number
  h: number
}

const swatch = (name: string, hex: string, l: number, c: number, h: number): Swatch => ({
  name,
  hex,
  l,
  c,
  h,
})

export const CATPPUCCIN = {
  latte: {
    rosewater: swatch("Rosewater", "#dc8a78", 0.7141, 0.1045, 33.1),
    flamingo: swatch("Flamingo", "#dd7878", 0.6856, 0.1259, 20.87),
    pink: swatch("Pink", "#ea76cb", 0.7256, 0.1739, 338.43),
    mauve: swatch("Mauve", "#8839ef", 0.5547, 0.2503, 297.02),
    red: swatch("Red", "#d20f39", 0.5505, 0.2155, 19.81),
    maroon: swatch("Maroon", "#e64553", 0.6252, 0.1967, 20.27),
    peach: swatch("Peach", "#fe640b", 0.692, 0.2041, 42.43),
    yellow: swatch("Yellow", "#df8e1d", 0.714, 0.1494, 67.78),
    green: swatch("Green", "#40a02b", 0.625, 0.1772, 140.44),
    teal: swatch("Teal", "#179299", 0.6023, 0.0981, 201.1),
    sky: swatch("Sky", "#04a5e5", 0.682, 0.1448, 235.38),
    sapphire: swatch("Sapphire", "#209fb5", 0.6477, 0.1068, 212.89),
    blue: swatch("Blue", "#1e66f5", 0.5586, 0.2255, 262.09),
    lavender: swatch("Lavender", "#7287fd", 0.6638, 0.1751, 273.13),
    text: swatch("Text", "#4c4f69", 0.4355, 0.043, 279.33),
    subtext1: swatch("Subtext 1", "#5c5f77", 0.492, 0.0385, 279.3),
    subtext0: swatch("Subtext 0", "#6c6f85", 0.5471, 0.0343, 279.08),
    overlay2: swatch("Overlay 2", "#7c7f93", 0.6009, 0.0305, 278.69),
    overlay1: swatch("Overlay 1", "#8c8fa1", 0.6536, 0.0269, 278.12),
    overlay0: swatch("Overlay 0", "#9ca0b0", 0.7077, 0.0237, 274.6),
    surface2: swatch("Surface 2", "#acb0be", 0.7584, 0.0205, 273.15),
    surface1: swatch("Surface 1", "#bcc0cc", 0.8083, 0.0174, 271.2),
    surface0: swatch("Surface 0", "#ccd0da", 0.8575, 0.0145, 268.48),
    base: swatch("Base", "#eff1f5", 0.9578, 0.0058, 264.53),
    mantle: swatch("Mantle", "#e6e9ef", 0.9335, 0.0087, 264.52),
    crust: swatch("Crust", "#dce0e8", 0.906, 0.0117, 264.51),
  },
  mocha: {
    rosewater: swatch("Rosewater", "#f5e0dc", 0.9226, 0.0238, 30.49),
    flamingo: swatch("Flamingo", "#f2cdcd", 0.8797, 0.0418, 17.98),
    pink: swatch("Pink", "#f5c2e7", 0.87, 0.0752, 336.3),
    mauve: swatch("Mauve", "#cba6f7", 0.7871, 0.1187, 304.77),
    red: swatch("Red", "#f38ba8", 0.7556, 0.1297, 2.76),
    maroon: swatch("Maroon", "#eba0ac", 0.7821, 0.0903, 8.85),
    peach: swatch("Peach", "#fab387", 0.8237, 0.1015, 52.63),
    yellow: swatch("Yellow", "#f9e2af", 0.9193, 0.0704, 86.53),
    green: swatch("Green", "#a6e3a1", 0.8577, 0.1092, 142.72),
    teal: swatch("Teal", "#94e2d5", 0.8585, 0.0792, 182.75),
    sky: swatch("Sky", "#89dceb", 0.8467, 0.0833, 210.25),
    sapphire: swatch("Sapphire", "#74c7ec", 0.7906, 0.0965, 228.65),
    blue: swatch("Blue", "#89b4fa", 0.7664, 0.1113, 259.88),
    lavender: swatch("Lavender", "#b4befe", 0.8166, 0.091, 277.31),
    text: swatch("Text", "#cdd6f4", 0.8787, 0.0426, 272.28),
    subtext1: swatch("Subtext 1", "#bac2de", 0.8168, 0.0403, 272.86),
    subtext0: swatch("Subtext 0", "#a6adc8", 0.751, 0.0396, 273.93),
    overlay2: swatch("Overlay 2", "#9399b2", 0.6865, 0.0374, 274.73),
    overlay1: swatch("Overlay 1", "#7f849c", 0.6176, 0.0367, 276.0),
    overlay0: swatch("Overlay 0", "#6c7086", 0.5497, 0.0345, 277.1),
    surface2: swatch("Surface 2", "#585b70", 0.4765, 0.034, 278.64),
    surface1: swatch("Surface 1", "#45475a", 0.4037, 0.032, 280.15),
    surface0: swatch("Surface 0", "#313244", 0.324, 0.0319, 281.98),
    base: swatch("Base", "#1e1e2e", 0.2429, 0.0304, 283.91),
    mantle: swatch("Mantle", "#181825", 0.2155, 0.0254, 284.06),
    crust: swatch("Crust", "#11111b", 0.1828, 0.0204, 284.2),
  },
} as const

export type Flavour = keyof typeof CATPPUCCIN
export type PaletteColour = keyof typeof CATPPUCCIN.latte
