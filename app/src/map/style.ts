import { layers, namedFlavor, type Flavor as Palette } from "@protomaps/basemaps";
import type { ExpressionSpecification, LayerSpecification, Map as MapLibreMap, StyleSpecification } from "maplibre-gl";

export type Flavor = "light" | "dark";

/**
 * Which look the light map uses: "atlas" (bold colored roads, the default)
 * or "classic" (the soft Protomaps colors). Chosen in Settings and kept
 * between visits; printing uses the same choice.
 */
export type LightStyle = "atlas" | "classic";
const LIGHT_STYLE_KEY = "rm.lightStyle";
export function getLightStyle(): LightStyle {
  try {
    return localStorage.getItem(LIGHT_STYLE_KEY) === "classic" ? "classic" : "atlas";
  } catch {
    return "atlas";
  }
}
export function saveLightStyle(s: LightStyle) {
  try {
    localStorage.setItem(LIGHT_STYLE_KEY, s);
  } catch {
    // Storage unavailable: the choice lasts until the app closes.
  }
}

/** Bumped after a map pack is installed so MapLibre drops cached empty tiles. */
let tileVersion = 0;
export function bumpTileVersion() {
  tileVersion += 1;
  return tileUrl();
}
export function tileUrl() {
  return `rm://tiles/{z}/{x}/{y}?v=${tileVersion}`;
}

export const ATTRIBUTION =
  '<a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a> · ' +
  '<a href="https://protomaps.com">Protomaps</a> · <a href="https://overturemaps.org">Overture Maps</a>';

/*
 * The "atlas" light map is a road-atlas look in the spirit of Microsoft Streets &
 * Trips: cream land, bold red-orange freeways, gold main roads and white
 * streets, every road with a dark edge so it stands off the background.
 * Change the colors here; ROAD_WIDTH below sets how thick each class is.
 */
const C = {
  land: "#f3eedb",
  water: "#a6c8ee",
  park: "#cfe6b8",
  wood: "#bcdca4",
  freeway: "#e4572e",
  freewayEdge: "#8a2b12",
  ramp: "#f29b5f",
  rampEdge: "#a5532a",
  main: "#ffd24d",
  mainEdge: "#a8821c",
  secondary: "#fff0a0",
  secondaryEdge: "#b39a45",
  street: "#ffffff",
  streetEdge: "#8f8877",
  service: "#ffffff",
  serviceEdge: "#c8c2b2",
  tunnel: "#ece7da",
  tunnelEdge: "#b9b2a1",
  rail: "#8c8c8c",
  border: "#9a6fae",
  label: "#2b2b2b",
  labelSoft: "#4a4a4a",
  halo: "#ffffff",
};

const ROAD_ATLAS: Palette = {
  ...namedFlavor("light"),
  background: C.land,
  earth: C.land,
  park_a: C.park,
  park_b: C.park,
  wood_a: C.wood,
  wood_b: C.wood,
  scrub_a: "#dcebc6",
  scrub_b: "#dcebc6",
  hospital: "#f3e3df",
  industrial: "#ebe6dc",
  school: "#f1e9d6",
  pedestrian: "#efeadb",
  sand: "#f1e8c8",
  beach: "#f4e9c4",
  aerodrome: "#e6e3dc",
  runway: "#d6d2c8",
  zoo: "#d6ebc6",
  military: "#e9e1d6",
  glacier: "#ffffff",
  water: C.water,
  pier: "#e7e2d4",
  buildings: "#e4dac3",

  highway: C.freeway,
  highway_casing_early: C.freewayEdge,
  highway_casing_late: C.freewayEdge,
  link: C.ramp,
  link_casing: C.rampEdge,
  major: C.main,
  major_casing_early: C.mainEdge,
  major_casing_late: C.mainEdge,
  minor_a: C.street,
  minor_b: C.street,
  minor_casing: C.streetEdge,
  minor_service: C.service,
  minor_service_casing: C.serviceEdge,
  other: "#f7f4ec",
  railway: C.rail,
  boundaries: C.border,

  bridges_highway: C.freeway,
  bridges_highway_casing: C.freewayEdge,
  bridges_link: C.ramp,
  bridges_link_casing: C.rampEdge,
  bridges_major: C.main,
  bridges_major_casing: C.mainEdge,
  bridges_minor: C.street,
  bridges_minor_casing: C.streetEdge,
  bridges_other: "#f7f4ec",
  bridges_other_casing: C.serviceEdge,

  tunnel_highway: "#f3b9a6",
  tunnel_highway_casing: C.tunnelEdge,
  tunnel_link: "#f6cfb2",
  tunnel_link_casing: C.tunnelEdge,
  tunnel_major: "#fbe7a8",
  tunnel_major_casing: C.tunnelEdge,
  tunnel_minor: C.tunnel,
  tunnel_minor_casing: C.tunnelEdge,
  tunnel_other: C.tunnel,
  tunnel_other_casing: C.tunnelEdge,

  roads_label_major: C.label,
  roads_label_major_halo: C.halo,
  roads_label_minor: C.labelSoft,
  roads_label_minor_halo: C.halo,
  city_label: "#1e1e1e",
  city_label_halo: C.halo,
  subplace_label: "#5a5a5a",
  subplace_label_halo: C.halo,
  state_label: "#7d6a86",
  state_label_halo: C.halo,
  country_label: "#6b6b6b",
  address_label: C.labelSoft,
  address_label_halo: C.halo,
  ocean_label: "#3f6fae",
  landcover: {
    barren: "#f3ecd9",
    farmland: "#eef0d8",
    forest: "#cfe5bd",
    glacier: "#ffffff",
    grassland: "#e3efcf",
    scrub: "#e3edcc",
    urban_area: "#efe9da",
  },
};

