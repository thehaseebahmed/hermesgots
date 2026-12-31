// Hermes's dashboard loads every plugin's script and reports one that registers nothing as broken.
// Gots has no tab there, only the sign-in page the app opens.
window.__HERMES_PLUGINS__?.register('gots', () => null)
