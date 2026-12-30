/**
 * Gots as the phone's voice input, as the wiring sees it: the recognizer Android binds, the voice-only
 * keyboard the phone lists and the reader picks, the row that reads the phone's own choice, and the
 * moment the spec names. None of this is a pure rule, so none of it is visible to a unit test.
 */
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import test from "node:test"

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8")

const manifest = read("android/app/src/main/AndroidManifest.xml")
const recognizer = read("android/app/src/main/java/dev/hermesgots/GotsRecognitionService.kt")
const panel = read("android/app/src/main/java/dev/hermesgots/GotsVoiceInputMethod.kt")
const voicePanel = read("android/app/src/main/java/dev/hermesgots/VoicePanel.kt")
const mound = read("android/app/src/main/java/dev/hermesgots/DuneMound.kt")
const plugin = read("android/app/src/main/java/dev/hermesgots/BubblePlugin.kt")
const strings = read("android/app/src/main/res/values/strings.xml")
const method = read("android/app/src/main/res/xml/voice_input_method.xml")
const bubble = read("src/lib/bubble.ts")
const card = read("src/components/bubble-card.tsx")
const settings = read("src/components/bubble-settings.tsx")
const spec = read("docs/specs/dictation.md")
const stories = read("src/components/redesign-screen-dictation.stories.tsx")
const screens = read("scripts/test-redesign-screens.tsx")

/** One service's block of the manifest, so an assertion cannot match a sibling's line. */
const serviceBlock = (name) => {
  const at = manifest.indexOf(`android:name="${name}"`)
  assert.notEqual(at, -1, `${name} is declared`)
  const start = manifest.lastIndexOf("<service", at)
  return manifest.slice(start, manifest.indexOf("</service>", at) + "</service>".length)
}

