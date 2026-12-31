import { useState } from "react";
import { Network, Save, Settings, Shield } from "lucide-react";
import type { AppSettings, AppSnapshot } from "../types/bordercontrol";

interface SettingsViewProps {
  snapshot: AppSnapshot;
  settings: AppSettings;
  autostart: boolean;
  onUpdateSettings: (next: AppSettings) => void;
  onToggleAutostart: (enabled: boolean) => void;
  onChangeListenPort: (port: number) => void;
}

export function SettingsView({
  snapshot,
  settings,
  autostart,
  onUpdateSettings,
  onToggleAutostart,
  onChangeListenPort,
}: SettingsViewProps) {
  const [alias, setAlias] = useState(settings.device_alias ?? "");
  const [listenPort, setListenPort] = useState(String(snapshot.listen_port));
  const [discoveryPort, setDiscoveryPort] = useState(
    String(settings.discovery_port)
  );
  const [clipboardPort, setClipboardPort] = useState(
    String(settings.clipboard_port)
  );

  const handleSaveNetwork = (e: React.FormEvent) => {
    e.preventDefault();
    const parsedListen = Number(listenPort);
    if (parsedListen > 0 && parsedListen <= 65535 && parsedListen !== snapshot.listen_port) {
      onChangeListenPort(parsedListen);
    }
    onUpdateSettings({
      ...settings,
      device_alias: alias.trim() || null,
      discovery_port: Number(discoveryPort) || 4243,
      clipboard_port: Number(clipboardPort) || 4244,
    });
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      {/* System Tray & Startup */}
      <div className="panel">
        <div className="panel-header">
          <div>
            <h2 className="panel-title">
              <Settings size={16} color="var(--accent-cyan)" />
              System Integration &amp; Startup
            </h2>
            <p className="panel-subtitle">
              Keep BorderControl running silently in the background across
              reboots.
            </p>
          </div>
        </div>

        <div className="data-list">
          <div className="data-row">
            <div>
              <div style={{ fontWeight: 600 }}>Launch Automatically at Login</div>
              <div style={{ fontSize: 12, color: "var(--text-secondary)" }}>
                Start BorderControl automatically when you sign in to{" "}
                {snapshot.os_name}
              </div>
            </div>
            <button
              id="toggle-autostart"
              type="button"
              className={`switch ${autostart ? "on" : ""}`}
              onClick={() => onToggleAutostart(!autostart)}
            />
          </div>

          <div className="data-row">
            <div>
              <div style={{ fontWeight: 600 }}>Minimize to System Tray on Close</div>
              <div style={{ fontSize: 12, color: "var(--text-secondary)" }}>
                Closing the window hides it to the tray while keeping input
                sharing live
              </div>
            </div>
            <button
              type="button"
              className={`switch ${settings.minimize_to_tray ? "on" : ""}`}
              onClick={() =>
                onUpdateSettings({
                  ...settings,
                  minimize_to_tray: !settings.minimize_to_tray,
                })
              }
            />
          </div>

          <div className="data-row">
            <div>
              <div style={{ fontWeight: 600 }}>Start Minimized to Tray</div>
              <div style={{ fontSize: 12, color: "var(--text-secondary)" }}>
                Launch directly into the tray icon without popping open the main
                window
              </div>
            </div>
            <button
              type="button"
              className={`switch ${settings.start_minimized ? "on" : ""}`}
              onClick={() =>
                onUpdateSettings({
                  ...settings,
                  start_minimized: !settings.start_minimized,
                })
              }
            />
          </div>

          <div className="data-row">
            <div>
              <div style={{ fontWeight: 600 }}>LAN Auto-Discovery Beacon</div>
              <div style={{ fontSize: 12, color: "var(--text-secondary)" }}>
                Advertise this machine on the local subnet for 1-click pairing
              </div>
            </div>
            <button
              type="button"
              className={`switch ${settings.discovery_enabled ? "on" : ""}`}
              onClick={() =>
                onUpdateSettings({
                  ...settings,
                  discovery_enabled: !settings.discovery_enabled,
                })
              }
            />
          </div>
        </div>
      </div>

      {/* Identity & Network Ports */}
      <form className="panel" onSubmit={handleSaveNetwork}>
        <div className="panel-header">
          <div>
            <h2 className="panel-title">
              <Network size={16} color="var(--accent-cyan)" />
              Network &amp; Protocol Ports
            </h2>
            <p className="panel-subtitle">
              Port 4242 is 100% wire-compatible with upstream LanMouse (UDP DTLS).
            </p>
          </div>
          <button type="submit" className="btn btn-primary btn-sm">
            <Save size={13} />
            Save Network Settings
          </button>
        </div>

        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))",
            gap: 12,
          }}
        >
          <div className="field-group">
            <label className="field-label" htmlFor="set-alias">
              Friendly Device Alias
            </label>
            <input
              id="set-alias"
              className="input"
              placeholder={snapshot.local_hostname}
              value={alias}
              onChange={(e) => setAlias(e.target.value)}
            />
          </div>
          <div className="field-group">
            <label className="field-label" htmlFor="set-kvm-port">
              KVM DTLS Port (UDP)
            </label>
            <input
              id="set-kvm-port"
              className="input mono"
              type="number"
              min={1}
              max={65535}
              value={listenPort}
              onChange={(e) => setListenPort(e.target.value)}
            />
          </div>
          <div className="field-group">
            <label className="field-label" htmlFor="set-disc-port">
              Discovery Port (UDP)
            </label>
            <input
              id="set-disc-port"
              className="input mono"
              type="number"
              min={1}
              max={65535}
              value={discoveryPort}
              onChange={(e) => setDiscoveryPort(e.target.value)}
            />
          </div>
          <div className="field-group">
            <label className="field-label" htmlFor="set-cb-port">
              Clipboard Port (TCP)
            </label>
            <input
              id="set-cb-port"
              className="input mono"
              type="number"
              min={1}
              max={65535}
              value={clipboardPort}
              onChange={(e) => setClipboardPort(e.target.value)}
            />
          </div>
        </div>

        {snapshot.port_error && (
          <div className="alert-banner danger" style={{ marginTop: 12 }}>
            {snapshot.port_error}
          </div>
        )}
      </form>

      {/* Platform & Firewall Reference + Attribution */}
      <div className="panel">
        <div className="panel-header">
          <div>
            <h2 className="panel-title">
              <Shield size={16} color="var(--accent-emerald)" />
              Platform Setup &amp; Licensing
            </h2>
            <p className="panel-subtitle">
              Config directory:{" "}
              <code className="selectable">{snapshot.config_dir}</code>
            </p>
          </div>
        </div>

        <div className="data-list">
          <div className="data-row">
            <div>
              <div style={{ fontWeight: 600 }}>Windows Firewall Rules</div>
              <div style={{ fontSize: 12, color: "var(--text-secondary)" }}>
                The BorderControl NSIS installer automatically opens UDP 4242,
                UDP 4243, and TCP 4244 on Private networks.
              </div>
            </div>
            <span className="pill green">Auto-Configured</span>
          </div>
          <div className="data-row">
            <div>
              <div style={{ fontWeight: 600 }}>macOS &amp; Linux Permissions</div>
              <div style={{ fontSize: 12, color: "var(--text-secondary)" }}>
                macOS requires Accessibility permission in System Settings.
                Linux Wayland uses libei / RemoteDesktop portal or wlroots
                layer-shell automatically.
              </div>
            </div>
            <span className="pill">Cross-Platform</span>
          </div>
          <div className="data-row">
            <div>
              <div style={{ fontWeight: 600 }}>Open Source License (GPL-3.0-or-later)</div>
              <div style={{ fontSize: 12, color: "var(--text-secondary)" }}>
                BorderControl v1.0 is built on the LanMouse Rust KVM engine by
                Ferdinand Schober (<code>feschber/lan-mouse</code>), licensed
                under GNU GPL v3.0.
              </div>
            </div>
            <span className="pill cyan">v{snapshot.version}</span>
          </div>
        </div>
      </div>
    </div>
  );
}
