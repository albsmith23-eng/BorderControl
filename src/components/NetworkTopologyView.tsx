import { useEffect, useMemo, useRef, useState } from "react";
import {
  Box,
  Cpu,
  ExternalLink,
  FolderOpen,
  Globe,
  HardDrive,
  Laptop,
  Maximize2,
  Monitor,
  Network,
  Plus,
  Printer,
  Radar,
  RefreshCw,
  Router,
  Save,
  Server,
  Terminal,
  Trash2,
  Tv,
  Wifi,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import type {
  AppSettings,
  DeviceCategory,
  NetworkDevice,
  NetworkTopologyState,
  SaveNetworkDevicePayload,
  UnifiConnectConfig,
} from "../types/bordercontrol";
import {
  CATEGORY_LABELS,
  CATEGORY_OPTIONS,
  getDeviceActions,
  type DeviceActionSpec,
} from "../lib/deviceActions";

interface NetworkTopologyViewProps {
  topology: NetworkTopologyState;
  settings: AppSettings;
  onSyncUnifi: (cfg: UnifiConnectConfig) => Promise<void>;
  onStartScan: (cidr: string) => void;
  onRescanDevice: (id: string) => Promise<void>;
  onSaveDevice: (payload: SaveNetworkDevicePayload) => Promise<void>;
  onDeleteDevice: (id: string) => void;
  onLaunchAction: (params: {
    action: DeviceActionSpec["action"];
    ip: string;
    port?: number;
    username?: string;
  }) => void;
  onUpdateSettings: (next: AppSettings) => void;
  onOpenScanner: () => void;
}

export function CategoryIcon({
  category,
  size = 16,
}: {
  category: DeviceCategory;
  size?: number;
}) {
  switch (category) {
    case "router":
      return <Router size={size} />;
    case "switch":
      return <Network size={size} />;
    case "access_point":
      return <Wifi size={size} />;
    case "vm_host":
      return <Server size={size} />;
    case "vm":
      return <Box size={size} />;
    case "server":
      return <Cpu size={size} />;
    case "pc":
      return <Monitor size={size} />;
    case "printer":
      return <Printer size={size} />;
    case "projector":
      return <Tv size={size} />;
    case "nas":
      return <HardDrive size={size} />;
    case "peripheral":
      return <Laptop size={size} />;
    default:
      return <Globe size={size} />;
  }
}

interface PositionedNode {
  device: NetworkDevice;
  x: number;
  y: number;
  tier: number;
}

const NODE_W = 178;
const NODE_H = 82;
const H_GAP = 26;
const V_GAP = 72;

function computeHierarchyLayout(devices: NetworkDevice[]): {
  nodes: PositionedNode[];
  edges: Array<{
    id: string;
    from: PositionedNode;
    to: PositionedNode;
    label: string | null;
    isWifi: boolean;
  }>;
  width: number;
  height: number;
} {
  if (devices.length === 0) {
    return { nodes: [], edges: [], width: 760, height: 360 };
  }

  const byId = new Map(devices.map((d) => [d.id, d]));
  const childrenMap = new Map<string, NetworkDevice[]>();
  const roots: NetworkDevice[] = [];

  for (const d of devices) {
    if (d.parent_id && d.parent_id !== d.id && byId.has(d.parent_id)) {
      const list = childrenMap.get(d.parent_id) ?? [];
      list.push(d);
      childrenMap.set(d.parent_id, list);
    } else {
      roots.push(d);
    }
  }

  // Compute subtree leaf widths so siblings never overlap
  const visited = new Set<string>();
  const subtreeUnits = new Map<string, number>();

  const measure = (id: string): number => {
    if (visited.has(id)) return 1;
    visited.add(id);
    const kids = (childrenMap.get(id) ?? []).filter((k) => !visited.has(k.id));
    if (kids.length === 0) {
      subtreeUnits.set(id, 1);
      return 1;
    }
    const sum = kids.reduce((acc, k) => acc + measure(k.id), 0);
    const u = Math.max(1, sum);
    subtreeUnits.set(id, u);
    return u;
  };

  for (const r of roots) measure(r.id);

  // Place nodes recursively
  const placed = new Map<string, PositionedNode>();
  const visitedPlace = new Set<string>();

  const place = (dev: NetworkDevice, leftUnits: number, tier: number) => {
    if (visitedPlace.has(dev.id)) return;
    visitedPlace.add(dev.id);
    const units = subtreeUnits.get(dev.id) ?? 1;
    const centerUnit = leftUnits + units / 2;
    const x = 36 + centerUnit * (NODE_W + H_GAP) - NODE_W / 2;
    const y = 32 + tier * (NODE_H + V_GAP);
    placed.set(dev.id, { device: dev, x, y, tier });

    const kids = (childrenMap.get(dev.id) ?? []).filter((k) => !visitedPlace.has(k.id));
    let cursor = leftUnits;
    for (const kid of kids) {
      const kUnits = subtreeUnits.get(kid.id) ?? 1;
      place(kid, cursor, tier + 1);
      cursor += kUnits;
    }
  };

  let rootCursor = 0;
  for (const r of roots) {
    const u = subtreeUnits.get(r.id) ?? 1;
    place(r, rootCursor, 0);
    rootCursor += u;
  }

  // Catch any cycle/orphan nodes gracefully
  for (const d of devices) {
    if (!placed.has(d.id)) {
      place(d, rootCursor, 1);
      rootCursor += 1;
    }
  }

  const nodes = Array.from(placed.values());
  const edges: Array<{
    id: string;
    from: PositionedNode;
    to: PositionedNode;
    label: string | null;
    isWifi: boolean;
  }> = [];

  for (const node of nodes) {
    const pid = node.device.parent_id;
    if (pid && placed.has(pid)) {
      const parent = placed.get(pid)!;
      const uplink = node.device.uplink_port ?? null;
      edges.push({
        id: `${parent.device.id}->${node.device.id}`,
        from: parent,
        to: node,
        label: uplink,
        isWifi: Boolean(uplink?.toLowerCase().includes("wi-fi")),
      });
    }
  }

  const maxX = Math.max(...nodes.map((n) => n.x + NODE_W), 720) + 40;
  const maxY = Math.max(...nodes.map((n) => n.y + NODE_H), 340) + 40;
  return { nodes, edges, width: maxX, height: maxY };
}

export function NetworkTopologyView({
  topology,
  settings,
  onSyncUnifi,
  onStartScan,
  onRescanDevice,
  onSaveDevice,
  onDeleteDevice,
  onLaunchAction,
  onUpdateSettings,
  onOpenScanner,
}: NetworkTopologyViewProps) {
  const canvasRef = useRef<HTMLDivElement | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(
    topology.devices[0]?.id ?? null
  );
  const [zoom, setZoom] = useState(0.85);
  const [hasAutoFit, setHasAutoFit] = useState(false);
  const [showUnifiPanel, setShowUnifiPanel] = useState(false);
  const [showAddForm, setShowAddForm] = useState(false);
  const [rescanningId, setRescanningId] = useState<string | null>(null);
  const [syncingUnifi, setSyncingUnifi] = useState(false);

  // UniFi OS Connection Form State
  const [unifiUrl, setUnifiUrl] = useState(
    settings.unifi_url || (topology.gateway_ip ? `https://${topology.gateway_ip}` : "https://192.168.1.1")
  );
  const [unifiSite, setUnifiSite] = useState(settings.unifi_site || "default");
  const [unifiApiKey, setUnifiApiKey] = useState(settings.unifi_api_key || "");
  const [unifiUser, setUnifiUser] = useState(settings.unifi_username || "admin");
  const [unifiPassword, setUnifiPassword] = useState("");
  const [unifiIgnoreTls, setUnifiIgnoreTls] = useState(settings.unifi_ignore_tls);

  // Quick Add Device State
  const [newIp, setNewIp] = useState("");
  const [newName, setNewName] = useState("");
  const [newCat, setNewCat] = useState<DeviceCategory>("switch");
  const [newParent, setNewParent] = useState<string>("");
  const [newUplink, setNewUplink] = useState("");
  const [sshUser, setSshUser] = useState("");

  const selectedDevice =
    topology.devices.find((d) => d.id === selectedId) ?? topology.devices[0] ?? null;

  const layout = useMemo(
    () => computeHierarchyLayout(topology.devices),
    [topology.devices]
  );

  const fitToCanvas = () => {
    const el = canvasRef.current;
    if (!el || layout.width <= 0) return;
    const availW = Math.max(320, el.clientWidth - 20);
    const nextZoom = Math.max(0.55, Math.min(1, +(availW / layout.width).toFixed(2)));
    setZoom(nextZoom);
    el.scrollLeft = 0;
  };

  useEffect(() => {
    if (!hasAutoFit && canvasRef.current && layout.nodes.length > 0) {
      fitToCanvas();
      setHasAutoFit(true);
    }
  }, [layout.width, layout.nodes.length, hasAutoFit]);

  const handleUnifiSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSyncingUnifi(true);
    try {
      onUpdateSettings({
        ...settings,
        unifi_url: unifiUrl.trim() || null,
        unifi_site: unifiSite.trim() || "default",
        unifi_username: unifiUser.trim() || null,
        unifi_api_key: unifiApiKey.trim() || null,
        unifi_ignore_tls: unifiIgnoreTls,
      });
      await onSyncUnifi({
        url: unifiUrl.trim(),
        site: unifiSite.trim() || "default",
        api_key: unifiApiKey.trim() || null,
        username: unifiUser.trim() || null,
        password: unifiPassword || null,
        ignore_tls: unifiIgnoreTls,
      });
      setShowUnifiPanel(false);
    } finally {
      setSyncingUnifi(false);
    }
  };

  const handleAddSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newIp.trim()) return;
    await onSaveDevice({
      ip: newIp.trim(),
      hostname: newName.trim() || newIp.trim(),
      category: newCat,
      parent_id: newParent || null,
      uplink_port: newUplink.trim() || null,
      scan_ports_now: true,
    });
    setNewIp("");
    setNewName("");
    setNewUplink("");
    setShowAddForm(false);
  };

  const selectedActions = selectedDevice
    ? getDeviceActions(selectedDevice, {
        rdpShadowEnabled: settings.rdp_shadow_enabled,
      })
    : [];

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      {/* UniFi OS & Scan Control Bar */}
      <div className="panel" style={{ padding: "13px 16px" }}>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 12,
            flexWrap: "wrap",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
            <span className={`pill ${topology.unifi_connected ? "green" : ""}`}>
              <span
                className={`status-dot ${
                  topology.unifi_connected ? "online" : "locked"
                }`}
              />
              {topology.unifi_connected
                ? `UniFi OS: ${topology.unifi_controller_name ?? "Connected"}`
                : "UniFi OS: Not Linked"}
            </span>
            <span className="pill cyan">
              {topology.devices.length} Network Node{topology.devices.length === 1 ? "" : "s"}
            </span>
            {topology.scan.running && (
              <span className="pill amber">
                Scanning {topology.scan.scanned}/{topology.scan.total}…
              </span>
            )}
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <button
              id="btn-unifi-connect"
              type="button"
              className={`btn btn-sm ${showUnifiPanel ? "btn-primary" : ""}`}
              onClick={() => setShowUnifiPanel((v) => !v)}
            >
              <Router size={13} />
              {topology.unifi_connected ? "UniFi OS Server" : "Connect UniFi OS"}
            </button>
            <button
              id="btn-topo-scan"
              type="button"
              className="btn btn-sm"
              disabled={topology.scan.running}
              onClick={() => onStartScan(topology.scan.cidr || "192.168.1.0/24")}
            >
              <Radar size={13} />
              Scan LAN ({topology.scan.cidr})
            </button>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => {
                setShowAddForm((v) => !v);
              }}
            >
              <Plus size={13} />
              Add Device
            </button>
            <div style={{ display: "inline-flex", gap: 4 }}>
              <button
                type="button"
                className="btn btn-sm"
                title="Zoom Out"
                onClick={() => setZoom((z) => Math.max(0.5, +(z - 0.1).toFixed(2)))}
              >
                <ZoomOut size={13} />
              </button>
              <button
                type="button"
                className="btn btn-sm"
                title="Fit Entire Topology to View"
                onClick={fitToCanvas}
              >
                <Maximize2 size={12} />
                {Math.round(zoom * 100)}%
              </button>
              <button
                type="button"
                className="btn btn-sm"
                title="Zoom In"
                onClick={() => setZoom((z) => Math.min(1.4, +(z + 0.1).toFixed(2)))}
              >
                <ZoomIn size={13} />
              </button>
            </div>
          </div>
        </div>

        {/* Collapsible UniFi OS Server Sync Panel */}
        {showUnifiPanel && (
          <form
            onSubmit={handleUnifiSubmit}
            style={{
              marginTop: 14,
              paddingTop: 14,
              borderTop: "1px solid var(--border-subtle)",
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(175px, 1fr))",
              gap: 10,
              alignItems: "end",
            }}
          >
            <div className="field-group">
              <label className="field-label">UniFi OS Server URL</label>
              <input
                className="input mono"
                value={unifiUrl}
                onChange={(e) => setUnifiUrl(e.target.value)}
                placeholder="https://192.168.1.1"
              />
            </div>
            <div className="field-group">
              <label className="field-label">Site</label>
              <input
                className="input mono"
                value={unifiSite}
                onChange={(e) => setUnifiSite(e.target.value)}
                placeholder="default"
              />
            </div>
            <div className="field-group">
              <label className="field-label">API Key (Preferred)</label>
              <input
                className="input mono"
                type="password"
                value={unifiApiKey}
                onChange={(e) => setUnifiApiKey(e.target.value)}
                placeholder="X-API-KEY (optional)"
              />
            </div>
            <div className="field-group">
              <label className="field-label">Local Admin User</label>
              <input
                className="input"
                value={unifiUser}
                onChange={(e) => setUnifiUser(e.target.value)}
                placeholder="admin"
              />
            </div>
            <div className="field-group">
              <label className="field-label">Local Password</label>
              <input
                className="input"
                type="password"
                value={unifiPassword}
                onChange={(e) => setUnifiPassword(e.target.value)}
                placeholder="••••••••"
              />
            </div>
            <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
              <label
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 6,
                  fontSize: 11.5,
                  color: "var(--text-secondary)",
                  cursor: "pointer",
                }}
              >
                <input
                  type="checkbox"
                  checked={unifiIgnoreTls}
                  onChange={(e) => setUnifiIgnoreTls(e.target.checked)}
                />
                Self-signed TLS
              </label>
              <button
                type="submit"
                className="btn btn-primary btn-sm"
                disabled={syncingUnifi}
              >
                <RefreshCw size={13} />
                {syncingUnifi ? "Syncing…" : "Sync Topology"}
              </button>
            </div>
          </form>
        )}

        {topology.unifi_error && (
          <div className="alert-banner danger" style={{ marginTop: 12 }}>
            <span>UniFi OS Sync Error: {topology.unifi_error}</span>
          </div>
        )}
      </div>

      {/* Main Split: UniFi-Style Interactive Graph + Actionable Device Inspector */}
      <div className="net-topo-layout">
        <div
          ref={canvasRef}
          className="net-topo-canvas"
          aria-label="UniFi OS Style Network Topology Graph"
        >
          {topology.devices.length === 0 ? (
            <div
              style={{
                padding: "56px 24px",
                textAlign: "center",
                color: "var(--text-secondary)",
              }}
            >
              <div style={{ fontWeight: 600, color: "var(--text-primary)", fontSize: 15 }}>
                No Network Devices Discovered Yet
              </div>
              <p style={{ maxWidth: 460, margin: "8px auto 16px" }}>
                Run a fast <strong>LAN Scan</strong> to map switches, routers, VM
                hosts, VMs, PCs, and printers—or connect your{" "}
                <strong>UniFi OS Server</strong> to import live switch ports and
                uplinks.
              </p>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => onStartScan(topology.scan.cidr || "192.168.1.0/24")}
              >
                <Radar size={14} />
                Scan Subnet Now
              </button>
            </div>
          ) : (
            <div
              style={{
                width: layout.width * zoom,
                height: layout.height * zoom,
                position: "relative",
              }}
            >
              <div
                style={{
                  width: layout.width,
                  height: layout.height,
                  transform: `scale(${zoom})`,
                  transformOrigin: "top left",
                  position: "relative",
                }}
              >
                {/* SVG Uplink Curves */}
                <svg
                  width={layout.width}
                  height={layout.height}
                  style={{ position: "absolute", inset: 0, pointerEvents: "none" }}
                >
                  {layout.edges.map((edge) => {
                    const x1 = edge.from.x + NODE_W / 2;
                    const y1 = edge.from.y + NODE_H;
                    const x2 = edge.to.x + NODE_W / 2;
                    const y2 = edge.to.y;
                    const midY = y1 + (y2 - y1) * 0.52;
                    const isHighlighted =
                      selectedDevice &&
                      (edge.from.device.id === selectedDevice.id ||
                        edge.to.device.id === selectedDevice.id);
                    const labelText = edge.label
                      ? edge.label.length > 20
                        ? `${edge.label.slice(0, 19)}…`
                        : edge.label
                      : null;
                    const pillW = labelText ? Math.min(148, labelText.length * 6.1 + 14) : 0;
                    const labelX = x2;
                    const labelY = y2 - 14;
                    return (
                      <g key={edge.id}>
                        <path
                          d={`M ${x1} ${y1} C ${x1} ${midY}, ${x2} ${midY}, ${x2} ${y2}`}
                          fill="none"
                          stroke={
                            isHighlighted
                              ? "#22D3EE"
                              : edge.isWifi
                                ? "rgba(245, 158, 11, 0.45)"
                                : "rgba(148, 163, 184, 0.34)"
                          }
                          strokeWidth={isHighlighted ? 2.2 : 1.5}
                          strokeDasharray={edge.isWifi ? "5 4" : undefined}
                        />
                        {labelText && (
                          <g>
                            <rect
                              x={labelX - pillW / 2}
                              y={labelY - 10}
                              width={pillW}
                              height={15}
                              rx={4}
                              fill="#090D12"
                              stroke={
                                isHighlighted
                                  ? "rgba(34, 211, 238, 0.55)"
                                  : "rgba(255, 255, 255, 0.1)"
                              }
                              strokeWidth={1}
                            />
                            <text
                              x={labelX}
                              y={labelY + 1}
                              textAnchor="middle"
                              fill={isHighlighted ? "#22D3EE" : "#98A4B5"}
                              fontSize="9.5"
                              fontFamily="JetBrains Mono, monospace"
                            >
                              {labelText}
                            </text>
                          </g>
                        )}
                      </g>
                    );
                  })}
                </svg>

                {/* Interactive Device Nodes */}
                {layout.nodes.map(({ device, x, y }) => {
                  const isSel = selectedDevice?.id === device.id;
                  const actions = getDeviceActions(device, {
                    rdpShadowEnabled: settings.rdp_shadow_enabled,
                  });
                  const primaryAction = actions.find((a) => a.primary) ?? actions[0];
                  return (
                    <div
                      key={device.id}
                      onClick={() => {
                        setSelectedId(device.id);
                        setShowAddForm(false);
                      }}
                      className={`topo-node cat-${device.category} ${
                        isSel ? "selected" : ""
                      }`}
                      style={{ left: x, top: y, width: NODE_W, height: NODE_H }}
                    >
                      <div className="topo-node-head">
                        <span className={`topo-node-icon cat-${device.category}`}>
                          <CategoryIcon category={device.category} size={14} />
                        </span>
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div className="topo-node-title" title={device.hostname}>
                            {device.hostname}
                          </div>
                          <div className="topo-node-ip">
                            {device.ip}
                            {device.latency_ms !== null
                              ? ` · ${device.latency_ms.toFixed(1)}ms`
                              : ""}
                          </div>
                        </div>
                        <span
                          className={`status-dot ${
                            device.status === "online" ? "online" : "offline"
                          }`}
                        />
                      </div>

                      <div className="topo-node-foot">
                        <span className="topo-cat-tag">
                          {device.model || CATEGORY_LABELS[device.category]}
                        </span>
                        {primaryAction && (
                          <button
                            type="button"
                            className="topo-quick-btn"
                            title={`Connect via ${primaryAction.label} (${device.ip}:${primaryAction.port})`}
                            onClick={(e) => {
                              e.stopPropagation();
                              onLaunchAction({
                                action: primaryAction.action,
                                ip: device.ip,
                                port: primaryAction.port,
                              });
                            }}
                          >
                            {primaryAction.label}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Right Actionable Inspector Panel */}
        <div className="panel" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          {showAddForm ? (
            <form
              onSubmit={handleAddSubmit}
              style={{ display: "flex", flexDirection: "column", gap: 11 }}
            >
              <div className="panel-header" style={{ marginBottom: 0 }}>
                <h2 className="panel-title">Add Network Device</h2>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => setShowAddForm(false)}
                >
                  Cancel
                </button>
              </div>
              <div className="field-group">
                <label className="field-label">IP Address</label>
                <input
                  className="input mono"
                  required
                  placeholder="192.168.1.25"
                  value={newIp}
                  onChange={(e) => setNewIp(e.target.value)}
                />
              </div>
              <div className="field-group">
                <label className="field-label">Device Name</label>
                <input
                  className="input"
                  placeholder="e.g. Core-Switch-01 / Proxmox-01"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                />
              </div>
              <div className="field-group">
                <label className="field-label">Category</label>
                <select
                  className="select"
                  value={newCat}
                  onChange={(e) => setNewCat(e.target.value as DeviceCategory)}
                >
                  {CATEGORY_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field-group">
                <label className="field-label">Parent Uplink Node</label>
                <select
                  className="select"
                  value={newParent}
                  onChange={(e) => setNewParent(e.target.value)}
                >
                  <option value="">Auto-assign parent</option>
                  {topology.devices.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.hostname} ({d.ip})
                    </option>
                  ))}
                </select>
              </div>
              <div className="field-group">
                <label className="field-label">Port / Uplink Label (optional)</label>
                <input
                  className="input mono"
                  placeholder="e.g. Switch Port 6 · 1GbE"
                  value={newUplink}
                  onChange={(e) => setNewUplink(e.target.value)}
                />
              </div>
              <button type="submit" className="btn btn-primary">
                <Plus size={14} />
                Add &amp; Probe Open Ports
              </button>
            </form>
          ) : selectedDevice ? (
            <>
              <div className="panel-header" style={{ marginBottom: 0 }}>
                <div style={{ minWidth: 0 }}>
                  <h2 className="panel-title">
                    <CategoryIcon category={selectedDevice.category} size={16} />
                    <span
                      style={{
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {selectedDevice.hostname}
                    </span>
                  </h2>
                  <p className="panel-subtitle mono" style={{ fontFamily: "var(--font-mono)" }}>
                    {selectedDevice.ip}
                    {selectedDevice.mac ? ` · ${selectedDevice.mac}` : ""}
                  </p>
                </div>
                <span className={`pill ${selectedDevice.status === "online" ? "green" : "red"}`}>
                  {selectedDevice.status}
                </span>
              </div>

              {/* Actionable 1-Click Launchers */}
              <div>
                <div className="field-label" style={{ marginBottom: 8 }}>
                  Connect &amp; Manage
                </div>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 7 }}>
                  {selectedActions.map((act) => (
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
                          ip: selectedDevice.ip,
                          port: act.port,
                          username: sshUser.trim() || undefined,
                        })
                      }
                    >
                      {(act.action === "rdp" ||
                        act.action === "rdp_shadow" ||
                        act.action === "rdp_view" ||
                        act.action === "rdp_standard") && <Monitor size={13} />}
                      {(act.action === "http" || act.action === "https" || act.action === "web") && (
                        <ExternalLink size={13} />
                      )}
                      {(act.action === "ssh" || act.action === "telnet") && (
                        <Terminal size={13} />
                      )}
                      {act.action === "smb" && <FolderOpen size={13} />}
                      {act.label}
                    </button>
                  ))}
                </div>

                {(selectedActions.some((a) => a.action === "ssh") ||
                  selectedDevice.category === "switch" ||
                  selectedDevice.category === "router" ||
                  selectedDevice.category === "vm_host") && (
                  <div className="field-group" style={{ marginTop: 10 }}>
                    <label className="field-label">PuTTY SSH Username (optional)</label>
                    <input
                      className="input mono"
                      placeholder="e.g. root or admin"
                      value={sshUser}
                      onChange={(e) => setSshUser(e.target.value)}
                    />
                  </div>
                )}
              </div>

              {/* Open Ports */}
              <div>
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    marginBottom: 8,
                  }}
                >
                  <span className="field-label">
                    Open Ports ({selectedDevice.open_ports.length})
                  </span>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    disabled={rescanningId === selectedDevice.id}
                    onClick={async () => {
                      setRescanningId(selectedDevice.id);
                      try {
                        await onRescanDevice(selectedDevice.id);
                      } finally {
                        setRescanningId(null);
                      }
                    }}
                  >
                    <RefreshCw size={12} />
                    {rescanningId === selectedDevice.id ? "Probing…" : "Rescan Ports"}
                  </button>
                </div>

                {selectedDevice.open_ports.length === 0 ? (
                  <div style={{ fontSize: 12, color: "var(--text-muted)" }}>
                    No open management ports scanned yet. Click Rescan Ports.
                  </div>
                ) : (
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                    {selectedDevice.open_ports.map((op) => (
                      <button
                        key={op.port}
                        type="button"
                        className="pill cyan"
                        style={{ cursor: "pointer" }}
                        title={`Launch ${op.service} on port ${op.port}`}
                        onClick={() => {
                          const action =
                            op.port === 3389
                              ? settings.rdp_shadow_enabled
                                ? "rdp_shadow"
                                : "rdp_standard"
                              : op.port === 22
                                ? "ssh"
                                : op.port === 23
                                  ? "telnet"
                                  : op.port === 5900
                                    ? "vnc"
                                    : op.port === 445
                                      ? "smb"
                                      : op.port === 80 || op.port === 8080 || op.port === 631
                                        ? "http"
                                        : "https";
                          onLaunchAction({
                            action,
                            ip: selectedDevice.ip,
                            port: op.port,
                            username: sshUser.trim() || undefined,
                          });
                        }}
                      >
                        :{op.port} {op.service}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Device Metadata & Topology Parent */}
              <div className="data-list">
                {selectedDevice.subnet && (
                  <div className="data-row" style={{ padding: "8px 10px" }}>
                    <span style={{ color: "var(--text-muted)", fontSize: 12 }}>Subnet / Scope</span>
                    <span
                      style={{
                        fontSize: 12,
                        fontFamily: "var(--font-mono)",
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 6,
                      }}
                    >
                      {selectedDevice.subnet}
                      {selectedDevice.is_wan && <span className="pill amber">WAN</span>}
                    </span>
                  </div>
                )}
                <div className="data-row" style={{ padding: "8px 10px" }}>
                  <span style={{ color: "var(--text-muted)", fontSize: 12 }}>Vendor</span>
                  <span style={{ fontSize: 12.5, fontWeight: 500 }}>
                    {selectedDevice.vendor || "Unknown"}
                  </span>
                </div>
                <div className="data-row" style={{ padding: "8px 10px" }}>
                  <span style={{ color: "var(--text-muted)", fontSize: 12 }}>Category</span>
                  <select
                    className="select"
                    style={{ width: 165, padding: "4px 8px", fontSize: 12 }}
                    value={selectedDevice.category}
                    onChange={(e) =>
                      onSaveDevice({
                        id: selectedDevice.id,
                        ip: selectedDevice.ip,
                        mac: selectedDevice.mac,
                        hostname: selectedDevice.hostname,
                        vendor: selectedDevice.vendor,
                        category: e.target.value as DeviceCategory,
                        parent_id: selectedDevice.parent_id,
                        uplink_port: selectedDevice.uplink_port,
                        model: selectedDevice.model,
                        notes: selectedDevice.notes,
                        scan_ports_now: false,
                      })
                    }
                  >
                    {CATEGORY_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="data-row" style={{ padding: "8px 10px" }}>
                  <span style={{ color: "var(--text-muted)", fontSize: 12 }}>Uplink Parent</span>
                  <select
                    className="select"
                    style={{ width: 165, padding: "4px 8px", fontSize: 12 }}
                    value={selectedDevice.parent_id ?? ""}
                    onChange={(e) =>
                      onSaveDevice({
                        id: selectedDevice.id,
                        ip: selectedDevice.ip,
                        mac: selectedDevice.mac,
                        hostname: selectedDevice.hostname,
                        vendor: selectedDevice.vendor,
                        category: selectedDevice.category,
                        parent_id: e.target.value || null,
                        uplink_port: selectedDevice.uplink_port,
                        model: selectedDevice.model,
                        notes: selectedDevice.notes,
                        scan_ports_now: false,
                      })
                    }
                  >
                    <option value="">None (Root)</option>
                    {topology.devices
                      .filter((d) => d.id !== selectedDevice.id)
                      .map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.hostname}
                        </option>
                      ))}
                  </select>
                </div>
              </div>

              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  paddingTop: 4,
                  gap: 8,
                }}
              >
                <button
                  type="button"
                  className="btn btn-danger btn-sm"
                  disabled={selectedDevice.is_local_host}
                  onClick={() => onDeleteDevice(selectedDevice.id)}
                >
                  <Trash2 size={13} />
                  Remove
                </button>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={onOpenScanner}
                >
                  <Save size={13} />
                  Open Full Table
                </button>
              </div>
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
}