test("the phone can bind Gots as its voice input", () => {
  const service = serviceBlock(".GotsRecognitionService")
  assert.match(service, /android:permission="android\.permission\.BIND_RECOGNITION_SERVICE"/)
  assert.match(service, /<action android:name="android\.speech\.RecognitionService" \/>/)
  assert.match(service, /<category android:name="android\.intent\.category\.DEFAULT" \/>/)
  assert.match(service, /android:label="@string\/voice_input_label"/)
  assert.match(service, /android:name="android\.speech"\s+android:resource="@xml\/voice_input"/)
  assert.match(recognizer, /class GotsRecognitionService : RecognitionService\(\)/)
  assert.match(recognizer, /override fun onStartListening\(/)
  assert.match(recognizer, /SpeechRecognizer\.RESULTS_RECOGNITION/)
})

test("Gots Voice Typing stands in the phone's keyboard list", () => {
  const service = serviceBlock(".GotsVoiceInputMethod")
  assert.match(service, /android:permission="android\.permission\.BIND_INPUT_METHOD"/)
  assert.match(service, /<action android:name="android\.view\.InputMethod" \/>/)
  assert.match(service, /android:label="@string\/voice_input_label"/)
  assert.match(service, /android:name="android\.view\.im"\s+android:resource="@xml\/voice_input_method"/)
  assert.match(strings, /<string name="voice_input_label">Gots Voice Typing<\/string>/)
  assert.match(method, /android:imeSubtypeMode="voice"/)
  assert.match(method, /android:isAuxiliary="true"/)
  assert.match(method, /android:label="@string\/voice_input_label"/)
  assert.match(panel, /class GotsVoiceInputMethod : InputMethodService\(\)/)
})

test("the voice panel types a take's words into the focused field", () => {
  assert.match(panel, /TakeEngine\(/)
  assert.match(panel, /sink = \{ answer -> commit\(answer\.text\) \}/)
  assert.match(panel, /currentInputConnection/)
  assert.match(panel, /commitText\(words, 1\)/)
  assert.match(panel, /engine\?\.start\(\)/)
  assert.match(panel, /engine\?\.stop\(\)/)
  assert.match(panel, /engine\?\.cancel\(\)/)
  assert.equal(/GotsRecognitionService\.PROBE/.test(panel), false)
})

test("the voice panel wears the app's Dune surface", () => {
  assert.match(voicePanel, /class VoicePanel/)
  assert.match(voicePanel, /DuneMoundView\(context\)/)
  assert.match(voicePanel, /VoicePalette\.of\(context, BubbleConfig\.bot\(context\)\?\.face\?\.hue\)/)
  assert.match(voicePanel, /setColor\(palette\.background\)/)
  assert.match(voicePanel, /card\.background = null/)
  assert.match(voicePanel, /override fun dispatchDraw\(/)
  assert.match(voicePanel, /canvas\.drawRect\(0f, 0f, width\.toFloat\(\), dp\(1f\)/)
  assert.match(voicePanel, /palette\.border/)
  assert.doesNotMatch(voicePanel, /setStroke\(/)
  assert.match(voicePanel, /R\.string\.voice_input_label/)
  assert.match(voicePanel, /R\.string\.voice_input_talk/)
  assert.match(voicePanel, /R\.string\.voice_input_listening/)
  assert.match(voicePanel, /R\.string\.voice_input_writing/)
  assert.match(voicePanel, /R\.string\.voice_input_start/)
  assert.match(voicePanel, /R\.string\.voice_input_done/)
  assert.match(voicePanel, /R\.string\.voice_input_cancel/)
  assert.match(voicePanel, /R\.drawable\.ic_bubble_mic/)
  assert.match(voicePanel, /R\.drawable\.ic_bubble_check/)
  assert.match(voicePanel, /R\.drawable\.ic_bubble_close/)
  assert.match(voicePanel, /WindowInsetsCompat\.Type\.navigationBars\(\)/)
  assert.match(mound, /object DuneMound/)
  assert.match(mound, /const val DOT_DP = 5f/)
  assert.match(mound, /const val DOT_FLOOR_DP = 3\.7f/)
  assert.match(mound, /fun dotLift\(/)
  assert.match(mound, /fun dotKind\(/)
  assert.match(mound, /fun dotTinyAlpha\(/)
  assert.match(mound, /fun moundHeight\(/)
  assert.match(mound, /fun surfaceHeight\(/)
  assert.match(mound, /canvas\.drawCircle\(/)
  assert.doesNotMatch(mound, /drawText\(/)
  assert.match(mound, /class Meter/)
  assert.match(strings, /<string name="voice_input_start">Start dictating<\/string>/)
  assert.match(spec, /Its panel is the app’s Dune voice surface/)
  assert.match(spec, /The Dune dots look builds its mound/)
})

test("the probe answers one sentence and opens no microphone", () => {
  assert.match(recognizer, /const val PROBE = "/)
  assert.match(recognizer, /answer\(callback, PROBE\)/)
  assert.equal(/AudioRecord/.test(recognizer), false)
  assert.equal(/RECORD_AUDIO/.test(recognizer), false)
})

test("the row reads the phone's own choice and opens its list", () => {
  assert.match(plugin, /fun voiceInput\(call: PluginCall\)/)
  assert.match(plugin, /"voice_recognition_service"/)
  assert.match(plugin, /fun openVoiceInput\(call: PluginCall\)/)
  assert.match(plugin, /Settings\.ACTION_INPUT_METHOD_SETTINGS/)
  assert.equal(/Settings\.ACTION_VOICE_INPUT_SETTINGS/.test(plugin), false)
  assert.match(plugin, /Settings\.Secure\.DEFAULT_INPUT_METHOD/)
  assert.match(plugin, /VoiceInputRules\.isOwnKeyboard\(/)
  assert.match(bubble, /export async function readVoiceInput\(\): Promise<string \| undefined>/)
  assert.match(bubble, /export async function openBubbleVoiceInput\(\): Promise<string \| undefined>/)
  assert.match(bubble, /return "Gots"/)
  assert.match(bubble, /"Not chosen"/)
  assert.match(card, />AI Dictation</)
  assert.match(card, />Bubble</)
  assert.match(card, />On this device</)
  assert.match(card, /export function VoiceInputWarning/)
  assert.match(card, /Set Gots Voice Typing as your keyboard to dictate in any app\./)
  assert.match(card, /Set up Gots Voice Typing as your keyboard/)
  assert.match(settings, /<VoiceInputWarning/)
  assert.match(settings, /voice=\{bridge\.voiceInput \? voice : undefined\}/)
})

test("the voice input moment is in the spec, the story and the screen test", () => {
  assert.match(spec, /- \*\*Voice input\*\* · `voice` · New in the app/)
  assert.match(stories, /start="voice"/)
  assert.match(screens, /voice: "Set Gots Voice Typing as your keyboard"/)
})
