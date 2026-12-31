import { useState } from "react";
import { Keyboard, RotateCcw, Save, ShieldAlert } from "lucide-react";
import type { AppSettings, AppSnapshot } from "../types/bordercontrol";

interface HotkeysViewProps {
  snapshot: AppSnapshot;
  settings: AppSettings;
  onUpdateSettings: (next: AppSettings) => void;
  onUpdateReleaseBind: (keys: string[]) => void;
}

const RELEASE_KEY_OPTIONS = [
  { code: "KeyLeftCtrl", label: "Left Ctrl" },
  { code: "KeyLeftShift", label: "Left Shift" },
  { code: "KeyLeftMeta", label: "Left Super / Win" },
  { code: "KeyLeftAlt", label: "Left Alt" },
  { code: "KeyRightCtrl", label: "Right Ctrl" },
  { code: "KeyRightShift", label: "Right Shift" },
  { code: "KeyRightAlt", label: "Right Alt" },
  { code: "KeyScrollLock", label: "Scroll Lock" },
  { code: "KeyPause", label: "Pause / Break" },
  { code: "KeyEsc", label: "Esc" },
];

export function HotkeysView({
  snapshot,
  settings,
  onUpdateSettings,
  onUpdateReleaseBind,
}: HotkeysViewProps) {
  const [lockKey, setLockKey] = useState(settings.hotkey_toggle_lock);
  const [releaseKey, setReleaseKey] = useState(settings.hotkey_release_cursor);
  const [switchKey, setSwitchKey] = useState(settings.hotkey_quick_switch);
  const [selectedChord, setSelectedChord] = useState<string[]>(
    snapshot.release_bind
  );

  const toggleChordKey = (code: string) => {
    setSelectedChord((prev) =>
      prev.includes(code)
        ? prev.length > 1
          ? prev.filter((k) => k !== code)
          : prev
        : [...prev, code]
    );
  };

  const handleSaveGlobal = (e: React.FormEvent) => {
    e.preventDefault();
    onUpdateSettings({
      ...settings,
      hotkey_toggle_lock: lockKey.trim(),
      hotkey_release_cursor: releaseKey.trim(),
      hotkey_quick_switch: switchKey.trim(),
    });
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      {/* OS Global Shortcuts */}
      <form className="panel" onSubmit={handleSaveGlobal}>
        <div className="panel-header">
          <div>
            <h2 className="panel-title">
              <Keyboard size={16} color="var(--accent-cyan)" />
              Global System Hotkeys
            </h2>
            <p className="panel-subtitle">
              Work from anywhere on your desktop using Tauri accelerator syntax
              (e.g. <code>CommandOrControl+Shift+L</code>,{" "}
              <code>Alt+Shift+Space</code>).
            </p>
          </div>
          <button type="submit" className="btn btn-primary btn-sm">
            <Save size={13} />
            Apply Hotkeys
          </button>
        </div>

        <div className="data-list">
          <div className="data-row">
            <div>
              <div style={{ fontWeight: 600 }}>Lock / Unlock Cursor to Screen</div>
              <div style={{ fontSize: 12, color: "var(--text-secondary)" }}>
                Instantly pause screen-edge crossing (ideal for fullscreen
                gaming or design work)
              </div>
            </div>
            <input
              className="input mono"
              style={{ width: 250 }}
              value={lockKey}
              onChange={(e) => setLockKey(e.target.value)}
            />
          </div>

          <div className="data-row">
            <div>
              <div style={{ fontWeight: 600 }}>Emergency Release Cursor</div>
              <div style={{ fontSize: 12, color: "var(--text-secondary)" }}>
                Force mouse &amp; keyboard control immediately back to this host
              </div>
            </div>
            <input
              className="input mono"
              style={{ width: 250 }}
              value={releaseKey}
              onChange={(e) => setReleaseKey(e.target.value)}
            />
          </div>

          <div className="data-row">
            <div>
              <div style={{ fontWeight: 600 }}>Focus BorderControl Window</div>
              <div style={{ fontSize: 12, color: "var(--text-secondary)" }}>
                Bring BorderControl forward from the system tray for rapid
                switching
              </div>
            </div>
            <input
              className="input mono"
              style={{ width: 250 }}
              value={switchKey}
              onChange={(e) => setSwitchKey(e.target.value)}
            />
          </div>
        </div>
      </form>

      {/* Low-level LanMouse Input-Capture Release Chord */}
      <div className="panel">
        <div className="panel-header">
          <div>
            <h2 className="panel-title">
              <ShieldAlert size={16} color="var(--accent-amber)" />
              Low-Level Capture Release Chord (LanMouse Core)
            </h2>
            <p className="panel-subtitle">
              Intercepted directly inside the kernel/OS input capture hook even
              while controlling a remote machine. Press all selected keys
              together to snap the cursor back immediately.
            </p>
          </div>
          <div style={{ display: "flex", gap: 8 }}>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() =>
                setSelectedChord([
                  "KeyLeftCtrl",
                  "KeyLeftShift",
                  "KeyLeftMeta",
                  "KeyLeftAlt",
                ])
              }
            >
              <RotateCcw size={13} />
              Default
            </button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => onUpdateReleaseBind(selectedChord)}
            >
              <Save size={13} />
              Save Chord
            </button>
          </div>
        </div>

        <div className="kbd-group" style={{ marginBottom: 14 }}>
          {RELEASE_KEY_OPTIONS.map((opt) => {
            const active = selectedChord.includes(opt.code);
            return (
              <button
                key={opt.code}
                type="button"
                className={`kbd kbd-toggle ${active ? "active" : ""}`}
                onClick={() => toggleChordKey(opt.code)}
              >
                {opt.label}
              </button>
            );
          })}
        </div>

        <div
          style={{
            fontFamily: "var(--font-mono)",
            fontSize: 12,
            color: "var(--text-secondary)",
          }}
        >
          Active chord:{" "}
          <span style={{ color: "var(--accent-cyan)" }}>
            {selectedChord.join(" + ")}
          </span>
        </div>
      </div>
    </div>
  );
}
