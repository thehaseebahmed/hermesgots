/**
 * Opens a page outside the app: a pull request or issue on GitHub, or a file the host signed. The
 * phone's own browser on Android, the Mac's on the desktop shell, a new tab on the web. Answers
 * whether it opened; a new tab doesn't say, so the web answers yes.
 */
import { Browser } from "@capacitor/browser"

import { isDesktop, openInBrowser } from "@/lib/desktop"
import { isNative } from "@/lib/platform"

export async function openLink(url: string): Promise<boolean> {
  if (isNative())
    return Browser.open({ url }).then(
      () => true,
      () => false,
    )
  if (isDesktop()) return openInBrowser(url)
  window.open(url, "_blank", "noopener,noreferrer")
  return true
}
