import { useMemo } from "react";
import {
  Activity,
  ArrowRight,
  Clipboard,
  Copy,
  Crosshair,
  ExternalLink,
  FolderOpen,
  Lock,
  Monitor,
  Network,
  Radar,
  Router,
  Send,
  Shield,
  ShieldCheck,
  Terminal,
  Unlock,
} from "lucide-react";
import type {
  AppSettings,
  AppSnapshot,
  ClipboardEntry,
  DiscoveredPeer,
  EdgePosition,
  LogEntry,
  NavTab,
  NetworkTopologyState,
} from "../types/bordercontrol";
import {
  CATEGORY_LABELS,
  getDeviceActions,
  type DeviceActionSpec,
} from "../lib/deviceActions";
import { CategoryIcon } from "./NetworkTopologyView";

interface DashboardViewProps {
  snapshot: AppSnapshot;
  settings: AppSettings;
  peers: DiscoveredPeer[];
  topology: NetworkTopologyState;
  clipboardHistory: ClipboardEntry[];
  logs: LogEntry[];
  defaultCidr: string;
  onNavigate: (tab: NavTab) => void;
  onStartScan: (cidr: string) => void;
  onToggleLock: () => void;
  onReleaseCursor: () => void;
  onPushClipboard: () => void;
  onConfigureFirewall: () => void;
  onToggleClient: (handle: number, active: boolean) => void;
  onCopyText: (text: string, label: string) => void;
  onLaunchAction: (params: {
    action: DeviceActionSpec["action"];
    ip: string;
    port?: number;
  }) => void;
}

