import assert from "node:assert/strict"
import { chmod, mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import test from "node:test"

import { findVoiceEngine, speak, SPEAK_MAX_BODY_BYTES, SPEAK_MAX_CHARS } from "../src/speech/tts.ts"
import { startServer } from "../src/api/serve.ts"
import { formatDoctor, runDoctor } from "../src/diagnostics/doctor.ts"
import { runLink } from "../src/link/link.ts"
import { HostStore } from "../src/store/host-store.ts"
import { configPath, keysPath } from "../src/store/paths.ts"

async function fakeEngine(dir, name, { bytes = "RIFF-fake-wav", fail = false } = {}) {
  await mkdir(dir, { recursive: true })
  const file = path.join(dir, name)
  const log = path.join(dir, `${name}.args`)
  const said = path.join(dir, `${name}.said`)
  const script = `#!/bin/sh
out=""
: > ${JSON.stringify(log)}
while [ $# -gt 0 ]; do
  printf '%s\\n' "$1" >> ${JSON.stringify(log)}
  case "$1" in
    -w|-o) out="$2"; printf '%s\\n' "$2" >> ${JSON.stringify(log)}; shift 2 ;;
    *) shift ;;
  esac
done
${fail ? "exit 1" : `cat > ${JSON.stringify(said)}\nprintf '${bytes}' > "$out"`}
`
  await writeFile(file, script)
  await chmod(file, 0o755)
  return { file, log, said }
}

async function readArgs(log) {
  return (await readFile(log, "utf8")).split("\n").slice(0, -1)
}

async function expectRefusal(run) {
  try {
    await run()
  } catch (err) {
    return err
  }
  assert.fail("expected a refusal")
}

test("TTS module 1: the domain finds a platform engine on PATH and returns WAV bytes", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "gots-tts-module-"))
  try {
    const bin = path.join(root, "bin")
    const tmp = path.join(root, "tmp")
    await mkdir(tmp, { recursive: true })
    await fakeEngine(bin, "espeak-ng", { bytes: "RIFF-espeak-ng" })
    await fakeEngine(bin, "espeak", { bytes: "RIFF-espeak" })
    const { log: sayLog, said: saySaid } = await fakeEngine(bin, "say", { bytes: "RIFF-say" })

    const engine = findVoiceEngine({ platform: "linux", env: { PATH: bin } })
    assert.equal(engine?.name, "espeak-ng")
    assert.equal(engine?.path, path.join(bin, "espeak-ng"))

    const spoken = await speak("Hello from the host.", {
      platform: "linux",
      env: { PATH: bin },
      tmpDir: tmp,
    })
    assert.equal(spoken.type, "audio/wav")
    assert.equal(Buffer.from(spoken.audio).toString(), "RIFF-espeak-ng")

    const mac = await speak("Hello from the Mac.", {
      platform: "darwin",
      env: { PATH: bin },
      tmpDir: tmp,
    })
    assert.equal(Buffer.from(mac.audio).toString(), "RIFF-say")
    const sayArgs = await readArgs(sayLog)
    assert.equal(await readFile(saySaid, "utf8"), "Hello from the Mac.")
    assert.ok(sayArgs.includes("--file-format=WAVE"))
    assert.equal(sayArgs[sayArgs.indexOf("-f") + 1], "-", "say reads its words from stdin")
    assert.ok(
      sayArgs.includes("--data-format=LEI16@22050"),
      "macOS say needs the data format beside the WAVE file format",
    )
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test("TTS module 2: words reach the engine on stdin, never as an argument, with the optional voice", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "gots-tts-args-"))
  try {
    const bin = path.join(root, "bin")
    const tmp = path.join(root, "tmp")
    await mkdir(tmp, { recursive: true })
    const { log, said } = await fakeEngine(bin, "espeak-ng", { bytes: "RIFF-ok" })
    const sentinel = path.join(root, "pwned")
    const words = `$(touch ${sentinel}) "-5 degrees"; echo hi`

    await speak(words, {
      platform: "linux",
      env: { PATH: bin, GOTS_TTS_VOICE: "en-US" },
      tmpDir: tmp,
    })

    const args = await readArgs(log)
    assert.equal(await readFile(said, "utf8"), words)
    assert.ok(args.includes("--stdin"), "espeak-ng reads all of stdin as one text")
    assert.ok(!args.includes(words), "an argument is bounded by the OS and listed by ps")
    assert.ok(args.includes("-v"))
    assert.equal(args[args.indexOf("-v") + 1], "en-US")
    await assert.rejects(stat(sentinel))
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test("TTS module 3: empty text is refused with nothing_to_say", async () => {
  for (const text of ["", "   \n\t "]) {
    const err = await expectRefusal(() => speak(text, { env: {} }))
    assert.equal(err.code, "nothing_to_say")
    assert.equal(err.status, 422)
    assert.match(err.message, /words/i)
  }
})

test("TTS module 4: text past 4000 characters is refused with too_much", async () => {
  const err = await expectRefusal(() => speak("a".repeat(SPEAK_MAX_CHARS + 1), { env: {} }))
  assert.equal(err.code, "too_much")
  assert.equal(err.status, 413)
})

test("TTS module 5: no engine on PATH is no_voice and a failing engine is voice_failed", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "gots-tts-voice-"))
  try {
    const empty = path.join(root, "empty")
    const tmp = path.join(root, "tmp")
    await mkdir(empty, { recursive: true })
    await mkdir(tmp, { recursive: true })

    const missing = await expectRefusal(() =>
      speak("Hello", { platform: "linux", env: { PATH: empty }, tmpDir: tmp }),
    )
    assert.equal(missing.code, "no_voice")
    assert.equal(missing.status, 503)
    assert.match(missing.message, /voice/i)

    const bin = path.join(root, "bin")
    await fakeEngine(bin, "espeak-ng", { fail: true })
    const failed = await expectRefusal(() =>
      speak("Hello", { platform: "linux", env: { PATH: bin }, tmpDir: tmp }),
    )
    assert.equal(failed.code, "voice_failed")
    assert.equal(failed.status, 500)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test("TTS module 6: the temporary file is deleted after success and failure", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "gots-tts-cleanup-"))
  try {
    const bin = path.join(root, "bin")
    const failingBin = path.join(root, "failing")
    const tmp = path.join(root, "tmp")
    await mkdir(tmp, { recursive: true })
    const { log } = await fakeEngine(bin, "espeak-ng", { bytes: "RIFF-ok" })
    await fakeEngine(failingBin, "espeak-ng", { fail: true })

    await speak("Hello", { platform: "linux", env: { PATH: bin }, tmpDir: tmp })
    assert.deepEqual(await readdir(tmp), [])
    const args = await readArgs(log)
    const out = args[args.indexOf("-w") + 1]
    assert.ok(out.startsWith(tmp))
    await assert.rejects(stat(out))

    await expectRefusal(() =>
      speak("Hello", { platform: "linux", env: { PATH: failingBin }, tmpDir: tmp }),
    )
    assert.deepEqual(await readdir(tmp), [])
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

async function fakeFfmpeg(dir, { fail = false, hang = false } = {}) {
  const file = path.join(dir, "ffmpeg")
  const script = `#!/bin/sh
${hang ? "exec sleep 5" : ""}
while [ $# -gt 1 ]; do
  [ "$1" = "-i" ] && in="$2"
  shift
done
{ printf 'ID3-of-'; cat "$in"; } > "$1"
${fail ? "exit 1" : ""}
`
  await writeFile(file, script)
  await chmod(file, 0o755)
}

test("TTS module 7: ffmpeg on PATH makes the sound an MP3, and its failure leaves the WAV", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "gots-tts-mp3-"))
  try {
    const bin = path.join(root, "bin")
    const tmp = path.join(root, "tmp")
    await mkdir(tmp, { recursive: true })
    await fakeEngine(bin, "espeak-ng", { bytes: "RIFF-ok" })
    const say = () => speak("Hello", { platform: "linux", env: { PATH: bin }, tmpDir: tmp })

    await fakeFfmpeg(bin)
    const small = await say()
    assert.equal(small.type, "audio/mpeg")
    assert.equal(Buffer.from(small.audio).toString(), "ID3-of-RIFF-ok")

    await fakeFfmpeg(bin, { fail: true })
    const whole = await say()
    assert.equal(whole.type, "audio/wav")
    assert.equal(Buffer.from(whole.audio).toString(), "RIFF-ok")
    assert.deepEqual(await readdir(tmp), [], "neither file is left behind")
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test("TTS module 8: a slow ffmpeg is given up on for the WAV before the app stops waiting", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "gots-tts-slow-"))
  try {
    const bin = path.join(root, "bin")
    await fakeEngine(bin, "espeak-ng", { bytes: "RIFF-ok" })
    await fakeFfmpeg(bin, { hang: true })
    const env = { PATH: `${bin}${path.delimiter}${process.env.PATH}` }
    const startedAt = performance.now()
    const spoken = await speak("Hello", { platform: "linux", env, tmpDir: root, deadlineMs: 500 })
    assert.ok(performance.now() - startedAt < 4000, "ffmpeg, which takes 5 seconds, was stopped")
    assert.equal(spoken.type, "audio/wav")
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

const post = (url, body, key) =>
  fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      ...(key ? { Authorization: `Bearer ${key}` } : {}),
    },
    body,
  })

