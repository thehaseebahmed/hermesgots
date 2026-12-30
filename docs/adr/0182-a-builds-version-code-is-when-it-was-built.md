# A build's version code is the moment it was built

Two tester channels reach phones now: a merge to `main` uploads its debug APK to the default testers
group, and a release tag uploads its signed release APK to a second group named by
`FIREBASE_RELEASE_TESTER_GROUPS`. A phone can hold a build from either. Android installs an APK over
another only when its `versionCode` is equal or higher, so with two channels the number has to mean
"this build is newer than that one", not "this build is a 0.1.0".

The two schemes before this did not meet that. A release's code was packed out of its version —
`major·10⁶ + minor·10⁴ + patch·100 + stage`, ten thousand or so for this app — and a merge's was
`github.run_number`, a few thousand and climbing by one per push. So every release outranked every
merge, and once `run_number` passed the release's code a merge build could no longer install over the
release a tester had just been sent; with the release now also distributed, that is a phone stranded
on whichever channel's number happened to be higher.

**Every build's `versionCode` is the whole minutes since the Unix epoch at the moment it was built.**
A release derives nothing from its version. The two workflows mint it the same way, through one leaf
(`.github/scripts/build-code.mjs`), in the step before the packaging one — as late as the build allows,
so the number stands at the minute the build started rather than the minute the job did. A build still
running when a later one starts can still finish with an older code; what the step removes is the
minutes of installing and linting that used to widen that window to the whole job. The version still names
the release, and the release gate still refuses a version that did not move, because a release is a
record of what changed; it is only the install order that is now the clock's.

Minutes because a version code must fit under Android's ceiling of 2,100,000,000 and keep increasing.
Seconds since 1970 reach that ceiling in 2036; minutes reach it four thousand years from now, and cost
only that two builds started in one minute share a number. Every code either old scheme produced is
far below a 2026 minute — about 29.9 million — so the changeover is a jump upward: the first build
after this installs over whatever a tester holds, and nothing built afterwards can undercut it from
either channel. The reverse direction would not have been safe.

The version comparison is no longer a second grammar: `.github/scripts/release.mjs` reads versions
through the app's own `app/src/lib/version-compare.ts`, as the plugin check and the charm's firmware row
already did, so a prerelease is ordered one way everywhere. A gate verdict on a word prerelease
therefore follows semver's words rather than the number after one — `1.2.3-rc.1` following
`1.2.3-beta.5` is an increase — and that is a deliberate change of verdict, not a refactor. The local
copy it replaced packed a version into a four-part order — sound only while no minor or patch exceeded
99, a bound the release workflow enforced for the formula's sake — and it read a prerelease's trailing
number rather than its words. With the formula gone the bound goes too, and the comparison is what
still has to be able to say `1.0.100` comes after `1.0.99`.

## Considered options

- **A reserved band for merge builds, above every release code** (`1,000,000,000 + run_number`).
  Rejected: it fixes one direction only. The merge then always installs over a release, but a release
  can never install over a merge — the same stranding, mirrored — and a phone in both groups still
  needs an uninstall to cross.
- **Keeping the packed comparison — a version as `major·10⁶ + minor·10⁴ + patch·100 + stage` — and the
  minor/patch ≤ 99 refusal.** Rejected: it constrains
  versions for an encoding's sake once nothing reads install order out of the version. A comparison
  over parts costs a few lines and its test.
- **A counter kept outside the run** — a cache entry or a tag, incremented per build. Rejected: state
  the CI has to own and race between two workflows that can run at once, against a clock that needs no
  storage.
- **A code that folds the build minute together with `run_number`.** Rejected: it makes the number
  depend on two clocks, and the tie it fixes (two builds in one minute) is not one an install cares
  about.
- **Leaving both codes alone and requiring the two groups to hold disjoint people.** Rejected by the
  user: a phone in both groups is an ordinary case, not a misconfiguration.
- **Distributing a release to the default group as well.** Rejected: the two groups are different
  audiences, and a release reaching the testers' group would duplicate the merge channel.

## Consequences

- Two builds started in the same minute carry the same code. They still install over each other —
  Android refuses a lower code, not an equal one — so what is lost is the distinction between them,
  and the run log is what tells them apart.
- A release page cannot state its APK's code: the tag is cut before the build exists, and writing the
  number back later would make the page two writers for one fact. The build prints it.
- Re-running a refused publish mints a newer code than the release it re-publishes, which is what
  makes the re-published APK install over the one that shipped from the tag before it.
- The code is no longer derivable from the version. Anyone reading it out of an installed app is
  reading a moment, not a release; the version name beside it is the release.
- A build made in 2026 outranks every build made before this change, so no tester has to uninstall.