export function DashboardView({
  snapshot,
  settings,
  peers,
  topology,
  clipboardHistory,
  logs,
  defaultCidr,
  onNavigate,
  onStartScan,
  onToggleLock,
  onReleaseCursor,
  onPushClipboard,
  onConfigureFirewall,
  onToggleClient,
  onCopyText,
  onLaunchAction,
}: DashboardViewProps) {
  const activeClients = snapshot.clients.filter((c) => c.active);
  const onlineDevices = topology.devices.filter((d) => d.status === "online");
  const authorizedCount = Object.keys(snapshot.authorized_keys).length;

  const meanRtt = useMemo(() => {
    const samples: number[] = [];
    for (const p of peers) {
      if (p.latency_ms !== null) samples.push(p.latency_ms);
    }
    for (const d of topology.devices) {
      if (!d.is_local_host && d.latency_ms !== null) samples.push(d.latency_ms);
    }
    if (samples.length === 0) return null;
    return samples.reduce((a, b) => a + b, 0) / samples.length;
  }, [peers, topology.devices]);

  const categoryBreakdown = useMemo(() => {
    let routers = 0;
    let switchesAndAps = 0;
    let vmHostsAndVms = 0;
    let pcsAndServers = 0;
    let printersAndNas = 0;
    for (const d of topology.devices) {
      if (d.category === "router") routers++;
      else if (d.category === "switch" || d.category === "access_point") switchesAndAps++;
      else if (d.category === "vm_host" || d.category === "vm") vmHostsAndVms++;
      else if (d.category === "pc" || d.category === "server") pcsAndServers++;
      else printersAndNas++;
    }
    return [
      { label: "Routers / Gateways", count: routers, tone: "cyan" as const },
      { label: "Switches & APs", count: switchesAndAps, tone: "cyan" as const },
      { label: "VM Hosts & VMs", count: vmHostsAndVms, tone: "green" as const },
      { label: "PCs & Servers", count: pcsAndServers, tone: "green" as const },
      { label: "Printers, Projectors & NAS", count: printersAndNas, tone: "amber" as const },
    ];
  }, [topology.devices]);

  // Surface top actionable non-local devices (Routers, VM Hosts, VMs, Switches, Printers, Servers)
  const quickConnectDevices = useMemo(() => {
    return topology.devices
      .filter((d) => !d.is_local_host)
      .slice(0, 6);
  }, [topology.devices]);

  const recentLogs = useMemo(() => logs.slice(-6).reverse(), [logs]);
  const latestClipboard = clipboardHistory[0] ?? null;

  const clientAtEdge = (edge: EdgePosition) =>
    snapshot.clients.find((c) => c.pos === edge && c.active) ??
    snapshot.clients.find((c) => c.pos === edge) ??
    null;

  const scanPct =
    topology.scan.total > 0
      ? Math.min(100, Math.round((topology.scan.scanned / topology.scan.total) * 100))
      : 0;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      {/* Pending Approval Alert */}
      {snapshot.pending_attempts.length > 0 && (
        <div className="alert-banner">
          <span>
            <strong>{snapshot.pending_attempts.length} incoming KVM connection request(s)</strong>{" "}
            awaiting fingerprint approval.
          </span>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => onNavigate("discovery")}
          >
            Review in KVM Radar
            <ArrowRight size={13} />
          </button>
        </div>
      )}

      {/* Top KPI Strip */}
      <div className="health-strip">
        <div className="metric-tile">
          <span className="metric-label">Software KVM Engine</span>
          <div className="metric-value">
            <span
              className={`status-dot ${
                !snapshot.daemon_connected
                  ? "offline"
                  : snapshot.capture_locked
                    ? "locked"
                    : "online"
              }`}
            />
            {!snapshot.daemon_connected
              ? "Offline"
              : snapshot.capture_locked
                ? "Cursor Locked"
                : "Active"}
          </div>
          <div className="metric-sub">
            {activeClients.length} armed border{activeClients.length === 1 ? "" : "s"} · UDP :
            {snapshot.listen_port}
          </div>
        </div>

        <div className="metric-tile">
          <span className="metric-label">Network Topology</span>
          <div className="metric-value">
            <Network size={18} color="var(--accent-cyan)" />
            {onlineDevices.length}
            <span style={{ fontSize: 13, fontWeight: 500, color: "var(--text-muted)" }}>
              / {topology.devices.length} online
            </span>
          </div>
          <div className="metric-sub">
            {topology.unifi_connected
              ? `UniFi OS · ${topology.unifi_controller_name ?? "Synced"}`
              : topology.gateway_ip
                ? `Gateway ${topology.gateway_ip}`
                : "Standalone LAN Inventory"}
          </div>
        </div>

        <div className="metric-tile">
          <span className="metric-label">Local Node &amp; RTT</span>
          <div className="metric-value">
            <Activity size={18} color="var(--accent-emerald)" />
            {meanRtt !== null ? `${meanRtt.toFixed(2)} ms` : "Ready"}
          </div>
          <div className="metric-sub mono">
            {snapshot.local_ips[0] || "No LAN IP"} · {snapshot.os_name}
          </div>
        </div>

        <div className="metric-tile">
          <span className="metric-label">Trust &amp; Clipboard</span>
          <div className="metric-value">
            <ShieldCheck size={18} color="var(--accent-emerald)" />
            {authorizedCount} key{authorizedCount === 1 ? "" : "s"}
          </div>
          <div className="metric-sub">
            Clipboard {settings.clipboard_sync_enabled ? "Sync On" : "Paused"} ·{" "}
            {clipboardHistory.length} transfer{clipboardHistory.length === 1 ? "" : "s"}
          </div>
        </div>
      </div>

      {/* Quick Action Command Strip */}
      <div className="panel" style={{ padding: "12px 16px" }}>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 10,
            flexWrap: "wrap",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <button
              id="dash-scan-lan"
              type="button"
              className="btn btn-primary btn-sm"
              disabled={topology.scan.running}
              onClick={() => onStartScan(topology.scan.cidr || defaultCidr)}
            >
              <Radar size={13} />
              {topology.scan.running
                ? `Scanning ${scanPct}%…`
                : `Scan LAN (${topology.scan.cidr || defaultCidr})`}
            </button>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => onNavigate("network")}
            >
              <Router size={13} />
              Open Topology Graph
            </button>
            <button
              type="button"
              className={`btn btn-sm ${snapshot.capture_locked ? "btn-amber" : ""}`}
              onClick={onToggleLock}
            >
              {snapshot.capture_locked ? <Lock size={13} /> : <Unlock size={13} />}
              {snapshot.capture_locked ? "Unlock Cursor" : "Lock Cursor"}
            </button>
            <button
              type="button"
              className="btn btn-sm"
              onClick={onReleaseCursor}
            >
              <Crosshair size={13} />
              Release Cursor
            </button>
            <button
              type="button"
              className="btn btn-sm"
              disabled={!settings.clipboard_sync_enabled}
              onClick={onPushClipboard}
            >
              <Send size={13} />
              Push Clipboard
            </button>
            {snapshot.os_name === "Windows" && (
              <button
                type="button"
                className="btn btn-sm"
                onClick={onConfigureFirewall}
              >
                <Shield size={13} />
                Allow Firewall
              </button>
            )}
          </div>
        </div>

        {topology.scan.running && (
          <div style={{ marginTop: 10 }}>
            <div className="progress-track">
              <div className="progress-fill" style={{ width: `${scanPct}%` }} />
            </div>
          </div>
        )}
      </div>

      {/* Main Two-Column Overview Grid */}
      <div className="dash-grid">
        {/* Left Column: Actionable Network Quick-Connect & Inventory Summary */}
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <div className="panel">
            <div className="panel-header">
              <div>
                <h2 className="panel-title">
                  <Network size={16} color="var(--accent-cyan)" />
                  Quick Connect — Network Devices
                </h2>
                <p className="panel-subtitle">
                  1-click RDP, Web Admin, and PuTTY SSH/Telnet launch across discovered
                  infrastructure &amp; hosts
                </p>
              </div>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => onNavigate("scanner")}
              >
                Full Scanner
                <ArrowRight size={13} />
              </button>
            </div>

            {/* Category Summary Pills */}
            <div className="dash-category-row">
              {categoryBreakdown.map((item) => (
                <button
                  key={item.label}
                  type="button"
                  className="dash-cat-chip"
                  onClick={() => onNavigate("scanner")}
                >
                  <span style={{ color: "var(--text-secondary)", fontSize: 11.5 }}>
                    {item.label}
                  </span>
                  <span className={`pill ${item.count > 0 ? item.tone : ""}`}>
                    {item.count}
                  </span>
                </button>
              ))}
            </div>

            {quickConnectDevices.length === 0 ? (
              <div
                style={{
                  padding: "24px 12px",
                  textAlign: "center",
                  color: "var(--text-muted)",
                  fontSize: 12.5,
                }}
              >
                Run <strong>Scan LAN</strong> or connect your{" "}
                <strong>UniFi OS Server</strong> to populate actionable devices here.
              </div>
            ) : (
              <div className="data-list" style={{ marginTop: 12 }}>
                {quickConnectDevices.map((dev) => {
                  const actions = getDeviceActions(dev, {
                    rdpShadowEnabled: settings.rdp_shadow_enabled,
                  }).slice(0, 2);
                  return (
                    <div key={dev.id} className="data-row" style={{ padding: "9px 12px" }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0, flex: 1 }}>
                        <span className={`topo-node-icon cat-${dev.category}`}>
                          <CategoryIcon category={dev.category} size={14} />
                        </span>
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div
                            style={{
                              fontWeight: 600,
                              fontSize: 13,
                              overflow: "hidden",
                              textOverflow: "ellipsis",
                              whiteSpace: "nowrap",
                            }}
                          >
                            {dev.hostname}
                          </div>
                          <div
                            style={{
                              fontFamily: "var(--font-mono)",
                              fontSize: 11,
                              color: "var(--text-muted)",
                              overflow: "hidden",
                              textOverflow: "ellipsis",
                              whiteSpace: "nowrap",
                            }}
                          >
                            {dev.ip} · {CATEGORY_LABELS[dev.category]}
                            {dev.latency_ms !== null
                              ? ` · ${dev.latency_ms.toFixed(1)}ms`
                              : ""}
                          </div>
                        </div>
                      </div>

                      <div style={{ display: "flex", gap: 6, flexShrink: 0 }}>
                        {actions.map((act) => (
                          <button
                            key={act.id}
                            type="button"
                            className={`btn btn-sm ${
                              act.primary
                                ? "btn-primary"
                                : act.tone === "amber"
                                  ? "btn-amber"
                                  : ""
                            }`}
                            onClick={() =>
                              onLaunchAction({
                                action: act.action,
                                ip: dev.ip,
                                port: act.port,
                              })
                            }
                          >
                            {(act.action === "rdp" ||
                              act.action === "rdp_shadow" ||
                              act.action === "rdp_view" ||
                              act.action === "rdp_standard") && <Monitor size={12} />}
                            {(act.action === "http" ||
                              act.action === "https" ||
                              act.action === "web") && <ExternalLink size={12} />}
                            {(act.action === "ssh" || act.action === "telnet") && (
                              <Terminal size={12} />
                            )}
                            {act.action === "smb" && <FolderOpen size={12} />}
                            {act.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Right Column: Mini KVM Compass, Clipboard & Recent Events */}
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          {/* Mini KVM Edge Matrix */}
          <div className="panel">
            <div className="panel-header">
              <div>
                <h2 className="panel-title">
                  <Monitor size={16} color="var(--accent-cyan)" />
                  KVM Screen Borders
                </h2>
                <p className="panel-subtitle">
                  Active mouse &amp; keyboard crossing edges
                </p>
              </div>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => onNavigate("topology")}
              >
                Edit Map
                <ArrowRight size={13} />
              </button>
            </div>

            <div className="dash-mini-compass">
              {(["top", "left", "right", "bottom"] as EdgePosition[]).map((edge) => {
                const c = clientAtEdge(edge);
                return (
                  <div
                    key={edge}
                    className={`dash-edge-pill edge-${edge} ${c?.active ? "armed" : ""}`}
                    onClick={() =>
                      c ? onToggleClient(c.handle, !c.active) : onNavigate("topology")
                    }
                    title={
                      c
                        ? `Click to ${c.active ? "pause" : "arm"} ${c.hostname || c.fix_ips[0]}`
                        : `Configure ${edge} edge`
                    }
                  >
                    <span className="dash-edge-dir">{edge}</span>
                    <span className="dash-edge-host">
                      {c ? c.hostname || c.fix_ips[0] || `Device #${c.handle}` : "Unbound"}
                    </span>
                  </div>
                );
              })}

              <div className="dash-edge-center">
                <span
                  className={`status-dot ${
                    snapshot.capture_locked ? "locked" : "online"
                  }`}
                />
                <span
                  style={{
                    fontWeight: 700,
                    fontSize: 12,
                    fontFamily: "var(--font-display)",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                    maxWidth: "100%",
                  }}
                >
                  {snapshot.local_hostname}
                </span>
              </div>
            </div>
          </div>

          {/* Latest Clipboard + Subsystem Health */}
          <div className="panel">
            <div className="panel-header" style={{ marginBottom: 10 }}>
              <h2 className="panel-title">
                <Clipboard size={15} color="var(--accent-cyan)" />
                Latest Clipboard Sync
              </h2>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => onNavigate("clipboard")}
              >
                History
                <ArrowRight size={13} />
              </button>
            </div>

            {latestClipboard ? (
              <div className="data-row" style={{ padding: "9px 11px" }}>
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ display: "flex", gap: 6, alignItems: "center", marginBottom: 3 }}>
                    <span
                      className={`pill ${
                        latestClipboard.direction === "sent" ? "cyan" : "green"
                      }`}
                    >
                      {latestClipboard.direction}
                    </span>
                    <span style={{ fontSize: 12, fontWeight: 600 }}>
                      {latestClipboard.peer_name}
                    </span>
                    <span style={{ fontSize: 11, color: "var(--text-muted)", fontFamily: "var(--font-mono)" }}>
                      {latestClipboard.timestamp}
                    </span>
                  </div>
                  <div
                    style={{
                      fontFamily: "var(--font-mono)",
                      fontSize: 11.5,
                      color: "var(--text-secondary)",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                    }}
                  >
                    {latestClipboard.preview}
                  </div>
                </div>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() =>
                    onCopyText(latestClipboard.full_text, "Copied clipboard item")
                  }
                >
                  <Copy size={12} />
                </button>
              </div>
            ) : (
              <div style={{ fontSize: 12, color: "var(--text-muted)" }}>
                No clipboard transfers yet in this session.
              </div>
            )}
          </div>

          {/* Recent Engine Activity */}
          <div className="panel">
            <div className="panel-header" style={{ marginBottom: 10 }}>
              <h2 className="panel-title">
                <Activity size={15} color="var(--accent-emerald)" />
                Recent Engine Activity
              </h2>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => onNavigate("telemetry")}
              >
                All Logs
                <ArrowRight size={13} />
              </button>
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
              {recentLogs.length === 0 ? (
                <div style={{ fontSize: 12, color: "var(--text-muted)" }}>
                  Waiting for engine events…
                </div>
              ) : (
                recentLogs.map((entry) => (
                  <div
                    key={entry.id}
                    style={{
                      display: "grid",
                      gridTemplateColumns: "62px 44px 1fr",
                      gap: 8,
                      fontFamily: "var(--font-mono)",
                      fontSize: 11,
                      padding: "4px 6px",
                      borderRadius: 5,
                      background: "var(--bg-recessed)",
                    }}
                  >
                    <span style={{ color: "var(--text-muted)" }}>
                      {entry.timestamp.slice(0, 8)}
                    </span>
                    <span className={`log-lvl-${entry.level}`}>{entry.level}</span>
                    <span
                      style={{
                        color: "var(--text-secondary)",
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                      }}
                      title={entry.message}
                    >
                      {entry.message}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