async function createRuntime(options = {}) {
  const home = await mkdtemp(path.join(os.tmpdir(), "gots-cli-tts-"))
  const linked = await runLink({
    home,
    url: "https://box.example",
    origins: [],
    detectAgents: async () => [
      { kind: "claude", path: "/usr/bin/claude", version: "2.1.358" },
      { kind: "codex", path: "/usr/bin/codex", version: "0.160.0" },
    ],
  })
  const store = await HostStore.open(home)
  const server = await startServer({
    store,
    port: 0,
    ...(options.speak ? { speak: options.speak } : {}),
  })
  const url = `http://127.0.0.1:${server.port}`
  const keys = (await store.readKeys()).keys
  return {
    url,
    key: linked.defaultKey,
    codexKey: keys.codex,
    async cleanup() {
      await server.close()
      await rm(home, { recursive: true, force: true })
    },
  }
}

async function voiceRuntime() {
  const root = await mkdtemp(path.join(os.tmpdir(), "gots-cli-tts-route-"))
  const bin = path.join(root, "bin")
  const tmp = path.join(root, "tmp")
  await mkdir(tmp, { recursive: true })
  const { said } = await fakeEngine(bin, "espeak-ng", { bytes: "RIFF-route-wav" })
  const rt = await createRuntime({
    speak: (text) => speak(text, { platform: "linux", env: { PATH: bin }, tmpDir: tmp }),
  })
  return {
    rt,
    said,
    async cleanup() {
      await rt.cleanup()
      await rm(root, { recursive: true, force: true })
    },
  }
}

