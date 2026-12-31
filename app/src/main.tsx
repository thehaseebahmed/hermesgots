import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import { ThemeProvider } from "next-themes"
import { BrowserRouter } from "react-router"
import { Toaster } from "sonner"

import App from "@/App"
import { handleDesktop } from "@/lib/desktop"
import { takeSignInReturn } from "@/lib/hermes-sign-in"
import { LOCAL_PREFIX } from "@/lib/local"
import { handBackNativeSignIn, handleBackButton } from "@/lib/native"
import { isNative, markNativeScrollbars } from "@/lib/platform"
import { watchPresses } from "@/lib/press"
import "@/index.css"
import { startChatSync } from "@/lib/chat-sync"
import { startAccountSession } from "@/lib/account-session"
import { startPush } from "@/lib/push"
import { watchDevice } from "@/lib/reach"
import { readAhead } from "@/lib/shared-records"
import { startSync } from "@/lib/sync"
import { applyStoredTheme } from "@/lib/theme"
import { startBoot } from "@/lib/boot"

// First, so a sign-in's code is out of the address bar before anything asks anyone for anything.
takeSignInReturn()
readAhead()
markNativeScrollbars()
applyStoredTheme()
watchPresses()
// The browser is the only one that knows the device's own network; everything that asks reads this.
watchDevice()

// A sign-in that Identity returned to the site root moves on to `/auth/native.html`, so this page
// never draws.
if (!handBackNativeSignIn()) {
  handleBackButton()
  handleDesktop()
  void startSync()
  startChatSync()
  startAccountSession()
  startPush()
  render()
  // The launcher's widgets are drawn in the app's theme while the app is closed, so they are told
  // its palette — behind the first paint, since only the Android app has any.
  if (isNative())
    window.setTimeout(() => {
      void import("@/lib/canvas-widget-native").then((m) => m.watchCanvasWidgetTheme())
    }, 2000)
}

function render() {
  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <ThemeProvider
        attribute="class"
        defaultTheme="system"
        enableSystem
        disableTransitionOnChange
        // Earlier versions of Gots kept their theme under `theme` on this origin; not this key.
        storageKey={`${LOCAL_PREFIX}theme`}
        // The provider's anti-flash script only runs when server-rendered; as a data block React
        // doesn't warn about it.
        scriptProps={{ type: "application/json" }}
      >
        {/* Without transitions a change of address draws at once; pages move via changePage. */}
        <BrowserRouter useTransitions={false}>
          <App />
        </BrowserRouter>
        <Toaster
          position="bottom-center"
          offset={{ bottom: "var(--toast-bottom)" }}
          mobileOffset={{ bottom: "var(--toast-bottom)" }}
        />
      </ThemeProvider>
    </StrictMode>,
  )
  startBoot()
}