/** How much thicker than the Protomaps default each road class is drawn. */
const ROAD_WIDTH: [RegExp, number][] = [
  [/highway/, 1.7],
  [/link/, 1.35],
  [/major/, 1.5],
  [/minor_service|_other/, 1.0],
  [/minor/, 1.2],
];
/**
 * Protomaps puts primary, secondary and tertiary roads in one "major" class.
 * Like a road atlas, only primary roads are gold; secondary roads are pale
 * yellow and tertiary roads are white, so the main routes stand out.
 */
const MAJOR_FILL: ExpressionSpecification = ["match", ["get", "kind_detail"], "tertiary", C.street, "secondary", C.secondary, C.main];
const MAJOR_EDGE: ExpressionSpecification = ["match", ["get", "kind_detail"], "tertiary", C.streetEdge, "secondary", C.secondaryEdge, C.mainEdge];

/** Edges (casings) are drawn this much thicker too. */
const EDGE_WIDTH = 1.5;

export function buildStyle(flavor: Flavor, light: LightStyle = getLightStyle()): StyleSpecification {
  const assets = `${window.location.origin}/basemaps-assets`;
  const atlas = flavor === "light" && light === "atlas";
  const palette = atlas ? ROAD_ATLAS : namedFlavor(flavor);
  let ls = layers("protomaps", palette, { lang: "en" });
  if (atlas) ls = ls.map(boldRoads);
  ls = ls.map(shields);
  return {
    version: 8,
    glyphs: `${assets}/fonts/{fontstack}/{range}.pbf`,
    sprite: `${assets}/sprites/v4/${flavor}`,
    sources: {
      protomaps: {
        type: "vector",
        tiles: [tileUrl()],
        maxzoom: 15,
        attribution: ATTRIBUTION,
      },
    },
    layers: ls,
  };
}

/** Multiplies the outputs of a zoom interpolation (or a plain number). */
function scale(v: unknown, k: number): unknown {
  if (typeof v === "number") return v * k;
  if (Array.isArray(v) && v[0] === "interpolate") {
    return v.map((x, i) => (i >= 4 && i % 2 === 0 && typeof x === "number" ? x * k : x));
  }
  return v;
}

/** Wider roads, thicker edges and stronger labels for the road-atlas map. */
function boldRoads(l: LayerSpecification): LayerSpecification {
  if (l.type === "line" && l.id.startsWith("roads_") && !/rail|runway|taxiway|pier/.test(l.id)) {
    const k = ROAD_WIDTH.find(([re]) => re.test(l.id))?.[1] ?? 1;
    const paint: Record<string, unknown> = { ...l.paint };
    const set = (key: string, f: number) => {
      if (paint[key] !== undefined) paint[key] = scale(paint[key], f);
    };
    const casing = l.id.endsWith("casing") || l.id.includes("casing_");
    if (casing) {
      set("line-gap-width", k);
      set("line-width", EDGE_WIDTH);
    } else {
      set("line-width", k);
    }
    if (/^roads_(bridges_)?major/.test(l.id)) paint["line-color"] = casing ? MAJOR_EDGE : MAJOR_FILL;
    return { ...l, paint } as LayerSpecification;
  }
  if (l.type === "line" && l.id.startsWith("boundaries")) {
    return { ...l, paint: { ...l.paint, "line-width": l.id === "boundaries_country" ? 1.6 : 1.2 } };
  }
  if (l.type === "symbol" && (l.id === "roads_labels_major" || l.id === "roads_labels_minor")) {
    return {
      ...l,
      layout: { ...l.layout, "text-font": ["Noto Sans Medium"], "text-size": l.id.endsWith("major") ? 13 : 12 },
      paint: { ...l.paint, "text-halo-width": 1.6 },
    };
  }
  if (l.type === "symbol" && l.id.startsWith("places_")) {
    return {
      ...l,
      layout: { ...l.layout, "text-font": ["Noto Sans Medium"] },
      paint: { ...l.paint, "text-halo-width": 1.8 },
    };
  }
  return l;
}

