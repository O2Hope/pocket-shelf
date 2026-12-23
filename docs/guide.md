# Pocket Shelf user guide

**[Follow the step-by-step guide](https://o2hope.github.io/pocket-shelf/guide.html)** from installing Pocket Shelf to opening your games on the 3DS. For offline use, open [site/guide.html](../site/guide.html) in a browser from your local checkout.

[Download and install](../README.md#downloads) · [Recover an interrupted install](#recover-an-interrupted-sd-installation) · [Report an issue](https://github.com/O2Hope/pocket-shelf/issues/new/choose)

## Library

Choose a folder or drop individual .cia files. The desktop app scans watched folders recursively at startup and every 6.5 seconds while visible. Stopping a watch keeps the entries. Missing files can be relinked in Game details. Importing files never copies or renames them.

The app reads the title ID from the package header and TMD. It downloads regional catalogs from [3dsdb](https://github.com/hax0kartik/3dsdb) and requests cover images by region and product code from [GameTDB](https://www.gametdb.com/3DS/downloads). Coverage varies. The catalog cache lasts a week. Covers, custom edits, original paths and the saved IP live in the app data directory. Replace artwork with a local JPEG, PNG or WebP under 5 MB. Manual edits survive rescans. Use **Rescan library** to retry missing artwork.

## Sending files

Select the checkboxes on the covers. Click a cover to inspect it without changing your selection.

The library shows free space and total capacity for the selected SD card. With multiple drives, choose one beside the storage bar. The dark bar shows current usage and the cyan segment estimates the space your selected CIA files would take. A red shortage is a warning in the library because the card may already contain some games. Drive information refreshes every six seconds while browsing, on focus and on rescan.

**Install on SD** refines the estimate using the game metadata when available. It excludes skipped games, includes the installer's safety margin, and checks temporary space before counting space recovered by replacing a game. Retry estimates include space recovered from verified partial files. If metadata is unavailable the preview uses the CIA size. The installer rechecks available space before writing. **Copy for FBI** only estimates copying the packages.

Once a transfer starts, press Escape, click the dialog's X, or choose **Hide** to browse the library. The bottom bar tracks the current batch even if you change your selection. Use **Details** or **View QR code** to reopen it. Keep the main Pocket Shelf window open until the transfer finishes.

### Install on SD

Quick installation changes the console's title database. Back up the entire SD first. Use a spare card to check compatibility with your console. The illustrated menus are schematic.

1. Select local base game CIAs on the PC, one per title. Choose **Install on SD** and select an initialized FAT32 card with a single console and data folder. The console needs Homebrew Launcher.
2. Follow the setup guide below. Select a folder containing your own console's `movable.sed` and `boot9.bin`, plus `seeddb.bin` for games that need it. Pocket Shelf protects each profile with Windows DPAPI, macOS Keychain or a Linux Secret Service keyring. Unlock the system keyring before opening a profile. The helper temporarily materializes these files in a private working directory for each request. Keep the original files private.
3. Review the list. Existing titles are skipped by default. **Reinstall** replaces files after backing up the title on the PC. Check available space on both devices. Quick installs cannot be canceled during writes. Keep the SD connected until the guide says to eject it.
4. Safely eject the card. Insert the SD with the 3DS powered off. Start Homebrew Launcher and run **custom-install-finalize** once for the batch. Check the games open from HOME before confirming in Pocket Shelf. The desktop app cannot observe console success.

Profiles and backups live in the app’s local data directory under `app.pocketshelf.desktop/QuickInstall`. Look in `%LOCALAPPDATA%` on Windows, `~/Library/Application Support` on macOS or `$XDG_DATA_HOME` (normally `~/.local/share`) on Linux. **Update profile** replaces the matching profile. Backups remain until manually removed. Installation backups contain the databases, the previous pending file if present and full title folders for reinstalls.

### Recover an interrupted SD installation

Pocket Shelf blocks normal window closure during quick writes. **Hide** keeps the operation running. Forced termination, a development rebuild, a disconnected reader or a power loss can still interrupt it. If your system reports disk errors, stop writing, back up the card and check the reader and card before retrying.

1. After restarting, choose **Review last batch** with no games selected. For older batches, select the original games and choose **Install on SD**. Use the same PC, user account and card. Reviewing never starts an install. If the helper is still running, leave the card connected and recheck later.
2. Check each title. **Pending on 3DS** means the game is prepared. You can finish it separately or after retrying the other games. **Installed** games are skipped unless you request a reinstall.
3. **Retry unfinished games** restarts each unfinished CIA from the beginning. It leaves other titles alone. Recognized staging files are copied into a new local `backups` subfolder under `partial` and verified before removal from the card. **Clean temporary files only** does this separately after confirmation. Allow enough space on the PC.
4. **Review SD** means a conflict remains, such as missing title data or a possible save in a temporary directory. These titles are excluded from automatic recovery. Keep the card and backups intact. Avoid mixing databases and game folders from different snapshots. Do not remove an `in-progress.json` record to bypass a warning.

### First-time setup

The guide opens automatically for an unconfigured card. On an existing profile, choose **Install on SD → Setup guide**. The check reports nonempty files by name. It cannot verify that the console runs the launcher.

- **Homebrew Launcher.** On an existing Luma3DS setup, check for `boot.3dsx` at the top level of the SD. If missing, extract it from the [official hbmenu release ZIP](https://github.com/devkitPro/3ds-hbmenu/releases/latest) and place it beside the Nintendo 3DS folder. Choose **Refresh drives**. The guide includes [Rosalina instructions](https://github.com/LumaTeam/Luma3DS/wiki/Rosalina) for opening the launcher through Download Play without a HOME Menu icon.

### Import an existing console backup

Use files from the same 3DS that initialized this card. If you used GodMode9 for your backup, see the [official GodMode9 project](https://github.com/d0k3/GodMode9) for general documentation.

1. In **Install on SD → Setup guide**, choose **Check profile files**. Pocket Shelf checks `gm9/out` on the selected card for `movable.sed` and `boot9.bin`. Some games also need `seeddb.bin`.
2. Choose the source of your backup.
   - **On the SD card**, choose **Use files from this SD** if the required files are present.
   - **On your computer**, put copies of the individual files together in one private folder. Choose **Choose profile folder** and select that folder. “Missing here” refers only to the card.
3. Unlock your system keyring if prompted. Wait for **Profile matched** before reviewing the games. To add `seeddb.bin` later, choose **Update profile** and select the folder containing all three files.

Keep backup files private. If you only have an `essential.exefs` archive or a SysNAND image, keep it intact. Pocket Shelf needs individual files for a profile. You can still use **Copy for FBI** without a profile.

### Other transfers

Choose **Cancel transfer** to stop copying or sending.

- **Copy for FBI.** Choose this option under **Install on SD** for the traditional workflow. Confirm the correct drive and free space. Each batch goes to a new numbered folder under /cias/. Wait for the copy to finish and eject the drive safely. Open the folder on the console in [FBI](https://wiki.hacks.guide/wiki/3DS:FBI), select the current directory and install all CIAs. Allow extra space for installation. If interrupted, completed files stay in the batch. Inspect that folder before retrying.
- **Saved console.** On the same trusted private network, open FBI → Remote Install → Receive URLs over the network. Enter the displayed console IPv4 address, send, then confirm in FBI. Update the saved address if it changes.
- **QR code.** Open Remote Install → Scan QR Code and scan the displayed code. Confirm each batch before advancing. Choose one game per code if the camera struggles. A VPN or multiple network adapters may cause the wrong PC address to be selected.

The local HTTP links are temporary bearer links. Anyone who obtains a link on the LAN can download that selected file while the session is active. The listener closes on cancellation, completion or after two hours. Use a trusted LAN. Wi-Fi progress measures data served by the PC. Check the console for the installation result.

