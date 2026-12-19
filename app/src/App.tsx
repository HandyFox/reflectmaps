import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { api, isCancelled, type Bbox, type CatalogRegion, type Hit, type ImportReport, type Progress, type RouteOption, type Status } from "./api";
import { Directions, MAX_POINTS, type AvoidOptions } from "./components/Directions";
import { SavedPlaces } from "./components/SavedPlaces";
import { useUserData } from "./userData";
import { Downloads } from "./components/Downloads";
import { DownloadIcon, MoonIcon, PrintIcon, RouteIcon, SearchIcon, SunIcon } from "./components/Icons";
import { PrintDialog, type PrintJob } from "./components/PrintDialog";
import { ResultsList } from "./components/ResultsList";
import { ScopePicker } from "./components/ScopePicker";
import { nextSearchSeq, SearchProgressLine, useSearchProgress } from "./components/SearchBox";
import { loadScope, saveScope, scopeStates, statesNear, type SearchScope } from "./searchScope";
import type { SnapshotPin } from "./map/snapshot";
import { PlaceCard } from "./components/PlaceCard";
import { SearchBox } from "./components/SearchBox";
import { zoomFor } from "./format";
import { MapController, type View } from "./map/MapController";
import { getLightStyle, saveLightStyle, type Flavor, type LightStyle } from "./map/style";
import { Settings } from "./components/Settings";

type Tab = "search" | "directions" | "downloads";
type Menu = { lat: number; lon: number; x: number; y: number };

const US_VIEW: View = { center: [-96.5, 38.6], zoom: 3.6 };

function loadView(): View {
  try {
    const v = JSON.parse(localStorage.getItem("rm.view") ?? "");
    if (Array.isArray(v.center) && typeof v.zoom === "number") return v;
  } catch {
    /* first run */
  }
  return US_VIEW;
}

function pointHit(lat: number, lon: number, name = "Dropped pin"): Hit {
  return {
    id: `pt:${lat},${lon}`,
    kind: "coordinates",
    name,
    label: `${lat.toFixed(5)}, ${lon.toFixed(5)}`,
    category: "",
    lat,
    lon,
    source: "",
    score: 0,
    approximate: false,
  };
}

/** Names a map point after the nearest address or place, if one is close. */
async function namePoint(lat: number, lon: number): Promise<Hit> {
  const r = await api.reverse(lat, lon).catch(() => null);
  if (r && (r.distance_km ?? 99) < 0.25) return { ...r, lat, lon, id: `pt:${lat},${lon}` };
  return pointHit(lat, lon);
}

