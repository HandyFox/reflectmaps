import { useEffect, useRef, useState } from "react";
import type { Flavor, LightStyle } from "../map/style";
import { GearIcon } from "./Icons";

type Props = {
  flavor: Flavor;
  setFlavor: (f: Flavor) => void;
  lightStyle: LightStyle;
  setLightStyle: (s: LightStyle) => void;
};

type Choice = "atlas" | "classic" | "dark";

const CHOICES: { id: Choice; name: string; note: string }[] = [
  { id: "atlas", name: "Road atlas", note: "Bold colored roads with route shields, like a printed road atlas. Easiest to read." },
  { id: "classic", name: "Classic", note: "Soft, muted colors." },
  { id: "dark", name: "Dark", note: "For night or dim rooms." },
];

/** Gear button in the header and its Settings menu. */
export function Settings({ flavor, setFlavor, lightStyle, setLightStyle }: Props) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);

  const current: Choice = flavor === "dark" ? "dark" : lightStyle;
  const choose = (c: Choice) => {
    if (c === "dark") {
      setFlavor("dark");
    } else {
      setLightStyle(c);
      setFlavor("light");
    }
  };

  return (
    <div className="settings" ref={box}>
      <button className={`icon-btn${open ? " on" : ""}`} title="Settings" aria-expanded={open} onClick={() => setOpen(!open)}>
        <GearIcon />
      </button>
      {open && (
        <div className="settings-menu" role="dialog" aria-label="Settings">
          <div className="settings-title">Settings</div>
          <div className="settings-group">
            <div className="settings-label muted small">Map style</div>
            {CHOICES.map((c) => (
              <label key={c.id} className="scope-opt">
                <input type="radio" name="map-style" checked={current === c.id} onChange={() => choose(c.id)} />
                <span>
                  <strong>{c.name}</strong>
                  <span className="muted small"> {c.note}</span>
                </span>
              </label>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
