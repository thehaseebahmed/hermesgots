import type { CapacitorConfig } from "@capacitor/cli"

// The app id and name earlier versions of Gots used, so the APK installs over them.
const config: CapacitorConfig = {
  appId: "dev.hermesgots",
  appName: "Gots",
  webDir: "dist",
  android: {
    // Hermes often runs on a LAN or Tailscale host over plain HTTP.
    allowMixedContent: true,
    // A debug build, which testers get, would log each `gots://link` with the host's key in it.
    loggingBehavior: "none",
  },
  plugins: {
    // Android shows a push in the tray even with the app open.
    PushNotifications: { presentationOptions: ["alert"] },
    // PredictiveBack owns the back gesture (progress, cancel, commit); App's fallback handler stays off.
    App: { disableBackButtonHandler: true },
  },
}

export default config