export default function App() {
  const mapEl = useRef<HTMLDivElement>(null);
  const ctrl = useRef<MapController | null>(null);
  const [tab, setTab] = useState<Tab>("search");
  const [flavor, setFlavor] = useState<Flavor>(() => (localStorage.getItem("rm.flavor") as Flavor) || "light");
  const [lightStyle, setLightStyle] = useState<LightStyle>(getLightStyle);
  const [status, setStatus] = useState<Status | null>(null);
  const [progress, setProgress] = useState<Record<string, Progress>>({});
  const [place, setPlace] = useState<Hit | null>(null);
  const [waypoints, setWaypoints] = useState<(Hit | null)[]>([null, null]);
  const [avoid, setAvoid] = useState<AvoidOptions>({ avoid_tolls: false, avoid_highways: false, avoid_ferries: false });
  const [routes, setRoutes] = useState<RouteOption[]>([]);
  const [selected, setSelected] = useState(0);
  const [routing, setRouting] = useState(false);
  const [routeError, setRouteError] = useState<string | null>(null);
  const [menu, setMenu] = useState<Menu | null>(null);
  const [toasts, setToasts] = useState<{ id: number; text: string }[]>([]);
  const [online, setOnline] = useState(navigator.onLine);
  const [importing, setImporting] = useState(false);
  const [importReport, setImportReport] = useState<ImportReport | null>(null);
  const [catalogStamp, setCatalogStamp] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [printJob, setPrintJob] = useState<PrintJob | null>(null);
  const user = useUserData();
  const extras = { history: user.history, places: user.places, onForget: user.forget, onClearHistory: user.clearHistory };
  const [saveIntent, setSaveIntent] = useState<string | null>(null);
  const [showStars, setShowStarsState] = useState(() => localStorage.getItem("rm.stars") !== "0");
  const setShowStars = (v: boolean) => {
    setShowStarsState(v);
    localStorage.setItem("rm.stars", v ? "1" : "0");
  };
  const [scope, setScopeState] = useState<SearchScope>(loadScope);
  const [viewBox, setViewBox] = useState<Bbox | null>(null);
  const [results, setResults] = useState<{ query: string; hits: Hit[]; scoped: boolean } | null>(null);
  const [resultsBusy, setResultsBusy] = useState(false);
  const [hoverId, setHoverId] = useState<string | null>(null);
  const [routeProgress, setRouteProgress] = useState<{ done: number; total: number } | null>(null);
  const resultsSeq = useRef(0);
  const resultsProgress = useSearchProgress("results", resultsSeq, resultsBusy);
  const scopeRef = useRef(scope);
  scopeRef.current = scope;
  const statusRef = useRef(status);
  statusRef.current = status;
  const setScope = (s: SearchScope) => {
    setScopeState(s);
    saveScope(s);
  };
  /** States the search boxes read right now (null = all). */
  const searchStates = useCallback(
    () => scopeStates(scopeRef.current, statusRef.current?.installed.regions ?? {}, ctrl.current?.bounds() ?? null),
    [],
  );

  const notify = useCallback((text: string) => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t, { id, text }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 5000);
  }, []);

  const near = useCallback((): [number, number] => ctrl.current?.center() ?? [38.6, -96.5], []);

  const refreshStatus = useCallback(async () => {
    const s = await api.status();
    setStatus(s);
    return s;
  }, []);

  // ---- importing pack files (from a USB drive, for example) ----
  const runImport = useCallback(
    async (paths: string[]) => {
      if (!paths.length) return;
      setTab("downloads");
      setImporting(true);
      setImportReport(null);
      try {
        const r = await api.importPacks(paths);
        setImportReport(r);
        if (r.catalog_updated) setCatalogStamp((n) => n + 1);
        const s = await refreshStatus();
        ctrl.current?.reloadTiles();
        const bbox = r.first_region ? s.installed.regions[r.first_region]?.bbox : null;
        if (bbox) ctrl.current?.fitBbox(bbox);
        const n = r.imported.length;
        notify(n ? `Imported ${n} pack${n === 1 ? "" : "s"}` : r.already.length ? "Those packs are already installed" : "Nothing was imported");
      } catch (e) {
        setImportReport({ imported: [], skipped: [String(e)], already: [], warnings: [], catalog_updated: false });
      } finally {
        setImporting(false);
      }
    },
    [notify, refreshStatus],
  );

  // Files or folders dropped anywhere on the window are imported.
  useEffect(() => {
    const un = getCurrentWebview().onDragDropEvent((e) => {
      const p = e.payload;
      if (p.type === "enter" || p.type === "over") setDragging(true);
      else if (p.type === "leave") setDragging(false);
      else if (p.type === "drop") {
        setDragging(false);
        runImport(p.paths);
      }
    });
    return () => {
      un.then((f) => f());
    };
  }, [runImport]);

  // ---- map setup ----
  useEffect(() => {
    if (!mapEl.current) return;
    const c = new MapController(mapEl.current, flavor, loadView());
    ctrl.current = c;
    c.onMove = (v) => {
      localStorage.setItem("rm.view", JSON.stringify(v));
      setViewBox(c.bounds());
    };
    c.map.once("load", () => setViewBox(c.bounds()));
    c.onResultHover = (id) => setHoverId(id);
    c.onContextMenu = (lat, lon, x, y) => setMenu({ lat, lon, x, y });
    c.onRouteClick = (id) => setSelected(id);
    c.onPoiClick = async (name, lat, lon) => {
      const around = statesNear(statusRef.current?.installed.regions ?? {}, [lon, lat, lon, lat]);
      const hits = await api.search(name, [lat, lon], 5, around.length ? around : null, "poi", nextSearchSeq()).catch(() => []);
      const h = hits.find((x) => (x.distance_km ?? 99) < 0.3);
      setPlace(h ?? { ...pointHit(lat, lon, name), kind: "place" });
      setTab("search");
    };
    refreshStatus().then((s) => {
      if (Object.keys(s.installed.regions).length === 0) setTab("downloads");
    });
    const un = api.onProgress((p) => setProgress((cur) => ({ ...cur, [`${p.region}:${p.component}`]: p })));
    const unRoute = api.onRouteProgress((p) => setRouteProgress(p));
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    return () => {
      un.then((f) => f());
      unRoute.then((f) => f());
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
      c.destroy();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    ctrl.current?.setFlavor(flavor);
    localStorage.setItem("rm.flavor", flavor);
    document.documentElement.dataset.theme = flavor;
  }, [flavor]);

  useEffect(() => {
    saveLightStyle(lightStyle);
    ctrl.current?.setLightStyle(lightStyle);
  }, [lightStyle]);

  useEffect(() => {
    ctrl.current?.showPlace(tab === "search" ? place : null);
  }, [place, tab]);

  // ---- search results on the map ----
  useEffect(() => {
    ctrl.current?.setResults(tab === "search" && results ? results.hits : [], place?.id ?? null);
  }, [results, place, tab]);
  useEffect(() => {
    ctrl.current?.hoverResult(hoverId);
  }, [hoverId]);

  const runResults = async (query: string, everywhere = false) => {
    const my = nextSearchSeq();
    resultsSeq.current = my;
    setResultsBusy(true);
    setPlace(null);
    const list = everywhere ? null : searchStates();
    try {
      const hits = await api.search(query, near(), 20, list, "results", my);
      if (my !== resultsSeq.current) return;
      setResults({ query, hits, scoped: list !== null });
      if (hits.length) ctrl.current?.fitHits(hits, zoomFor(hits[0].kind));
    } catch (e) {
      if (my === resultsSeq.current && !isCancelled(e)) notify(String(e));
    } finally {
      if (my === resultsSeq.current) setResultsBusy(false);
    }
  };

  useEffect(() => {
    if (!ctrl.current) return;
    ctrl.current.onResultClick = (id) => {
      const h = results?.hits.find((x) => x.id === id);
      if (h) {
        setPlace(h);
        user.remember([h]);
        setTab("search");
      }
    };
  }, [results]);

  // ---- address book on the map ----
  useEffect(() => {
    ctrl.current?.setSaved(showStars ? user.places.map((p) => ({ id: p.id, name: p.name, lat: p.hit.lat, lon: p.hit.lon })) : []);
    if (ctrl.current) {
      ctrl.current.onSavedClick = (id) => {
        const p = user.places.find((x) => x.id === id);
        if (!p) return;
        setPlace({ ...p.hit, name: p.name, label: p.hit.name !== p.name ? [p.hit.name, p.hit.label].filter(Boolean).join(", ") : p.hit.label });
        setResults(null);
        setTab("search");
      };
    }
  }, [user.places, showStars]);

  // ---- directions ----
  const onDrag = useCallback(
    async (i: number, lat: number, lon: number) => {
      const h = await namePoint(lat, lon);
      setWaypoints((w) => w.map((x, j) => (j === i ? h : x)));
    },
    [],
  );

  useEffect(() => {
    ctrl.current?.setWaypoints(
      tab === "directions" ? waypoints.map((w) => (w ? { lat: w.lat, lon: w.lon, label: w.name } : null)) : [],
      onDrag,
    );
  }, [waypoints, tab, onDrag]);

  const routeSeq = useRef(0);
  useEffect(() => {
    const pts = waypoints.filter((w): w is Hit => !!w);
    const seq = ++routeSeq.current;
    if (pts.length < 2 || pts.length !== waypoints.length) {
      setRoutes([]);
      setRouteError(null);
      return;
    }
    setRouting(true);
    setRouteError(null);
    setRouteProgress(null);
    api
      .route({ locations: pts.map((p) => ({ lat: p.lat, lon: p.lon })), ...avoid })
      .then((r) => {
        if (seq !== routeSeq.current) return;
        setRoutes(r);
        setSelected(0);
        user.remember([...pts].reverse());
        if (r[0]) ctrl.current?.fitCoords(r[0].coordinates, 70);
      })
      .catch((e) => {
        if (seq !== routeSeq.current) return;
        setRoutes([]);
        setRouteError(String(e));
      })
      .finally(() => seq === routeSeq.current && setRouting(false));
  }, [waypoints, avoid]);

  useEffect(() => {
    ctrl.current?.setRoutes(tab === "directions" ? routes : [], selected);
    if (tab !== "directions") ctrl.current?.highlight(null, null);
  }, [routes, selected, tab]);

  const directionsTo = (h: Hit) => {
    setWaypoints((w) => {
      const next = [...w];
      next[next.length - 1] = h;
      return next;
    });
    setTab("directions");
  };

  // ---- context menu ----
  /** Adds a stop: fills an empty start/destination, else goes where it adds the least distance. */
  const addStop = (h: Hit) => {
    const w = waypoints;
    const empty = w.findIndex((x) => !x);
    let next: (Hit | null)[];
    if (empty >= 0) {
      next = w.map((x, i) => (i === empty ? h : x));
    } else if (w.length >= MAX_POINTS) {
      notify(`A route can have at most ${MAX_POINTS} points`);
      return;
    } else {
      const pts = w as Hit[];
      const d = (a: Hit, b: Hit) => Math.hypot((a.lat - b.lat) * 111, (a.lon - b.lon) * 111 * Math.cos((a.lat * Math.PI) / 180));
      let best = 1;
      let bestCost = Infinity;
      for (let i = 0; i < pts.length - 1; i++) {
        const cost = d(pts[i], h) + d(h, pts[i + 1]) - d(pts[i], pts[i + 1]);
        if (cost < bestCost) {
          bestCost = cost;
          best = i + 1;
        }
      }
      next = [...pts.slice(0, best), h, ...pts.slice(best)];
    }
    setWaypoints(next);
    setTab("directions");
  };

  const menuAction = async (action: "from" | "to" | "stop" | "save" | "here" | "copy") => {
    if (!menu) return;
    const { lat, lon } = menu;
    setMenu(null);
    if (action === "copy") {
      navigator.clipboard?.writeText(`${lat.toFixed(6)}, ${lon.toFixed(6)}`);
      notify("Coordinates copied");
      return;
    }
    const h = await namePoint(lat, lon);
    if (action === "here") {
      const r = await api.reverse(lat, lon).catch(() => null);
      setPlace(r ?? pointHit(lat, lon));
      setTab("search");
    } else if (action === "from") {
      setWaypoints((w) => [h, ...w.slice(1)]);
      setTab("directions");
    } else if (action === "stop") {
      addStop(h);
    } else if (action === "save") {
      setResults(null);
      setPlace(h);
      setSaveIntent(h.id);
      setTab("search");
    } else {
      directionsTo(h);
    }
  };

  const regionsInstalled = useMemo(
    () => Object.values(status?.installed.regions ?? {}).map((r) => r.name),
    [status],
  );

  const onPacksChanged = async (zoomTo?: CatalogRegion) => {
    await refreshStatus();
    ctrl.current?.reloadTiles();
    if (zoomTo?.bbox) ctrl.current?.fitBbox(zoomTo.bbox);
  };

  const selectedRoute = routes.find((r) => r.id === selected);

  // ---- printing ----
  const waypointPins = (): SnapshotPin[] => {
    const pts = waypoints.filter((w): w is Hit => !!w);
    return pts.map((w, i) => ({
      lon: w.lon,
      lat: w.lat,
      label: i === 0 ? "A" : i === pts.length - 1 ? "B" : String(i),
      color: i === 0 ? "#2da44e" : i === pts.length - 1 ? "#d1453b" : "#57606a",
    }));
  };

  const printDirections = () => {
    if (!selectedRoute) return;
    const stops = waypoints.filter((w): w is Hit => !!w).map((w) => ({ name: w.name, label: w.label }));
    setPrintJob({ kind: "directions", route: selectedRoute, stops, pins: waypointPins() });
  };

  const printMap = () => {
    const v = ctrl.current?.view();
    if (!v) return;
    const showRoute = tab === "directions" && selectedRoute;
    const pins: SnapshotPin[] = showRoute
      ? waypointPins()
      : tab === "search" && place
        ? [{ lon: place.lon, lat: place.lat, label: "", color: "#d1453b" }]
        : [];
    const ends = waypoints.filter((w): w is Hit => !!w);
    const title = showRoute
      ? `${ends[0]?.name ?? "Start"} to ${ends[ends.length - 1]?.name ?? "destination"}`
      : tab === "search" && place
        ? place.name
        : "";
    setPrintJob({
      kind: "map",
      title,
      center: v.center,
      zoom: v.zoom,
      bearing: v.bearing,
      viewWidth: v.width,
      pins,
      line: showRoute ? selectedRoute.coordinates : undefined,
    });
  };

  // Ctrl+P / Cmd+P opens the print preview instead of printing the app window.
  const printRef = useRef<() => void>(() => {});
  printRef.current = tab === "directions" && selectedRoute ? printDirections : printMap;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "p") {
        e.preventDefault();
        printRef.current();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <div className="app">
      <aside className="panel">
        <header className="panel-head">
          <div className="brand">
            <img src="/logo.svg" alt="" width={26} height={26} />
            <span>ReflectMaps</span>
          </div>
          <div className="head-tools">
            <button
              className="icon-btn"
              title={flavor === "light" ? "Dark map" : "Light map"}
              onClick={() => setFlavor(flavor === "light" ? "dark" : "light")}
            >
              {flavor === "light" ? <MoonIcon /> : <SunIcon />}
            </button>
            <Settings flavor={flavor} setFlavor={setFlavor} lightStyle={lightStyle} setLightStyle={setLightStyle} />
          </div>
        </header>
        <nav className="tabs">
          <button className={tab === "search" ? "on" : ""} onClick={() => setTab("search")}>
            <SearchIcon size={16} /> Search
          </button>
          <button className={tab === "directions" ? "on" : ""} onClick={() => setTab("directions")}>
            <RouteIcon size={16} /> Directions
          </button>
          <button className={tab === "downloads" ? "on" : ""} onClick={() => setTab("downloads")}>
            <DownloadIcon size={16} /> Downloads
          </button>
        </nav>

        <section className="panel-body">
          {tab === "search" && (
            <>
              <SearchBox
                autoFocus
                channel="search"
                placeholder="Search places and addresses"
                near={near}
                states={searchStates}
                extras={extras}
                onSelect={(h) => {
                  setResults(null);
                  setPlace(h);
                  user.remember([h]);
                  ctrl.current?.flyTo(h.lat, h.lon, zoomFor(h.kind));
                }}
                onSubmit={(q) => runResults(q)}
                onClear={() => {
                  resultsSeq.current = nextSearchSeq();
                  setResultsBusy(false);
                  setResults(null);
                  setPlace(null);
                }}
              />
              <ScopePicker scope={scope} setScope={setScope} regions={status?.installed.regions ?? {}} view={viewBox} />
              <SearchProgressLine p={resultsProgress} />
              {place && (
                <PlaceCard
                  hit={place}
                  onClose={() => setPlace(null)}
                  onDirections={(h) => directionsTo(h)}
                  onBack={results ? () => setPlace(null) : undefined}
                  saved={user.savedFor(place)}
                  onSave={(name) => {
                    user.save(place, name);
                    notify(`Saved “${name}” to your address book`);
                  }}
                  onUnsave={(id) => {
                    user.unsave(id);
                    notify("Removed from your address book");
                  }}
                  startSaving={saveIntent === place.id}
                />
              )}
              {!place && results && (
                <ResultsList
                  query={results.query}
                  hits={results.hits}
                  scoped={results.scoped}
                  hovered={hoverId}
                  onHover={setHoverId}
                  onPick={(h) => {
                    setPlace(h);
                    user.remember([h]);
                    setHoverId(null);
                  }}
                  onClose={() => setResults(null)}
                  onSearchAll={() => runResults(results.query, true)}
                />
              )}
              {!place && !results && (
                <>
                  <div className="tips muted small">
                    <p>Try a business name, a full address like “123 N High St Columbus”, a city, a ZIP code, or a category like “coffee” or “gas”.</p>
                    <p>Right-click the map for directions, to add a stop to your route, or to save a place.</p>
                  </div>
                  <SavedPlaces
                    user={user}
                    showStars={showStars}
                    setShowStars={setShowStars}
                    notify={notify}
                    onOpen={(h) => {
                      setPlace(h);
                      ctrl.current?.flyTo(h.lat, h.lon, zoomFor(h.kind));
                    }}
                  />
                </>
              )}
            </>
          )}
          {tab === "directions" && (
            <Directions
              waypoints={waypoints}
              setWaypoints={setWaypoints}
              avoid={avoid}
              setAvoid={setAvoid}
              routes={routes}
              selected={selected}
              onSelect={(id) => {
                setSelected(id);
                const r = routes.find((x) => x.id === id);
                if (r) ctrl.current?.fitCoords(r.coordinates, 70);
              }}
              loading={routing}
              error={routeError}
              near={near}
              states={searchStates}
              extras={extras}
              progress={routeProgress}
              scopePicker={
                <ScopePicker scope={scope} setScope={setScope} regions={status?.installed.regions ?? {}} view={viewBox} />
              }
              onStep={(m) => {
                ctrl.current?.highlight(m.lat, m.lon);
                ctrl.current?.flyTo(m.lat, m.lon, 16);
              }}
              onPrint={printDirections}
            />
          )}
          {tab === "downloads" && (
            <Downloads
              status={status}
              progress={progress}
              onChanged={onPacksChanged}
              notify={notify}
              onImport={runImport}
              importing={importing}
              importReport={importReport}
              onDismissReport={() => setImportReport(null)}
              catalogStamp={catalogStamp}
              personal={{ history: user.history.length, places: user.places.length }}
              onClearPersonal={user.clearAll}
            />
          )}
        </section>

        <footer className="panel-foot small">
          <span className={`dot ${online ? "online" : "offline"}`} />
          {regionsInstalled.length ? (
            <span>Offline ready: {regionsInstalled.join(", ")}</span>
          ) : (
            <span>No states downloaded yet</span>
          )}
          {status && !status.routing_ready && status.routing_error && (
            <span className="warn-text" title={status.routing_error}> · directions unavailable</span>
          )}
        </footer>
      </aside>

      <main className="map-wrap" onClick={() => menu && setMenu(null)}>
        <div ref={mapEl} className="map" />
        <button className="map-print-btn" onClick={printMap} title="Print this map (Ctrl+P)">
          <PrintIcon /> Print map
        </button>
        {menu && (
          <ul className="context-menu" style={{ left: menu.x, top: menu.y }} onClick={(e) => e.stopPropagation()}>
            <li onClick={() => menuAction("from")}>Directions from here</li>
            <li onClick={() => menuAction("to")}>Directions to here</li>
            <li onClick={() => menuAction("stop")}>Add to route as a stop</li>
            <li className="sep" />
            <li onClick={() => menuAction("save")}>Save this place…</li>
            <li onClick={() => menuAction("here")}>What’s here?</li>
            <li onClick={() => menuAction("copy")}>Copy coordinates</li>
          </ul>
        )}
        <div className="toasts">
          {toasts.map((t) => (
            <div key={t.id} className="toast">{t.text}</div>
          ))}
        </div>
      </main>

      {dragging && (
        <div className="drop-overlay">
          <div>Drop map pack files or a folder to import them</div>
        </div>
      )}

      {printJob && <PrintDialog job={printJob} onClose={() => setPrintJob(null)} />}
    </div>
  );
}
