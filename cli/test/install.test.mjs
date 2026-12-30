import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import test from "node:test"
import { fileURLToPath } from "node:url"

const script = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "install.sh")
const SHA = "c0ffee0".padEnd(40, "1")
const FEATURE = "feed000".padEnd(40, "2")

async function tool(dir, name, body) {
  const file = path.join(dir, name)
  await writeFile(file, `#!/usr/bin/env bash\n${body}\n`)
  await chmod(file, 0o755)
}

/**
 * Stand-ins for node's version, npm and git on PATH, each recording its call. The fake npm packs a
 * file and installs a gots whose build knows no commit, as a tarball from GitHub does.
 */
async function fakeTools({
  nodeVersion = "22.12.0",
  published = "",
  writable = true,
  prefixExists = true,
} = {}) {
  const root = await mkdtemp(path.join(os.tmpdir(), "gots-install-"))
  const bin = path.join(root, "bin")
  const prefix = path.join(root, "prefix")
  const home = path.join(root, "home")
  const log = path.join(root, "calls.log")
  await mkdir(bin, { recursive: true })
  if (prefixExists) await mkdir(path.join(prefix, "lib", "node_modules"), { recursive: true })
  await mkdir(home, { recursive: true })
  if (!writable) await chmod(path.join(prefix, "lib"), 0o555)
  const realNode = process.execPath
  await tool(
    bin,
    "node",
    `if [ "$1" = "-p" ]; then echo "${nodeVersion}"; exit 0; fi\nexec "${realNode}" "$@"`,
  )
  await tool(
    bin,
    "git",
    `echo "git $*" >> "${log}"
if [ "$1" = "ls-remote" ]; then
  # Each ref has its own commit, and only the refs matching the pattern are printed, as git does.
  printf '%s\\tHEAD\\n%s\\trefs/heads/main\\n%s\\trefs/heads/feature\\n' "${SHA}" "${SHA}" "${FEATURE}" |
    awk -v want="$3" '$2 == want || $2 ~ ("/" want "$")'
fi`,
  )
  const pkg = path.join(prefix, "lib", "node_modules", "@hermesgots", "cli")
  await tool(
    bin,
    "npm",
    `echo "npm $*" >> "${log}"
case "$1" in
  view) if [ -n "${published}" ]; then echo "${published}"; else echo "npm error code E404" >&2; exit 1; fi ;;
  prefix) echo "${prefix}" ;;
  root) echo "${prefix}/lib/node_modules" ;;
  pack)
    while [ $# -gt 0 ]; do [ "$1" = "--pack-destination" ] && dest="$2"; shift; done
    echo "> prepare"; echo "tgz" > "$dest/hermesgots-cli-0.1.0.tgz" ;;
  install)
    mkdir -p "${pkg}/cli/dist" "${prefix}/bin"
    echo '{"version":"0.1.0","commit":null,"builtAt":"2026-12-26T11:40:00.000Z"}' > "${pkg}/cli/dist/build-info.json"
    printf '#!/usr/bin/env bash\\n[ "$1" = "--version" ] && echo "Gots CLI v0.1.0"\\n' > "${prefix}/bin/gots"
    chmod +x "${prefix}/bin/gots" ;;
esac`,
  )
  const run = (env = {}) =>
    spawnSync("bash", [script], {
      encoding: "utf8",
      env: {
        PATH: `${bin}:${prefix}/bin:/usr/bin:/bin`,
        HOME: home,
        TMPDIR: root,
        ...env,
      },
    })
  return {
    run,
    home,
    pkg,
    calls: async () => (await readFile(log, "utf8").catch(() => "")).trim().split("\n"),
    cleanup: async () => {
      await chmod(path.join(prefix, "lib"), 0o755).catch(() => {})
      await rm(root, { recursive: true, force: true })
    },
  }
}

