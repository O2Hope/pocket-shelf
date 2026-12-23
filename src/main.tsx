import { useState, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { Checkbox, CheckboxIndicator } from "@ui-sdk/react/checkbox";
import {
  Select,
  SelectTrigger,
  SelectContent,
  SelectItem,
  SelectItemIndicator,
  SelectValue,
} from "@ui-sdk/react/select";
import { Modal } from "./Modal";
import { MotionConfig, motion, AnimatePresence } from "motion/react";
import {
  Check,
  ListChecks,
  Search,
  Plus,
  FolderPlus,
  FolderOpen,
  FilePlus2,
  X,
  Settings2,
  RefreshCw,
  Wifi,
  HardDrive,
  Gamepad2,
  ImagePlus,
  ArrowUpDown,
  ArrowDownAZ,
  Clock3,
  Database,
  AlertCircle,
  Camera,
  ChevronDown,
  Trash2,
} from "lucide-react";
import { useLibrary, type Shelf, type Game, size, fileName } from "./library";
import { Transfer } from "./Transfer";
import { LibraryStorage } from "./Storage";
import { recoveryKey } from "./QuickSD";
import consoleArt from "./console.png";
import icon from "../icon.svg";
import "@fontsource-variable/nunito/index.css";
import "@fontsource-variable/nunito-sans/index.css";
import "./style.css";

const sortOptions = [
  { value: "Name", icon: ArrowDownAZ },
  { value: "Recent", icon: Clock3 },
  { value: "Size", icon: Database },
];

function Cover({ game: g, url }: { game: Game; url?: string }) {
  return url ? (
    <img src={url} alt="" />
  ) : (
    <span
      className="fallback"
      style={{
        background:
          "linear-gradient(150deg, hsl(" +
          ((g.name.charCodeAt(0) * 47) % 360) +
          " 65% 52%), #194281)",
      }}
    >
      <Gamepad2 />
      <b>{g.name}</b>
    </span>
  );
}
function Details({
  game: g,
  shelf: s,
  close,
  remove,
}: {
  game: Game;
  shelf: Shelf;
  close: () => void;
  remove?: () => void;
}) {
  const [draft, update] = useState<Game | null>(null);
  const [image, setImage] = useState("");
  async function save() {
    if (!draft?.name.trim()) return;
    try {
      if (image) await s.cover(g.id, image);
      await s.change("edit", g.id, JSON.stringify(draft));
      update(null);
    } catch (e) {
      s.fail(e);
    }
  }
  return (
    <motion.aside
      initial={{ x: 40, opacity: 0 }}
      animate={{ x: 0, opacity: 1 }}
      exit={{ x: 40, opacity: 0 }}
      transition={{ duration: 0.18 }}
    >
      <div className="row">
        <b>Game details</b>
        <button
          className="circle ml-auto"
          aria-label="Close details"
          onClick={close}
        >
          <X />
        </button>
      </div>
      <div className="detailArt">
        <Cover game={g} url={image || s.art[g.id]} />
      </div>
      {draft ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
        >
          <label className="btn photo">
            <ImagePlus />
            Replace cover
            <input
              aria-label="Choose cover"
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                if (file.size > 5e6)
                  return s.warn("Choose a cover under 5 MB.");
                const reader = new FileReader();
                reader.onload = () => setImage(String(reader.result));
                reader.readAsDataURL(file);
              }}
            />
          </label>
          {(["name", "region", "publisher"] as const).map((k) => (
            <label className="capitalize" key={k}>
              {k}
              <input
                required={k === "name"}
                value={draft[k]}
                onChange={(e) => update({ ...draft, [k]: e.target.value })}
              />
            </label>
          ))}
          <div className="row">
            <button
              type="button"
              onClick={() => {
                update(null);
                setImage("");
              }}
            >
              Cancel
            </button>
            <button className="primary" disabled={!draft.name.trim()}>
              Save
            </button>
          </div>
        </form>
      ) : (
        <>
          <h2>{g.name}</h2>
          <p>{g.publisher}</p>
          <dl>
            {[
              ["File size", size(g.size)],
              ["Region", g.region || "Unknown"],
              ["Title ID", g.tid || "Unavailable"],
            ].map(([k, v]) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd>{v}</dd>
              </div>
            ))}
          </dl>
          <small className="path">{g.path}</small>
          {g.missing && (
            <button
              className="wide primary"
              onClick={() => s.relink(g.id).catch(s.fail)}
            >
              Locate file
            </button>
          )}
          <button className="wide" onClick={() => update(g)}>
            <Camera />
            Edit details
          </button>
          <button
            className="wide removeGame"
            disabled={!remove}
            onClick={remove}
          >
            <Trash2 /> Remove from library
          </button>
        </>
      )}
    </motion.aside>
  );
}
function App() {
  const s = useLibrary();
  const { games, folders } = s.lib;
  const [filter, search] = useState("");
  const [order, sort] = useState("Name");
  const [panel, inspect] = useState("");
  const [modal, open] = useState("");
  const [selected, select] = useState<string[]>([]);
  const [sdPath, chooseSD] = useState("");
  const [driveRefresh, refreshDrives] = useState(0);
  const [removing, setRemoving] = useState<Game[]>([]);
  const [saving, setSaving] = useState(false);
  const [batch, snapshot] = useState<{ games: Game[]; title: string } | null>(
    null,
  );
  const detail = games.find((g) => g.id === panel);
  const selectedIds = new Set(selected);
  const chosen = games.filter((g) => selectedIds.has(g.id));
  const [lastBatch, remember] = useState<string[]>(readBatch);
  function readBatch(): string[] {
    try {
      const ids = JSON.parse(localStorage.getItem(recoveryKey) ?? "[]");
      return Array.isArray(ids) ? ids : [];
    } catch {
      return [];
    }
  }
  const recoverable = games.filter(
    (g) => lastBatch.includes(g.id) && !g.missing,
  );
  const visible = games
    .filter((g) =>
      [g.name, g.tid, g.publisher, fileName(g.path)]
        .join(" ")
        .toLowerCase()
        .includes(filter.trim().toLowerCase()),
    )
    .sort((a, b) =>
      order === "Name"
        ? a.name.localeCompare(b.name)
        : order === "Size"
          ? b.size - a.size
          : 0,
    );
  if (order === "Recent") visible.reverse();
  const available = visible.filter((g) => !g.missing && g.size > 0);
  const allSelected =
    available.length > 0 && available.every((g) => selectedIds.has(g.id));
  function toggleVisible() {
    const ids = new Set(available.map((g) => g.id));
    select((old) =>
      allSelected
        ? old.filter((id) => !ids.has(id))
        : [...new Set([...old, ...ids])],
    );
  }
  const close = () => open("");
  function askRemove(items: Game[]) {
    setRemoving(items);
    open("Remove from library?");
  }
  async function removeGames() {
    const ids = removing.map((game) => game.id);
    setSaving(true);
    try {
      await s.change("remove", "", JSON.stringify(ids));
      select((old) => old.filter((id) => !ids.includes(id)));
      if (ids.includes(panel)) inspect("");
      setRemoving([]);
      close();
    } catch (e) {
      s.fail(e);
    } finally {
      setSaving(false);
    }
  }
  function picker(folder: boolean) {
    close();
    s.add(folder);
  }
  function transfer(type: string) {
    snapshot({ games: chosen, title: type });
    open(type);
  }
  useEffect(() => {
    function escape(e: KeyboardEvent) {
      if (e.key === "Escape" && !modal) inspect("");
    }
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, [modal]);
  const empty = !games.length;
  const missing = chosen.some((g) => g.missing || !g.size);
  return (
    <MotionConfig reducedMotion="user">
      <header>
        <div className="brand">
          <img src={icon} alt="" />
          Pocket Shelf
        </div>
        <div className="search">
          <Search />
          <input
            type="search"
            placeholder="Search games"
            aria-label="Search games"
            value={filter}
            onChange={(e) => search(e.target.value)}
          />
        </div>
        <button
          className="circle"
          aria-label="Library settings"
          title="Library settings"
          onClick={() => open("Library settings")}
        >
          <Settings2 />
        </button>
        <button className="primary" onClick={() => open("Add games")}>
          <Plus />
          Add games
          <ChevronDown size={16} />
        </button>
      </header>
      <main>
        <section>
          <div className="toolbar">
            <h1>Library</h1>
            <span className="count">{games.length}</span>
            {!empty && (
              <button
                className="link selectAll"
                disabled={!available.length}
                title={
                  allSelected
                    ? "Deselect all available games in this view"
                    : "Select all available games in this view"
                }
                onClick={toggleVisible}
              >
                <ListChecks aria-hidden="true" />
                {allSelected ? "Deselect all" : "Select all"}
              </button>
            )}
            {!batch && (
              <LibraryStorage
                path={sdPath}
                pick={chooseSD}
                games={chosen}
                refresh={driveRefresh}
              />
            )}
            <button
              className="circle ml-auto"
              title="Rescan library"
              aria-label="Rescan library"
              onClick={() => {
                refreshDrives((n) => n + 1);
                s.scan([], true);
              }}
            >
              <RefreshCw className={s.loading ? "animate-spin" : ""} />
            </button>
            <Select
              items={sortOptions.map((o) => o.value)}
              value={order}
              onValueChange={(value) => {
                if (value) sort(value);
              }}
            >
              <SelectTrigger className="sort" aria-label="Sort games">
                <ArrowUpDown aria-hidden="true" />
                <SelectValue />
                <ChevronDown aria-hidden="true" />
              </SelectTrigger>
              <SelectContent
                className="sortList"
                side="bottom"
                align="end"
                sideOffset={9}
              >
                {sortOptions.map(({ value, icon: Icon }) => (
                  <SelectItem key={value} className="sortOption" value={value}>
                    <Icon aria-hidden="true" />
                    {value}
                    <SelectItemIndicator className="sortCheck">
                      <Check aria-hidden="true" />
                    </SelectItemIndicator>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {empty ? (
            <div className="empty">
              <img src={consoleArt} alt="" />
              <h2>
                {s.loading
                  ? "Opening your library…"
                  : folders.length
                    ? "No games found yet"
                    : "Start your collection"}
              </h2>
              <p>Drop .cia files here or choose a folder to watch.</p>
              <div className="row">
                <button className="primary" onClick={() => picker(true)}>
                  <FolderPlus />
                  Add folder
                </button>
                <button onClick={() => picker(false)}>
                  <FilePlus2 />
                  Choose files
                </button>
              </div>
            </div>
          ) : visible.length ? (
            <div className="gridShelf">
              {visible.map((g) => {
                const on = selectedIds.has(g.id);
                return (
                  <article key={g.id} className={on ? "chosen" : ""}>
                    <button
                      className="tile"
                      aria-label={"Details for " + g.name}
                      aria-expanded={panel === g.id}
                      onClick={() => inspect(panel === g.id ? "" : g.id)}
                    >
                      <span className="case">
                        <Cover game={g} url={s.art[g.id]} />
                      </span>
                      <strong title={g.name}>{g.name}</strong>
                      <small>
                        {g.missing ? "File missing" : size(g.size)}
                        {g.region ? "  ·  " + g.region : ""}
                      </small>
                    </button>
                    <Checkbox
                      className="tick"
                      aria-label={"Select " + g.name}
                      checked={on}
                      onCheckedChange={(v) =>
                        select((old) =>
                          v ? [...old, g.id] : old.filter((id) => id !== g.id),
                        )
                      }
                    >
                      <CheckboxIndicator>
                        <Check />
                      </CheckboxIndicator>
                    </Checkbox>
                  </article>
                );
              })}
            </div>
          ) : (
            <div className="empty">
              <h2>No matching games</h2>
              <button onClick={() => search("")}>Clear search</button>
            </div>
          )}
        </section>
        <AnimatePresence>
          {detail && (
            <Details
              key={detail.id}
              game={detail}
              shelf={s}
              close={() => inspect("")}
              remove={
                batch?.games.some((g) => g.id === detail.id)
                  ? undefined
                  : () => askRemove([detail])
              }
            />
          )}
        </AnimatePresence>
      </main>
      {!batch && !chosen.length && recoverable.length > 0 && (
        <footer>
          <HardDrive />
          <b>Last SD batch · {recoverable.length} available</b>
          <button
            className="primary ml-auto"
            onClick={() => {
              snapshot({ games: recoverable, title: "Install on SD" });
              open("Install on SD");
            }}
          >
            Review last batch
          </button>
          <button
            className="link"
            onClick={() => {
              localStorage.removeItem(recoveryKey);
              remember([]);
            }}
          >
            Dismiss
          </button>
        </footer>
      )}
      {!batch && chosen.length > 0 && (
        <motion.footer initial={{ y: 50 }} animate={{ y: 0 }}>
          <b>{chosen.length} selected</b>
          <span>{size(chosen.reduce((a, g) => a + g.size, 0))}</span>
          <button className="link" onClick={() => select([])}>
            Clear
          </button>
          <button className="removeGame" onClick={() => askRemove(chosen)}>
            <Trash2 />
            Remove
          </button>
          {missing && <small>Missing or empty files</small>}
          <button
            className="ml-auto"
            disabled={missing}
            onClick={() => transfer("Install on SD")}
          >
            <HardDrive />
            Install on SD
          </button>
          <button
            className="primary"
            disabled={missing}
            onClick={() => transfer("Send to 3DS")}
          >
            <Wifi />
            Send to 3DS
          </button>
        </motion.footer>
      )}
      {batch && (
        <Transfer
          preferredDrive={sdPath}
          chooseSD={chooseSD}
          title={batch.title}
          visible={modal === batch.title}
          shelf={s}
          games={batch.games}
          hide={close}
          reopen={() => open(batch.title)}
          finish={(success) => {
            close();
            remember(readBatch());
            if (success)
              select((old) =>
                old.filter((id) => !batch.games.some((g) => g.id === id)),
              );
            snapshot(null);
          }}
        />
      )}
      {modal && modal !== batch?.title && (
        <Modal
          title={modal}
          close={() => {
            if (!saving) close();
          }}
        >
          {modal === "Remove from library?" ? (
            <>
              <p>
                {removing.length === 1 ? (
                  <strong>{removing[0].name}</strong>
                ) : (
                  <strong>{removing.length} games</strong>
                )}{" "}
                will be removed from Pocket Shelf. Your files will stay on disk.
              </p>
              <ul className="removalList">
                {removing.map((g) => (
                  <li key={g.id}>
                    <small className="path">{g.path}</small>
                  </li>
                ))}
              </ul>
              <p>
                Folder scans will skip these paths. To restore a game, drag its
                .cia file here or use Choose files.
              </p>
              <div className="row">
                <button disabled={saving} onClick={close}>
                  Cancel
                </button>
                <button
                  className="confirmRemove"
                  disabled={saving}
                  onClick={removeGames}
                >
                  <Trash2 />
                  {saving ? "Removing…" : "Remove"}
                </button>
              </div>
            </>
          ) : modal === "Library settings" ? (
            <>
              <h3>Watched folders</h3>
              {!folders.length && <p>No folders added.</p>}
              {folders.map((path) => (
                <div key={path} className="row folder">
                  <FolderOpen />
                  <small className="path">{path}</small>
                  <button
                    className="circle ml-auto"
                    title="Stop watching"
                    aria-label="Stop watching"
                    onClick={() => s.change("unwatch", "", path).catch(s.fail)}
                  >
                    <X />
                  </button>
                </div>
              ))}
              <button className="wide" onClick={() => picker(true)}>
                <FolderPlus />
                Add folder
              </button>
              <p>
                Stopping a watch keeps existing games in your library. Your
                original files stay in place.
              </p>
              <h3>Saved console</h3>
              <p>{s.lib.ip || "Use Send to 3DS to save a console address."}</p>
              <small>
                Artwork from GameTDB · www.gametdb.com
                <br />
                Title data from hax0kartik/3dsdb
              </small>
            </>
          ) : (
            <>
              <button className="wide primary" onClick={() => picker(true)}>
                <FolderPlus />
                Watch a folder
              </button>
              <p>New .cia files appear automatically.</p>
              <button className="wide" onClick={() => picker(false)}>
                <FilePlus2 />
                Choose files
              </button>
              <p>Or drop files into your library. Originals stay in place.</p>
            </>
          )}
        </Modal>
      )}
      {s.drag && (
        <div className="drop">
          <FolderPlus />
          Drop .cia files to add games
        </div>
      )}
      {s.error && (
        <div role="alert" className="toast">
          <AlertCircle />
          {s.error}
          <button
            aria-label="Dismiss"
            className="circle"
            onClick={() => s.warn("")}
          >
            <X />
          </button>
        </div>
      )}
    </MotionConfig>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
