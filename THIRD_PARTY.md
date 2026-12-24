# Third-party components

The [Pocket Shelf MIT license](LICENSE) applies to original project code. Third-party code and assets retain their own terms.

- [custom-install 2.1 and custom-install-finalize](https://github.com/ihaveamac/custom-install/releases/tag/v2.1) by Ian Burgwin. The [MIT notice](installer/custom-install-LICENSE.md) is also included in the worker.
- [save3ds](https://github.com/wwylele/save3ds) by Weiyi Wang. The worker includes the [MIT license](installer/save3ds-LICENSE). Windows uses the bundled executable from custom-install. Other platforms compile v1.4.0 without FUSE mounting.
- Nunito and Nunito Sans are locally hosted through Fontsource under the SIL Open Font License. See [Nunito](site/Nunito-LICENSE.txt) and [Nunito Sans](site/Nunito-Sans-LICENSE.txt).
- UI SDK is distributed under [Apache 2.0](docs/UI-SDK-LICENSE). React, Lucide, Motion, QRCode, Tauri and other dependencies retain their respective licenses. Versions are recorded in [npm](package-lock.json), [Cargo](src-tauri/Cargo.lock) and [Python](installer/requirements.txt) lockfiles.
- [3dsdb](https://github.com/hax0kartik/3dsdb) and [GameTDB](https://www.gametdb.com/) supply optional metadata and cover lookups. The website demo uses three US cover thumbnails from GameTDB ([Mario Kart 7](https://art.gametdb.com/3ds/cover/US/AMKE.jpg), [Ocarina of Time 3D](https://art.gametdb.com/3ds/cover/US/AQEE.jpg) and [Pokémon X](https://art.gametdb.com/3ds/cover/US/EKJE.jpg)). The artwork belongs to its respective owners.