test("before npm publishing it packs the commit GitHub names now and records it", async () => {
  const tools = await fakeTools()
  try {
    const result = tools.run()
    assert.equal(result.status, 0, result.stderr)
    const calls = await tools.calls()
    assert.ok(calls.includes("npm view @hermesgots/cli version"))
    assert.ok(calls.includes("git ls-remote https://github.com/thehaseebahmed/hermesgots.git HEAD"))
    const pack = calls.find((c) => c.startsWith("npm pack"))
    assert.match(
      pack,
      new RegExp(`^npm pack --allow-git=all github:thehaseebahmed/hermesgots#${SHA} `),
    )
    assert.ok(
      calls.some((c) => /^npm install -g --ignore-scripts \S+hermesgots-cli-0\.1\.0\.tgz$/.test(c)),
    )
    const info = JSON.parse(await readFile(path.join(tools.pkg, "cli", "dist", "build-info.json")))
    assert.equal(info.commit, "c0ffee0")
    assert.match(result.stdout, /Gots CLI v0\.1\.0/)
    assert.match(result.stdout, /gots link --url/)
    assert.doesNotMatch(result.stdout, /isn't on your PATH/)
  } finally {
    await tools.cleanup()
  }
})

test("GOTS_REF installs a branch, and running it again installs over the copy", async () => {
  const tools = await fakeTools({ published: "9.9.9" })
  try {
    assert.equal(tools.run({ GOTS_REF: "feature" }).status, 0)
    const again = tools.run({ GOTS_REF: "feature" })
    assert.equal(again.status, 0, again.stderr)
    const calls = await tools.calls()
    assert.equal(
      calls.some((c) => c.startsWith("npm view")),
      false,
      "a ref skips npm",
    )
    assert.equal(calls.filter((c) => c.startsWith("npm install -g")).length, 2)
    assert.ok(
      calls.includes("git ls-remote https://github.com/thehaseebahmed/hermesgots.git feature"),
    )
    assert.ok(
      calls.some((c) => c.includes(`github:thehaseebahmed/hermesgots#${FEATURE} `)),
      "the branch's own commit was packed",
    )
  } finally {
    await tools.cleanup()
  }
})

test("once published it installs from npm and mentions an installed service", async () => {
  const tools = await fakeTools({ published: "9.9.9" })
  try {
    await mkdir(path.join(tools.home, ".config", "systemd", "user"), { recursive: true })
    await writeFile(path.join(tools.home, ".config", "systemd", "user", "gots.service"), "")
    const result = tools.run()
    assert.equal(result.status, 0, result.stderr)
    const calls = await tools.calls()
    assert.ok(calls.includes("npm install -g @hermesgots/cli@9.9.9"))
    assert.equal(
      calls.some((c) => c.startsWith("npm pack")),
      false,
    )
    assert.match(result.stdout, /gots service install' to restart it/)
  } finally {
    await tools.cleanup()
  }
})

test("an old Node or a prefix it can't write stops before installing, and says why", async () => {
  const old = await fakeTools({ nodeVersion: "22.11.9" })
  try {
    const result = old.run()
    assert.equal(result.status, 1)
    assert.match(result.stderr, /needs Node\.js 22\.12\.0 or newer, and this is 22\.11\.9/)
    assert.equal(
      (await old.calls()).some((c) => c.startsWith("npm install")),
      false,
    )
  } finally {
    await old.cleanup()
  }

  if (process.getuid?.() === 0) return // root writes anywhere, so there is nothing to refuse
  const locked = await fakeTools({ writable: false })
  try {
    const result = locked.run()
    assert.equal(result.status, 1)
    assert.match(result.stderr, /can't write to/)
    assert.match(result.stderr, /npm config set prefix/)
    assert.equal(
      (await locked.calls()).some((c) => c.startsWith("npm install")),
      false,
    )
  } finally {
    await locked.cleanup()
  }
})

test("Node 24 passes the version check", async () => {
  const tools = await fakeTools({ nodeVersion: "24.1.0" })
  try {
    assert.equal(tools.run().status, 0)
  } finally {
    await tools.cleanup()
  }
})

test("a prefix npm names but hasn't made yet is made, not refused", async () => {
  // As after `npm config set prefix ~/.npm-global`, which creates nothing.
  const tools = await fakeTools({ prefixExists: false })
  try {
    const result = tools.run()
    assert.equal(result.status, 0, result.stderr)
    assert.ok((await tools.calls()).some((c) => c.startsWith("npm install -g")))
  } finally {
    await tools.cleanup()
  }
})
