/**
 * Opens a page outside the app: a pull request or issue on GitHub, or a file the host signed. The
 * phone's own browser on Android, the Mac's on the desktop shell, a new tab on the web.
 */
import { Browser } from "@capacitor/browser"

import { isDesktop, openInBrowser } from "@/lib/desktop"
import { isNative } from "@/lib/platform"

export function openLink(url: string) {
  if (isNative()) void Browser.open({ url })
  else if (isDesktop()) void openInBrowser(url)
  else window.open(url, "_blank", "noopener,noreferrer")
}
