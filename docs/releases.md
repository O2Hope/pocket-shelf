# Publishing Pocket Shelf

The [Desktop workflow](../.github/workflows/release.yml) checks pull requests and builds native packages on Windows x64, Apple silicon macOS (arm64) and Linux x64. A push to `main` publishes a uniquely tagged preview only after all three jobs succeed. A failed build leaves the previous downloads in place. Manual test runs build artifacts only.

## Promote a tested build

1. Check the commit, workflow results, file names and SHA-256 checksums. Keep the exact binaries that passed the checks. For a new version update package.json, both lockfiles, Cargo.toml and tauri.conf.json before building.
2. In GitHub Releases edit the selected preview, point a new version tag at the **same commit**, retain all three packages and checksums, clear the prerelease flag and mark the release as latest. State which platforms are beta and list any hardware checks still outstanding. Keep earlier stable releases available.
3. Check the [website](https://o2hope.github.io/pocket-shelf/) and README links in a signed-out browser. Windows and Linux use GitHub’s latest release URLs. The Mac download and its checksums are pinned to the first Apple silicon preview. When promoting the first arm64 release, switch both to the latest release URLs in the README, homepage and guide. Confirm the downloaded hashes and that a new preview leaves the featured downloads unchanged.

The first launch uses automated verification. Windows is stable and macOS and Linux remain beta. Moving a beta to stable requires a separate review of its platform behavior and documentation.

## Hardware checklist

Use your own files, a spare initialized FAT32 card and a verified backup. Record results separately for each OS and the exact tag.

- Check drive detection, available space, card removal and remount. Copy two batches and verify that completed files and previous folders survive.
- Verify profile setup after restart, skipping existing games, backup creation and finalization in Homebrew Launcher. Check saves and launch from HOME.
- Test interrupted work with synthetic fixtures. Never deliberately disconnect a card during a database write.
- On a trusted LAN test QR codes, a saved console address, cancellation and a dropped connection. Check the result in FBI independently of the byte count.
