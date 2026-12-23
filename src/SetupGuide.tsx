import { useState, useRef, type ReactNode } from "react";
import { Copy, FolderOpen, QrCode } from "lucide-react";

export type Checklist = {
  launcher: boolean;
  movable: boolean;
  boot9: boolean;
  seeddb: boolean;
  archive: boolean;
};

function Reference({ url, label }: { url: string; label: string }) {
  const [message, setMessage] = useState("");
  const [image, setImage] = useState("");
  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setMessage("Link copied. Paste it in your browser.");
    } catch {
      setMessage("Select the address above and press Ctrl+C.");
    }
  }
  async function qr() {
    if (image) {
      setImage("");
      return;
    }
    try {
      const code = await import("qrcode");
      setImage(await code.default.toDataURL(url, { margin: 4, width: 176 }));
    } catch {
      setMessage("Use the address above instead.");
    }
  }
  return (
    <div className="setupSource">
      <b>{label}</b>
      <span className="path">{url}</span>
      <div>
        <button className="link" onClick={copy}>
          <Copy />
          Copy link
        </button>
        <button className="link" onClick={qr}>
          <QrCode />
          {image ? "Hide QR" : "Show QR"}
        </button>
      </div>
      <small role="status">{message}</small>
      {image && <img src={image} alt={"Scan to open " + label} />}
    </div>
  );
}

export function LauncherHelp() {
  return (
    <details>
      <summary>No Homebrew Launcher icon?</summary>
      <ol>
        <li>
          With the SD inserted and <strong>boot.3dsx</strong> at its root, open
          Download Play. Wait for the Nintendo 3DS and Nintendo DS buttons.
        </li>
        <li>
          Press <b>L + ↓ on the D-pad + SELECT</b> together. This is the default
          Luma3DS shortcut for Rosalina.
        </li>
        <li>
          Choose <b>Miscellaneous options</b>, then{" "}
          <b>Switch the hb. title to the current app</b>. Press B to back out of
          Rosalina.
        </li>
        <li>
          Press HOME, close Download Play with X and confirm. Open it again. The
          Homebrew Launcher should list apps from the 3ds folder.
        </li>
      </ol>
      <Reference
        label="Luma3DS · Rosalina"
        url="https://github.com/LumaTeam/Luma3DS/wiki/Rosalina"
      />
    </details>
  );
}

export function SetupGuide({
  files,
  path,
  art,
  setup,
  back,
  initialFiles,
}: {
  files?: Checklist;
  path: string;
  art: ReactNode;
  setup: (folder?: string) => void;
  back?: () => void;
  initialFiles: boolean;
}) {
  const [profile, showProfile] = useState(initialFiles);
  const folder = path.startsWith("/")
    ? path.replace(/\/$/, "") + "/gm9/out"
    : path.replaceAll("/", "\\") + "gm9\\out";
  const section = useRef<HTMLElement>(null);
  function changeStep(next: boolean) {
    showProfile(next);
    section.current?.focus();
    section.current?.closest('[role="dialog"]')?.scrollTo(0, 0);
  }
  const both = files?.movable && files.boot9;
  return (
    <section
      ref={section}
      tabIndex={-1}
      className="quickGuide setupSteps"
      aria-label="Setup guide"
    >
      {!profile ? (
        <>
          <b>1 of 2 · Homebrew Launcher</b>
          {art}
          {files ? (
            <p role="status">
              <strong>{path}boot.3dsx</strong>{" "}
              {files.launcher
                ? "found. Open Homebrew Launcher on the 3DS to check it works."
                : "wasn’t found. Get the launcher below before finishing on the console."}
            </p>
          ) : (
            <p>
              Use the FAT32 card from a 3DS already running Luma3DS. Choose the
              drive above to check its files.
            </p>
          )}
          <details open={files?.launcher === false}>
            <summary>Get the launcher on your SD</summary>
            <ol>
              <li>
                On your PC, open the release page below. Under Assets, download
                the <b>3ds-hbmenu</b> ZIP and extract it.
              </li>
              <li>
                Copy <b>boot.3dsx</b> to the top level of the SD, beside the
                Nintendo 3DS folder. Leave boot.firm alone. Choose Refresh
                drives to check again.
              </li>
              <li>
                Safely eject the SD. Insert it with the 3DS powered off, then
                start the console. Power off again before returning the SD to
                your PC.
              </li>
            </ol>
            <Reference
              label="Official Homebrew Launcher releases"
              url="https://github.com/devkitPro/3ds-hbmenu/releases/latest"
            />
          </details>
          <LauncherHelp />
          <button className="primary wide" onClick={() => changeStep(true)}>
            Check profile files
          </button>
        </>
      ) : (
        <>
          <b>2 of 2 · Console profile</b>
          <p>
            {files
              ? "Checked " + folder + " on this SD."
              : "Choose your console’s SD above to check gm9/out."}
          </p>
          <ul>
            {(["movable", "boot9", "seeddb"] as const).map((key) => (
              <li key={key}>
                <strong>
                  {key === "movable" ? "movable.sed" : key + ".bin"}
                </strong>
                <span>
                  {files?.[key]
                    ? "Found"
                    : key === "seeddb"
                      ? "Optional"
                      : files
                        ? "Missing here"
                        : "Required"}
                </span>
              </li>
            ))}
          </ul>
          {files?.archive && !both && (
            <p role="status">
              Found essential.exefs. Keep this backup intact. Pocket Shelf needs
              the individual files.
            </p>
          )}
          <details>
            <summary>Where should I look?</summary>
            <p>
              In File Explorer, search your own console backups for each
              filename. Copy the two required files into one private folder.
              Include seeddb.bin if a title needs it.
            </p>
            <p>
              GodMode9 backups may contain only essential.exefs and a SysNAND
              image. Renaming them won’t work. Never share profile files or use
              another console’s files. If you don’t have them, choose Copy for
              FBI below.
            </p>
          </details>
          <small>
            Profiles are checked against the SD and protected by your system
            account.
          </small>
          {path && (
            <>
              {both && (
                <button className="wide primary" onClick={() => setup(folder)}>
                  Use files from this SD
                </button>
              )}
              <button
                className={both ? "link" : "wide primary"}
                onClick={() => setup()}
              >
                <FolderOpen />
                Choose profile folder
              </button>
            </>
          )}
          <button className="link" onClick={() => changeStep(false)}>
            Back
          </button>
        </>
      )}
      {back && (
        <button className="link" onClick={back}>
          Return to games
        </button>
      )}
    </section>
  );
}
