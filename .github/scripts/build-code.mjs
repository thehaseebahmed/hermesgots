//   node .github/scripts/build-code.mjs           (a step: appends ANDROID_VERSION_CODE to $GITHUB_ENV, prints it)
//   node .github/scripts/build-code.mjs --print   (a hand build: prints it, appends nothing)
//
// Android refuses to install an APK whose code is lower than the one on the device.
// docs/adr/0182-a-builds-version-code-is-when-it-was-built.md
import { appendFileSync } from "node:fs"
import { pathToFileURL } from "node:url"

/** The greatest `versionCode` Google Play allows. A code past it is refused rather than handed on. */
const CEILING = 2100000000

/** The whole minutes an instant stands at since the Unix epoch. */
export function buildCode(instant) {
  const minutes = Math.floor(instant.getTime() / 60000)
  if (minutes > CEILING) {
    throw new RangeError(
      `a build minute of ${minutes} is past the greatest versionCode Google Play allows (${CEILING})`,
    )
  }
  return minutes
}

function main(argv) {
  let code
  try {
    code = buildCode(new Date())
  } catch (error) {
    console.log(`::error::${error.message}`)
    process.exit(1)
  }
  if (!argv.includes("--print")) {
    if (!process.env.GITHUB_ENV) {
      console.log(
        "::error::build-code.mjs ran outside a workflow, with no GITHUB_ENV to append to: a hand build " +
          "takes the code with --print, since a number nothing reads is a build with the wrong code",
      )
      process.exit(1)
    }
    appendFileSync(process.env.GITHUB_ENV, `ANDROID_VERSION_CODE=${code}\n`)
  }
  console.log(code)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  main(process.argv.slice(2))