async function voicelessRuntime() {
  const root = await mkdtemp(path.join(os.tmpdir(), "gots-cli-tts-empty-"))
  const empty = path.join(root, "empty")
  const tmp = path.join(root, "tmp")
  await mkdir(empty, { recursive: true })
  await mkdir(tmp, { recursive: true })
  const rt = await createRuntime({
    speak: (text) => speak(text, { platform: "linux", env: { PATH: empty }, tmpDir: tmp }),
  })
  return {
    rt,
    async cleanup() {
      await rt.cleanup()
      await rm(root, { recursive: true, force: true })
    },
  }
}

test("TTS route 1: a block comes back as audio with the voice's type", async () => {
  const { rt, said, cleanup } = await voiceRuntime()
  try {
    const words = "The parser reads a fence as one block."
    const res = await post(`${rt.url}/api/plugins/gots/speak`, words, rt.key)
    assert.equal(res.status, 200)
    assert.equal(res.headers.get("content-type"), "audio/wav")
    const body = new Uint8Array(await res.arrayBuffer())
    assert.equal(Buffer.from(body).toString(), "RIFF-route-wav")
    assert.equal(res.headers.get("content-length"), String(body.byteLength))
    assert.equal(await readFile(said, "utf8"), words)
  } finally {
    await cleanup()
  }
})

test("TTS route 2: blank text is 422 nothing_to_say and text past 4000 characters is 413 too_much", async () => {
  const { rt, cleanup } = await voiceRuntime()
  try {
    for (const body of ["", "   \n\t "]) {
      const blank = await post(`${rt.url}/api/plugins/gots/speak`, body, rt.key)
      assert.equal(blank.status, 422)
      const error = (await blank.json()).error
      assert.equal(error.code, "nothing_to_say")
      assert.match(error.message, /words/i)
    }

    const tooMuch = await post(
      `${rt.url}/api/plugins/gots/speak`,
      "a".repeat(SPEAK_MAX_CHARS + 1),
      rt.key,
    )
    assert.equal(tooMuch.status, 413)
    const error = (await tooMuch.json()).error
    assert.equal(error.code, "too_much")

    const oversized = await post(
      `${rt.url}/api/plugins/gots/speak`,
      "a".repeat(SPEAK_MAX_BODY_BYTES + 1),
      rt.key,
    )
    assert.equal(oversized.status, 413)
    assert.equal((await oversized.json()).error.code, "too_much")
  } finally {
    await cleanup()
  }
})

test("TTS route 3: invalid UTF-8 is 400 bad_text", async () => {
  const { rt, cleanup } = await voiceRuntime()
  try {
    const res = await post(
      `${rt.url}/api/plugins/gots/speak`,
      new Uint8Array([0xff, 0xfe, 0x00, 0x62, 0x61, 0x64]),
      rt.key,
    )
    assert.equal(res.status, 400)
    const error = (await res.json()).error
    assert.equal(error.code, "bad_text")
  } finally {
    await cleanup()
  }
})

test("TTS route 4: a missing key is 401", async () => {
  const { rt, cleanup } = await voiceRuntime()
  try {
    const res = await post(`${rt.url}/api/plugins/gots/speak`, "Hello")
    assert.equal(res.status, 401)
    assert.equal((await res.json()).error.code, "unauthorized")
  } finally {
    await cleanup()
  }
})