/*
 * Route shields: blue-and-red Interstate shields, white US route shields and
 * white state route ovals with the number in them. They are drawn by
 * installShields() when the map first asks for them.
 */
const SHIELD = "rm-shield";
function shields(l: LayerSpecification): LayerSpecification {
  if (l.id !== "roads_shields" || l.type !== "symbol") return l;
  const len: ExpressionSpecification = ["to-string", ["length", ["get", "shield_text"]]];
  return {
    ...l,
    layout: {
      ...l.layout,
      "icon-image": [
        "match",
        ["get", "network"],
        "US:I",
        ["concat", `${SHIELD}-i-`, len],
        "US:US",
        ["concat", `${SHIELD}-us-`, len],
        ["concat", `${SHIELD}-st-`, len],
      ],
      "icon-size": 1,
      "text-size": 10,
      "text-font": ["Noto Sans Medium"],
      "symbol-spacing": 300,
    },
    paint: { ...l.paint, "text-color": ["match", ["get", "network"], "US:I", "#ffffff", "#111111"] },
  };
}

/** Draws route shield icons on demand. Call once per map, before it loads. */
export function installShields(map: MapLibreMap) {
  map.on("styleimagemissing", (e: { id: string }) => {
    const m = /^rm-shield-(i|us|st)-(\d)$/.exec(e.id);
    if (!m || map.hasImage(e.id)) return;
    map.addImage(e.id, shieldImage(m[1] as "i" | "us" | "st", Number(m[2])), { pixelRatio: 2 });
  });
}

function shieldImage(kind: "i" | "us" | "st", chars: number): ImageData {
  const r = 2; // drawn at 2x for sharp screens
  const h = 20 * r;
  const w = Math.max(20, 9 + chars * 6.5) * r;
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const g = c.getContext("2d")!;
  g.lineJoin = "round";
  const pad = 1.5 * r;
  if (kind === "st") {
    g.beginPath();
    g.ellipse(w / 2, h / 2, w / 2 - pad, h / 2 - pad - r, 0, 0, Math.PI * 2);
    g.fillStyle = "#ffffff";
    g.fill();
    g.lineWidth = 1.5 * r;
    g.strokeStyle = "#222222";
    g.stroke();
    return g.getImageData(0, 0, w, h);
  }
  // A shield: flat top with two notches, sides curving to a point at the bottom.
  const shape = () => {
    const l = pad, rt = w - pad, t = pad, b = h - pad;
    g.beginPath();
    g.moveTo(l, t + 2 * r);
    g.quadraticCurveTo(w * 0.25, t - r, w / 2, t + 2 * r);
    g.quadraticCurveTo(w * 0.75, t - r, rt, t + 2 * r);
    g.bezierCurveTo(rt + r, h * 0.55, w * 0.7, b - 2 * r, w / 2, b);
    g.bezierCurveTo(w * 0.3, b - 2 * r, l - r, h * 0.55, l, t + 2 * r);
    g.closePath();
  };
  shape();
  if (kind === "i") {
    g.fillStyle = "#1d4fa0";
    g.fill();
    g.save();
    g.clip();
    g.fillStyle = "#c8102e";
    g.fillRect(0, 0, w, h * 0.3);
    g.restore();
    shape();
    g.lineWidth = 1.5 * r;
    g.strokeStyle = "#ffffff";
    g.stroke();
  } else {
    g.fillStyle = "#ffffff";
    g.fill();
    g.lineWidth = 1.5 * r;
    g.strokeStyle = "#222222";
    g.stroke();
  }
  return g.getImageData(0, 0, w, h);
}
