import { Capacitor } from "@capacitor/core"

/** Whether this is the Android app, where the page is served from `https://localhost`. */
export const isNative = () => Capacitor.isNativePlatform()

/** Marks the page so `index.css` leaves the scrollbar to Android (ADR 0184). */
export function markNativeScrollbars() {
  if (!isNative()) return
  document.documentElement.setAttribute("data-native", "")
}
