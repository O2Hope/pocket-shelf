# Pocket Shelf

[![Desktop builds](https://github.com/O2Hope/pocket-shelf/actions/workflows/release.yml/badge.svg)](https://github.com/O2Hope/pocket-shelf/actions/workflows/release.yml)
[![MIT license](https://img.shields.io/badge/license-MIT-007cae)](LICENSE)

**Pre-install Nintendo 3DS games directly onto your SD card from your PC.** Pick a batch by cover, check available space and choose **Install on SD**. Finish the whole batch once on your 3DS with `custom-install-finalize`. [Read the setup guide](docs/guide.md#install-on-sd).

**[Visit the website](https://o2hope.github.io/pocket-shelf/)** · [Step-by-step user guide](https://o2hope.github.io/pocket-shelf/guide.html) · [Local guide](docs/guide.md) · [Release notes](https://github.com/O2Hope/pocket-shelf/releases) · [Report a problem](https://github.com/O2Hope/pocket-shelf/issues/new/choose)

<p align="center">
  <a href="https://o2hope.github.io/pocket-shelf/#library">
    <img src="docs/library-demo.png" width="606" alt="Pocket Shelf demo with Mario Kart 7 and Ocarina of Time 3D selected, Pokémon X available, and an estimated 960 MB left on the SD card.">
  </a>
  <br>
  <a href="https://o2hope.github.io/pocket-shelf/#library">Try the interactive library</a> · Open a cover for details or tick a corner to see the space estimate change.
</p>

## PC pre-installation vs. FBI over Wi-Fi

**16.3× as fast in one published test** · Pokémon Ultra Moon (about 3.45 GB) took **2 min 58 s** to pre-install on a PC versus **48 min 14 s** to install over Wi-Fi with FBI. Both runs used Class 10 UHS-I microSD cards.

[![Elapsed times for Pokémon Ultra Moon. PC with Class 10 UHS-I microSD, 2 min 58 s. PC with Class 4 SD, 15 min 15 s. FBI over Wi-Fi on New 3DS with Class 10 UHS-I microSD, 48 min 14 s.](site/timings.svg)](https://gbatemp.net/threads/custom-install-install-cias-to-a-nintendo-3ds-sd-card-entirely-on-pc.551496/)

Pocket Shelf uses custom-install to prepare your SD card. [Its developer’s benchmark](https://gbatemp.net/threads/custom-install-install-cias-to-a-nintendo-3ds-sd-card-entirely-on-pc.551496/) compared PC pre-installation with FBI over Wi-Fi on a New 3DS. **PC times exclude finalization on the 3DS.** The ratio compares 2,894 seconds with 178 seconds. Pocket Shelf’s own backup and verification steps can add time. Your card, reader and network also affect results.

## Downloads

| Platform | Channel | Install |
| --- | --- | --- |
| [Windows x64](https://github.com/O2Hope/pocket-shelf/releases/latest/download/Pocket-Shelf-Windows-x64.exe) | Stable | Run the installer. Requires WebView2. |
| [macOS Apple silicon (arm64)](https://github.com/O2Hope/pocket-shelf/releases/download/preview-51488406823/Pocket-Shelf-macOS-arm64-beta.dmg) | Beta | Open the disk image and drag Pocket Shelf to Applications. Use the [Mac preview checksums](https://github.com/O2Hope/pocket-shelf/releases/download/preview-51488406823/SHA256SUMS). |
| [Linux x64](https://github.com/O2Hope/pocket-shelf/releases/latest/download/Pocket-Shelf-Linux-x64-beta.AppImage) | Beta | Make the AppImage executable in file properties, then launch it. Install FUSE 2 if needed. |

Packages lack verified publisher certificates and Apple notarization. Windows or macOS may warn or block launch. Check the source and compare the file’s SHA-256 with the Mac preview checksums above or [SHA256SUMS for Windows and Linux](https://github.com/O2Hope/pocket-shelf/releases/latest/download/SHA256SUMS). Keep system protections enabled. Previews are available separately on the [releases page](https://github.com/O2Hope/pocket-shelf/releases).

Linux uses `lsblk` from util-linux for mounted drives, `curl` for cover lookups and an unlocked Secret Service keyring for guided installs. Allow removable volume access on macOS. All builds include the installer helper.

## Choose a transfer method

Choose **Add games** or drop local `.cia` files into the window. Pocket Shelf watches folders and leaves originals intact when you remove titles. Open a cover to inspect it and tick the corners to select a batch.

1. **Pre-install on PC.** Back up your SD card and choose **Install on SD**. Follow the [guided setup](docs/guide.md#install-on-sd), safely eject the card and run the finalizer once in Homebrew Launcher.
2. For a simple SD transfer, choose **Install on SD → Copy for FBI**. Eject the card safely and install the numbered batch using FBI on your 3DS.
3. For Wi-Fi, use **Send to 3DS** and FBI’s Remote Install on the same trusted network. Use a QR code or save the console’s local address. Confirm the installation in FBI. The desktop progress bar measures bytes sent.

**Before guided installation**, back up the whole card. [Install on SD](docs/guide.md#install-on-sd) modifies title databases and requires your own console files and an on-console finalization step. After an interruption, [review the batch](docs/guide.md#recover-an-interrupted-sd-installation) before retrying. Automated tests use synthetic cards. Physical SD writes, save preservation, finalization and FBI installs still need real hardware verification on each OS.

## Data and privacy

Library data, edits and covers stay in local SQLite storage. Automatic lookups contact 3dsdb and GameTDB for catalogs and artwork. Temporary Wi-Fi links grant access to the selected files while active. Keep QR codes, links and profiles private. [Report security problems privately](SECURITY.md).

## Development

[Build, test and contribute](CONTRIBUTING.md) · [Release process](docs/releases.md) · [Design](DESIGN.md) · [Third-party notices](THIRD_PARTY.md)

Pocket Shelf is an independent [MIT-licensed](LICENSE) project. It includes no games or console keys. Use only content you have permission to use. Nintendo and Nintendo 3DS are trademarks of Nintendo. This project is unaffiliated with Nintendo.
