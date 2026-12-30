import type { CapacitorConfig } from "@capacitor/cli"

// The same app id and name as today's app, so the APK installs over Gots.
const config: CapacitorConfig = {
  appId: "dev.hermesgots",
  appName: "Gots",
  webDir: "dist",
  android: {
    // Hermes often runs on a LAN or Tailscale host over plain HTTP.
    allowMixedContent: true,
  },
  plugins: {
    // Android shows a push in the tray even with the app open.
    PushNotifications: { presentationOptions: ["alert"] },
    // PredictiveBack owns the back gesture (progress, cancel, commit); App's fallback handler stays off.
    App: { disableBackButtonHandler: true },
  },
}

export default config
