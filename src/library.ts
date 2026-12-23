import { invoke, isTauri } from "@tauri-apps/api/core";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { open } from "@tauri-apps/plugin-dialog";
import { useEffect, useRef, useState } from "react";
export const native = isTauri();
export type Game = {
  id: string;
  path: string;
  name: string;
  publisher: string;
  tid: string;
  size: number;
  region: string;
  code: string;
  missing: boolean;
  edited: boolean;
};
type Library = { games: Game[]; folders: string[]; ip: string };
export const size = (bytes: number) =>
  bytes >= 1024 ** 3
    ? (bytes / 1024 ** 3).toFixed(2) + " GB"
    : (bytes / 1024 ** 2).toFixed(1) + " MB";
export const fileName = (path: string) => path.split(/[\\/]/).pop();
export function useLibrary() {
  const [lib, set] = useState<Library>({ games: [], folders: [], ip: "" });
  const artCache = useRef(new Set<string>());
  const [art, setArt] = useState<Record<string, string>>({});
  const [error, warn] = useState("");
  const [drag, hover] = useState(false);
  const [loading, busy] = useState(native);
  const pending = useRef(false);
  const tried = useRef(new Set<string>());
  const db = useRef<Promise<Record<string, Partial<Game>>> | null>(null);
  const queue = useRef(Promise.resolve());
  function fail(e: unknown) {
    warn(String(e));
  }
  async function change(action: string, id: string, value: string) {
    set(await invoke<Library>("change", { action, id, value }));
  }
  async function cover(id: string, data?: string, auto = false) {
    const url = await invoke<string>("cover", { id, data, auto });
    if (url) {
      artCache.current.add(id);
      setArt((a) => ({ ...a, [id]: url }));
    }
    return !!url;
  }
  async function match(g: Game) {
    const cached = artCache.current.has(g.id);
    if (!g.tid || (cached && (g.code || g.edited))) return;
    db.current ??= invoke("catalog");
    const entry = (await db.current!)[g.tid];
    if (!entry?.name) return;
    if (!g.code)
      await change(
        "auto",
        g.id,
        JSON.stringify({ ...g, ...entry, publisher: entry.publisher || "" }),
      );
    if (!cached && entry.code?.length === 4) {
      const data = await invoke<string>("artwork", {
        code: entry.code,
        region: entry.region,
      }).catch(() => "");
      if (data) await cover(g.id, data, true);
    }
  }
  async function scan(paths: string[] = [], manual = false) {
    if (!native) {
      warn("Start Pocket Shelf in Tauri to access desktop files.");
      return;
    }
    if (!paths.length && pending.current) return;
    pending.current = true;
    if (manual) {
      tried.current.clear();
      db.current = null;
    }
    try {
      const next = await invoke<Library>("scan", { paths });
      set(next);
      for (const g of next.games) {
        const key = g.id + g.tid;
        if (tried.current.has(key)) continue;
        tried.current.add(key);
        const local = cover(g.id).catch(fail);
        queue.current = queue.current
          .then(async () => {
            await local;
            await match(g);
          })
          .catch(fail);
      }
    } catch (e) {
      fail(e);
    } finally {
      pending.current = false;
      busy(false);
    }
  }
  useEffect(() => {
    if (!native) return;
    scan();
    const timer = setInterval(() => {
      if (!document.hidden) scan();
    }, 6500);
    const listener = getCurrentWebview().onDragDropEvent(({ payload: p }) => {
      hover(p.type === "enter" || p.type === "over");
      if (p.type === "drop") {
        const paths = p.paths.filter((x) => /\.cia$/i.test(x));
        if (paths.length) scan(paths);
        else warn("Drop .cia files here. Use Add folder to watch a folder.");
      }
    });
    return () => {
      clearInterval(timer);
      listener.then((off) => off());
    };
  }, []);
  async function add(folder: boolean) {
    if (!native) return scan();
    try {
      const paths = await open({
        multiple: true,
        directory: folder,
        ...(folder
          ? {}
          : { filters: [{ name: "3DS packages", extensions: ["cia"] }] }),
      });
      if (paths?.length) await scan(paths);
    } catch (e) {
      fail(e);
    }
  }
  async function relink(id: string) {
    const path = await open({
      filters: [{ name: "3DS packages", extensions: ["cia"] }],
    });
    if (path) await change("relink", id, path);
  }
  return {
    lib,
    art,
    loading,
    drag,
    error,
    warn,
    fail,
    scan,
    add,
    change,
    cover,
    relink,
  };
}
export type Shelf = ReturnType<typeof useLibrary>;
