# Contributing to Pocket Shelf

Start with the [issue forms](https://github.com/O2Hope/pocket-shelf/issues/new/choose). Use invented game names and synthetic data in examples. Keep changes focused and include a regression test for fixes.

## Local development

Install Node 24, stable Rust, [uv](https://docs.astral.sh/uv/) and the [Tauri 2 prerequisites](https://v2.tauri.app/start/prerequisites/) for your platform. Windows needs MSVC build tools, the Windows SDK and WebView2. macOS needs Xcode command line tools. Linux needs WebKitGTK 4.1 development files, libarchive-tools (bsdtar), librsvg, patchelf and AppIndicator development files. The [desktop workflow](.github/workflows/release.yml) lists Ubuntu packages.

```sh
npm ci
npm run tauri dev
```

Tauri starts Vite and packages the native worker. For browser layout work use `npm run dev` on port 1420. File dialogs, local storage and transfers require the desktop runtime.

The build hook runs `node installer/build.mjs`. It creates a Python 3.11 environment under `src-tauri/target/quick`, installs hash-locked dependencies, verifies upstream files and embeds the packaged worker. Unix builds compile save3ds without mounting support. Run the hook before direct Cargo builds. Refresh Python locks with the command at the top of `installer/requirements.txt`.

## Checks before a pull request

- `npm test` runs Rust tests. Run `cargo fmt --manifest-path src-tauri/Cargo.toml` after Rust changes.
- `npm run build` checks types and bundles the UI. On Windows, `npm run test:ui` also runs Edge with a mocked bridge. Inspect screenshots in `.test-data/`, including the 760 × 560 layout. Format changed frontend files with Prettier.
- After building the worker, run `src-tauri/target/quick/env/Scripts/python.exe -B installer/test_worker.py` on Windows or `src-tauri/target/quick/env/bin/python -B installer/test_worker.py` on Unix.
- For bridge changes run both Rust and UI checks. Exercise focus, Escape, reduced motion, transfer progress after hiding the dialog and late events from old jobs.
- Preview the static site by serving `site/` over HTTP. Verify narrow screens, keyboard selection, sample storage totals and download targets.

Describe the affected platforms, tests and remaining hardware gaps in the pull request. Keep private data, test captures, builds and local databases out of Git. Commit both lockfiles.
