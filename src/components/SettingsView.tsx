import { useState } from "react";
import {
  Network,
  RefreshCw,
  RotateCw,
  Save,
  Settings,
  Shield,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import type { AppSettings, AppSnapshot } from "../types/bordercontrol";

interface SettingsViewProps {
  snapshot: AppSnapshot;
  settings: AppSettings;
  autostart: boolean;
  onUpdateSettings: (next: AppSettings) => void;
  onToggleAutostart: (enabled: boolean) => void;
  onChangeListenPort: (port: number) => void;
  onRefreshIps: () => void;
  onConfigureFirewall: () => void;
  onOpenMacosAccessibility: () => void;
  onPromptMacosAccessibility: () => void;
  onRelaunchApp: () => void;
  onRelaunchAsAdmin: () => void;
}

export function SettingsView({
  snapshot,
  settings,
  autostart,
  onUpdateSettings,
  onToggleAutostart,
  onChangeListenPort,
  onRefreshIps,
  onConfigureFirewall,
  onOpenMacosAccessibility,
  onPromptMacosAccessibility,
  onRelaunchApp,
  onRelaunchAsAdmin,
}: SettingsViewProps) {
  const [alias, setAlias] = useState(settings.device_alias ?? "");
  const [listenPort, setListenPort] = useState(String(snapshot.listen_port));
  const [discoveryPort, setDiscoveryPort] = useState(
    String(settings.discovery_port)
  );
  const [clipboardPort, setClipboardPort] = useState(
    String(settings.clipboard_port)
  );
  const [puttyPath, setPuttyPath] = useState(settings.putty_path ?? "");
  const [defaultCidr, setDefaultCidr] = useState(
    settings.default_scan_cidr ?? ""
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
      putty_path: puttyPath.trim() || null,
      default_scan_cidr: defaultCidr.trim() || null,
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
          <div className="field-group">
            <label className="field-label" htmlFor="set-putty">
              PuTTY Path (SSH / Telnet)
            </label>
            <input
              id="set-putty"
              className="input mono"
              placeholder="C:\Program Files\PuTTY\putty.exe"
              value={puttyPath}
              onChange={(e) => setPuttyPath(e.target.value)}
            />
          </div>
          <div className="field-group">
            <label className="field-label" htmlFor="set-cidr">
              Default LAN Scan Range
            </label>
            <input
              id="set-cidr"
              className="input mono"
              placeholder="192.168.1.0/24"
              value={defaultCidr}
              onChange={(e) => setDefaultCidr(e.target.value)}
            />
          </div>
        </div>

        <div className="data-list" style={{ marginTop: 14 }}>
          <div className="data-row">
            <div style={{ minWidth: 0 }}>
              <div style={{ fontWeight: 600 }}>Detected Active LAN IPv4 Addresses</div>
              <div
                className="selectable"
                style={{
                  fontFamily: "var(--font-mono)",
                  fontSize: 12,
                  color: "var(--text-secondary)",
                  marginTop: 2,
                }}
              >
                {snapshot.local_ips.length > 0
                  ? snapshot.local_ips.join("  ·  ")
                  : "No active non-link-local LAN IPv4 detected"}
              </div>
            </div>
            <button
              type="button"
              className="btn btn-sm"
              onClick={onRefreshIps}
            >
              <RefreshCw size={13} />
              Refresh IPs
            </button>
          </div>
        </div>

        {snapshot.port_error && (
          <div className="alert-banner danger" style={{ marginTop: 12 }}>
            {snapshot.port_error}
          </div>
        )}
      </form>

      {/* Platform Permissions, Admin Elevation & Attribution */}
      <div className="panel">
        <div className="panel-header">
          <div>
            <h2 className="panel-title">
              <Shield size={16} color="var(--accent-emerald)" />
              Platform Permissions &amp; Licensing
            </h2>
            <p className="panel-subtitle">
              Config directory:{" "}
              <code className="selectable">{snapshot.config_dir}</code>
            </p>
          </div>
        </div>

        <div className="data-list">
          {snapshot.os_name === "Windows" && (
            <div className="data-row">
              <div>
                <div style={{ fontWeight: 600 }}>
                  Windows Administrator Elevation (Elevated / UAC Windows)
                </div>
                <div style={{ fontSize: 12, color: "var(--text-secondary)" }}>
                  Required on receiving Windows PCs only if you want remote clicks &amp;
                  keystrokes to work inside Administrator apps, Task Manager, or UAC prompts.
                </div>
              </div>
              <div style={{ display: "flex", gap: 8, alignItems: "center", flexShrink: 0 }}>
                {snapshot.is_elevated ? (
                  <span className="pill green">
                    <ShieldCheck size={11} />
                    Administrator
                  </span>
                ) : (
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={onRelaunchAsAdmin}
                  >
                    <Shield size={13} />
                    Relaunch as Admin
                  </button>
                )}
              </div>
            </div>
          )}

          <div className="data-row">
            <div>
              <div style={{ fontWeight: 600 }}>Windows Firewall Rules</div>
              <div style={{ fontSize: 12, color: "var(--text-secondary)" }}>
                Allow UDP {snapshot.listen_port}, UDP {settings.discovery_port},
                and TCP {settings.clipboard_port} on Private &amp; Domain networks
                (auto-configured by the elevated Windows installer).
              </div>
            </div>
            {snapshot.os_name === "Windows" ? (
              <button
                type="button"
                className="btn btn-sm"
                onClick={onConfigureFirewall}
              >
                <Shield size={13} />
                Allow in Firewall
              </button>
            ) : (
              <span className="pill green">Auto-Configured on Win</span>
            )}
          </div>

          <div className="data-row">
            <div>
              <div style={{ fontWeight: 600 }}>macOS Accessibility &amp; Input Monitoring</div>
              <div style={{ fontSize: 12, color: "var(--text-secondary)" }}>
                macOS requires Accessibility trust. After an in-place upgrade, remove (−)
                and re-add (+) BorderControl in System Settings → Privacy &amp; Security →
                Accessibility, then relaunch.
              </div>
            </div>
            {snapshot.os_name === "macOS" ? (
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap", justifyContent: "flex-end" }}>
                <span
                  className={`pill ${
                    snapshot.macos_accessibility_trusted ? "green" : "amber"
                  }`}
                >
                  {snapshot.macos_accessibility_trusted ? (
                    <ShieldCheck size={11} />
                  ) : (
                    <ShieldAlert size={11} />
                  )}
                  {snapshot.macos_accessibility_trusted ? "Trusted" : "Action Needed"}
                </span>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={onPromptMacosAccessibility}
                >
                  Prompt Permission
                </button>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={onOpenMacosAccessibility}
                >
                  Open Accessibility
                </button>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={onRelaunchApp}
                >
                  <RotateCw size={12} />
                  Relaunch
                </button>
              </div>
            ) : (
              <span className="pill">Cross-Platform</span>
            )}
          </div>

          <div className="data-row">
            <div>
              <div style={{ fontWeight: 600 }}>Open Source License (GPL-3.0-or-later)</div>
              <div style={{ fontSize: 12, color: "var(--text-secondary)" }}>
                BorderControl is built on the LanMouse Rust KVM engine by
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
