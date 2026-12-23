# Working on Pocket Shelf

Pocket Shelf is a desktop app for Windows, macOS and Linux for browsing local Nintendo 3DS `.cia` files and transferring selected games to an SD card or FBI over Wi-Fi. See [PRODUCT.md](PRODUCT.md) for scope, [DESIGN.md](DESIGN.md) for the visual direction and [README.md](README.md) for setup and device workflows.

## Run and verify

Run commands from the repository root in PowerShell. Use Node 24 and the platform Tauri prerequisites listed in the README. Run `npm ci` on a fresh checkout.

| Task | Command | What to check |
| --- | --- | --- |
| Run the desktop app | `npm run tauri dev` | Real file dialogs, SQLite, drive detection and network transfers |
| Preview the frontend | `npm run dev` | Layout and styling on port 1420. Desktop commands require Tauri. |
| Check frontend changes | `npm run test:ui` | TypeScript, production build and Edge smoke tests. Inspect screenshots in `.test-data/`. |
| Check Rust changes | `npm test` | Library, file copy, cancellation and FBI packet tests |
| Build the standalone executable | `npm run tauri -- build --no-bundle` | `src-tauri/target/release/pocket-shelf.exe` with the default Cargo target directory |

Run the checks relevant to the change. For changes across the Tauri bridge, run both test suites. The UI tests simulate native commands and events in `ui-test.mjs`. Report real SD card and 3DS checks separately, including any that remain unverified.

## Where to make changes

- **Library and selection.** `src/main.tsx` owns browsing, selection and the batch snapshot. `src/library.ts` handles polling, drops and metadata lookups. `src-tauri/src/library.rs` stores the library and covers in SQLite.
- **Transfers.** `src/Transfer.tsx` owns progress and QR state. `src-tauri/src/transfer.rs` manages sessions, drive discovery and HTTP delivery. `src-tauri/src/files.rs` handles title IDs, FBI packets and SD copies.
- **Desktop bridge.** Register commands in `src-tauri/src/main.rs`. Keep Rust payloads, TypeScript types and test doubles in sync. Review `src-tauri/capabilities/default.json` before adding permissions.
- **Interface.** Reuse UI SDK controls, `src/Modal.tsx` and the styles in `src/style.css`. Check keyboard focus, Escape, reduced motion and the minimum window size of 760 × 560. Keep Vite's watcher exclusion for `src-tauri` so it leaves Cargo's locked build files alone.

## Behaviors to preserve

- Import by reference. Removing a game must leave the original file intact. Watched folders skip removed paths until explicit reimport. Preserve custom artwork and edits across scans and relinking.
- Existing SQLite records contain serialized library data. When adding fields, supply compatible defaults or a migration and test loading an older record.
- Opening a cover changes the details panel. Checkboxes change selection. Once a transfer starts, keep its batch independent of subsequent selection changes.
- Closing the transfer dialog must keep the job and progress listeners alive. Reopening it restores the QR code and progress. Match events by job ID so stale events cannot update a later transfer.
- Copy each SD batch into a new numbered folder. Keep earlier batches and completed files intact. Test interruptions with synthetic files in a temporary directory.
- Serve only the selected files for the active session. Keep temporary URLs out of logs. Report bytes served separately from installation success, which the user confirms in FBI.

## Repository hygiene

Format touched frontend files with Prettier and Rust with `cargo fmt --manifest-path src-tauri/Cargo.toml`. Keep both dependency lockfiles tracked. Keep ROMs, local databases, test captures, logs and packaged builds out of Git.
