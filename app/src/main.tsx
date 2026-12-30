import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import { ThemeProvider } from "next-themes"
import { BrowserRouter } from "react-router"

import App from "@/App"
import { PushLinks } from "@/routes/open-session"
import { CanvasShortcutLinks } from "@/components/canvas-shortcut-links"
import { CrashBoundary } from "@/components/crash-screen"
import { Toaster } from "@/components/ui/sonner"
import { recoverInterruptedMessages } from "@/lib/chat"
import { handBackNativeSignIn, handleBackButton } from "@/lib/native"
import { startMcpHandoff } from "@/lib/native-mcp"
import { startLive } from "@/lib/live"
import { startNetLog } from "@/lib/net-recorder"
import { isNative, markNativeScrollbars } from "@/lib/platform"
import { startPush } from "@/lib/push"
import { startResumeTrace } from "@/lib/resume-trace"
import { startScrollQuiet } from "@/lib/scroll-quiet"
import { startSentry } from "@/lib/sentry"
import { startSync } from "@/lib/sync"
import { watchToastOffset } from "@/lib/toast"
import { onReturn } from "@/lib/wake"
import "@/index.css"

void startSentry()
markNativeScrollbars()

if (!handBackNativeSignIn()) {
  handleBackButton()
  startMcpHandoff()
  watchToastOffset()
  // The quiet is a drawn bar stepping aside, which only the web's bar does: Android draws its own
  // and fades it.
  if (!isNative()) startScrollQuiet()
  void recoverInterruptedMessages()
  void startSync()
  startLive()
  startNetLog()
  startPush()
  // The charm's captures are taken when the app opens: a take spoken on a walk waits on the charm
  // until the phone is next near it. The module comes off the startup path — only a chat is on it —
  // and the capture itself asks Developer Settings' Charm switch, so a browser, a phone with no
  // charm, and a phone whose switch is off all find nothing to take.
  void import("@/lib/charm").then((charm) => charm.startCharmCapture())
  onReturn(() => startResumeTrace())
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ThemeProvider
      attribute="class"
      defaultTheme="system"
      enableSystem
      disableTransitionOnChange
      // The provider's anti-flash script only runs when server-rendered; as a data block React
      // doesn't warn about it.
      scriptProps={{ type: "application/json" }}
    >
      <CrashBoundary>
        <BrowserRouter>
          <App />
          <PushLinks />
          <CanvasShortcutLinks />
        </BrowserRouter>
      </CrashBoundary>
      <Toaster
        position="bottom-center"
        offset={{ bottom: "var(--toast-bottom)" }}
        mobileOffset={{ bottom: "var(--toast-bottom)" }}
        // Centred on the screen rather than the window, past the sidebar (w-72, lg:w-80).
        className="toaster group md:ml-36! lg:ml-40!"
      />
    </ThemeProvider>
  </StrictMode>,
)