test("TTS route 5: a host with no engine refuses with no_voice", async () => {
  const { rt, cleanup } = await voicelessRuntime()
  try {
    const res = await post(`${rt.url}/api/plugins/gots/speak`, "Hello", rt.key)
    assert.equal(res.status, 503)
    const error = (await res.json()).error
    assert.equal(error.code, "no_voice")
    assert.match(error.message, /voice/i)
  } finally {
    await cleanup()
  }
})

test("TTS route 6: the profile route answers with that profile's key and refuses another profile's key", async () => {
  const { rt, cleanup } = await voiceRuntime()
  try {
    const url = `${rt.url}/api/plugins/gots/p/codex/speak`
    const ok = await post(url, "Hello from codex.", rt.codexKey)
    assert.equal(ok.status, 200)
    assert.equal(ok.headers.get("content-type"), "audio/wav")
    assert.equal(Buffer.from(await ok.arrayBuffer()).toString(), "RIFF-route-wav")

    const refused = await post(url, "Hello from codex.", rt.key)
    assert.equal(refused.status, 401)
    assert.equal((await refused.json()).error.code, "unauthorized")
  } finally {
    await cleanup()
  }
})

test("TTS route 7: /info lists speak for the default and each named profile", async () => {
  const { rt, cleanup } = await voiceRuntime()
  try {
    const info = await fetch(`${rt.url}/api/plugins/gots/info`, {
      headers: { Authorization: `Bearer ${rt.key}` },
    })
    assert.equal(info.status, 200)
    assert.ok((await info.json()).features.includes("speak"), "the default profile offers speak")

    const codex = await fetch(`${rt.url}/api/plugins/gots/p/codex/info`, {
      headers: { Authorization: `Bearer ${rt.codexKey}` },
    })
    assert.equal(codex.status, 200)
    assert.ok((await codex.json()).features.includes("speak"), "a named profile offers speak")
  } finally {
    await cleanup()
  }
})

test("TTS route 8: surrounding whitespace does not push valid words past the body cap", async () => {
  const { rt, said, cleanup } = await voiceRuntime()
  try {
    const block = "🙂".repeat(SPEAK_MAX_CHARS)
    const padded = await post(`${rt.url}/api/plugins/gots/speak`, `${block}\n`, rt.key)
    assert.equal(padded.status, 200)
    assert.equal(await readFile(said, "utf8"), block)

    const spaced = await post(
      `${rt.url}/api/plugins/gots/speak`,
      `Hello${" ".repeat(SPEAK_MAX_BODY_BYTES - 5)}`,
      rt.key,
    )
    assert.equal(spaced.status, 200)
    assert.equal(await readFile(said, "utf8"), "Hello")
  } finally {
    await cleanup()
  }
})

async function doctorReport(root, env) {
  const home = path.join(root, ".gots")
  await runLink({
    home,
    url: "https://box.example",
    origins: [],
    detectAgents: async () => [{ kind: "claude", path: "/usr/bin/claude", version: "2.1.358" }],
  })
  await chmod(configPath(home), 0o600)
  await chmod(keysPath(home), 0o600)
  return runDoctor({
    home,
    userHome: root,
    port: 8765,
    nodeVersion: "22.23.5",
    detectAgents: async () => [{ kind: "claude", path: "/usr/bin/claude", version: "2.1.358" }],
    checkGit: async () => "git version 2.43.0",
    fetchFn: async () => new Response(JSON.stringify({ ok: true }), { status: 200 }),
    env,
  })
}

test("TTS doctor 1: doctor names the voice tool it found", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "gots-cli-tts-doctor-"))
  try {
    const bin = path.join(root, "bin")
    const name = process.platform === "darwin" ? "say" : "espeak-ng"
    const { file } = await fakeEngine(bin, name)

    const report = await doctorReport(root, { PATH: bin })
    const check = report.checks.find((c) => c.name === "tts")
    assert.ok(check)
    assert.equal(check.level, "ok")
    assert.ok(check.detail.includes(name))
    assert.ok(check.detail.includes(file))
    assert.ok(formatDoctor(report).includes(file))
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test("TTS doctor 2: doctor warns when PATH has no voice tool", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "gots-cli-tts-doctor-"))
  try {
    const empty = path.join(root, "empty")
    await mkdir(empty, { recursive: true })

    const report = await doctorReport(root, { PATH: empty })
    const check = report.checks.find((c) => c.name === "tts")
    assert.ok(check)
    assert.equal(check.level, "warn")
    assert.match(check.detail, /voice/i)
    assert.equal(report.ok, true)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
