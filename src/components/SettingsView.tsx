import { useState } from "react";
import {
  Monitor,
  Network,
  RefreshCw,
  RotateCw,
  Save,
  Settings,
  Shield,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import type {
  AppSettings,
  AppSnapshot,
  RdpShadowStatus,
} from "../types/bordercontrol";

interface SettingsViewProps {
  snapshot: AppSnapshot;
  settings: AppSettings;
  autostart: boolean;
  rdpShadowStatus: RdpShadowStatus | null;
  onUpdateSettings: (next: AppSettings) => void;
  onToggleAutostart: (enabled: boolean) => void;
  onChangeListenPort: (port: number) => void;
  onRefreshIps: () => void;
  onConfigureFirewall: () => void;
  onConfigureRdpShadowing: (mode: number) => void;
  onOpenMacosAccessibility: () => void;
  onPromptMacosAccessibility: () => void;
  onRelaunchApp: () => void;
  onRelaunchAsAdmin: () => void;
}

export function SettingsView({
  snapshot,
  settings,
  autostart,
  rdpShadowStatus,
  onUpdateSettings,
  onToggleAutostart,
  onChangeListenPort,
  onRefreshIps,
  onConfigureFirewall,
  onConfigureRdpShadowing,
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
  const [savedSubnets, setSavedSubnets] = useState(
    (settings.scan_subnets ?? []).join(", ")
  );
  const [wanTimeoutMs, setWanTimeoutMs] = useState(
    String(settings.wan_scan_timeout_ms ?? 650)
  );
  const [shadowHostMode, setShadowHostMode] = useState<number>(
    rdpShadowStatus?.shadow_mode && rdpShadowStatus.shadow_mode >= 1 && rdpShadowStatus.shadow_mode <= 4
      ? rdpShadowStatus.shadow_mode
      : 1
  );

  const handleSaveNetwork = (e: React.FormEvent) => {
    e.preventDefault();
    const parsedListen = Number(listenPort);
    if (parsedListen > 0 && parsedListen <= 65535 && parsedListen !== snapshot.listen_port) {
      onChangeListenPort(parsedListen);
    }
    const parsedSubnets = savedSubnets
      .split(/[,;\n]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const parsedWanTimeout = Math.max(
      350,
      Math.min(3000, Number(wanTimeoutMs) || 650)
    );
    onUpdateSettings({
      ...settings,
      device_alias: alias.trim() || null,
      discovery_port: Number(discoveryPort) || 4243,
      clipboard_port: Number(clipboardPort) || 4244,
      putty_path: puttyPath.trim() || null,
      default_scan_cidr: defaultCidr.trim() || null,
      scan_subnets: parsedSubnets,
      wan_scan_timeout_ms: parsedWanTimeout,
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
              Default LAN / WAN Scan Range
            </label>
            <input
              id="set-cidr"
              className="input mono"
              placeholder="192.168.1.0/24, 10.0.20.0/24"
              value={defaultCidr}
              onChange={(e) => setDefaultCidr(e.target.value)}
            />
          </div>
          <div className="field-group">
            <label className="field-label" htmlFor="set-wan-timeout">
              WAN / Routed Probe Timeout (ms)
            </label>
            <input
              id="set-wan-timeout"
              className="input mono"
              type="number"
              min={350}
              max={3000}
              value={wanTimeoutMs}
              onChange={(e) => setWanTimeoutMs(e.target.value)}
            />
          </div>
          <div className="field-group" style={{ gridColumn: "1 / -1" }}>
            <label className="field-label" htmlFor="set-subnets">
              Saved Multi-Subnet LAN &amp; WAN Scan Targets (comma-separated CIDRs, ranges, or hostnames)
            </label>
            <input
              id="set-subnets"
              className="input mono"
              placeholder="192.168.1.0/24, 10.0.20.0/24, 172.16.10.0/24, office.example.com"
              value={savedSubnets}
              onChange={(e) => setSavedSubnets(e.target.value)}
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

      {/* Windows RDP Session Shadowing (Non-Disruptive Remote Support) */}
      <div className="panel">
        <div className="panel-header">
          <div>
            <h2 className="panel-title">
              <Monitor size={16} color="var(--accent-cyan)" />
              RDP Session Shadowing (Keep Active User Signed In)
            </h2>
            <p className="panel-subtitle">
              Attach to an active Windows desktop session via <code>mstsc /shadow</code>{" "}
              so connecting over RDP never boots the local user out of their session.
            </p>
          </div>
          {rdpShadowStatus?.supported && (
            <span
              className={`pill ${
                rdpShadowStatus.rdp_enabled &&
                rdpShadowStatus.remote_rpc_enabled &&
                rdpShadowStatus.shadow_mode &&
                rdpShadowStatus.shadow_mode > 0
                  ? "green"
                  : "amber"
              }`}
            >
              {rdpShadowStatus.summary}
            </span>
          )}
        </div>

        <div className="data-list">
          <div className="data-row">
            <div>
              <div style={{ fontWeight: 600 }}>Shadow Active Session by Default on RDP Launch</div>
              <div style={{ fontSize: 12, color: "var(--text-secondary)" }}>
                Queries the remote Windows session ID and launches <code>mstsc /shadow</code>{" "}
                instead of displacing the logged-in user
              </div>
            </div>
            <button
              type="button"
              className={`switch ${settings.rdp_shadow_enabled ? "on" : ""}`}
              onClick={() =>
                onUpdateSettings({
                  ...settings,
                  rdp_shadow_enabled: !settings.rdp_shadow_enabled,
                })
              }
            />
          </div>

          <div className="data-row">
            <div>
              <div style={{ fontWeight: 600 }}>Interactive Control (<code>/control</code>)</div>
              <div style={{ fontSize: 12, color: "var(--text-secondary)" }}>
                Allow mouse and keyboard control during shadow sessions (turn off for view-only)
              </div>
            </div>
            <button
              type="button"
              className={`switch ${settings.rdp_shadow_control ? "on" : ""}`}
              onClick={() =>
                onUpdateSettings({
                  ...settings,
                  rdp_shadow_control: !settings.rdp_shadow_control,
                })
              }
            />
          </div>

          <div className="data-row">
            <div>
              <div style={{ fontWeight: 600 }}>Skip User Consent Prompt (<code>/noConsentPrompt</code>)</div>
              <div style={{ fontSize: 12, color: "var(--text-secondary)" }}>
                Requires Shadow Mode 2 or 4 enabled on the target Windows host (for unattended PCs)
              </div>
            </div>
            <button
              type="button"
              className={`switch ${settings.rdp_shadow_no_consent ? "on" : ""}`}
              onClick={() =>
                onUpdateSettings({
                  ...settings,
                  rdp_shadow_no_consent: !settings.rdp_shadow_no_consent,
                })
              }
            />
          </div>

          {snapshot.os_name === "Windows" && (
            <div className="data-row">
              <div>
                <div style={{ fontWeight: 600 }}>Enable RDP Session Shadowing on This PC</div>
                <div style={{ fontSize: 12, color: "var(--text-secondary)" }}>
                  Turns on Remote Desktop, <code>AllowRemoteRPC</code>, Terminal Services Shadow policy,
                  and Firewall rules so other PCs can shadow this desktop without kicking you out.
                </div>
              </div>
              <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", justifyContent: "flex-end" }}>
                <select
                  className="select"
                  style={{ width: 205, padding: "5px 8px", fontSize: 12 }}
                  value={shadowHostMode}
                  onChange={(e) => setShadowHostMode(Number(e.target.value))}
                >
                  <option value={1}>1 · Full Control (Prompt)</option>
                  <option value={2}>2 · Full Control (No Prompt)</option>
                  <option value={3}>3 · View-Only (Prompt)</option>
                  <option value={4}>4 · View-Only (No Prompt)</option>
                </select>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => onConfigureRdpShadowing(shadowHostMode)}
                >
                  <Shield size={13} />
                  Apply Host Policy
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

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
