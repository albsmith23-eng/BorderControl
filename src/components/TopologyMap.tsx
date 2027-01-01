import { useEffect, useState } from "react";
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  GripVertical,
  Laptop,
  Monitor,
  Plus,
  Power,
  RefreshCw,
  Save,
  Shield,
  ShieldCheck,
  Trash2,
  Wifi,
} from "lucide-react";
import type {
  AppSnapshot,
  ClientView,
  DiscoveredPeer,
  EdgePosition,
} from "../types/bordercontrol";

interface TopologyMapProps {
  snapshot: AppSnapshot;
  peers: DiscoveredPeer[];
  onMoveClient: (handle: number, pos: EdgePosition) => void;
  onToggleClient: (handle: number, active: boolean) => void;
  onUpdateClient: (payload: {
    handle: number;
    hostname: string | null;
    fix_ips: string[];
    port: number;
    pos: EdgePosition;
    enter_hook: string | null;
    leave_hook: string | null;
  }) => void;
  onDeleteClient: (handle: number) => void;
  onResolveDns: (handle: number) => void;
  onAddClient: (params: {
    hostname?: string;
    ip?: string;
    port?: number;
    pos?: EdgePosition;
  }) => void;
  onPairPeer: (peer: DiscoveredPeer, pos: EdgePosition) => void;
  onTrustPeer: (peer: DiscoveredPeer) => void;
  onEnableCapture: () => void;
  onEnableEmulation: () => void;
  onRelaunchAsAdmin: () => void;
}

const EDGES: Array<{ id: EdgePosition; label: string; icon: React.ReactNode }> = [
  { id: "top", label: "Top Edge", icon: <ArrowUp size={12} /> },
  { id: "left", label: "Left Edge", icon: <ArrowLeft size={12} /> },
  { id: "right", label: "Right Edge", icon: <ArrowRight size={12} /> },
  { id: "bottom", label: "Bottom Edge", icon: <ArrowDown size={12} /> },
];

export function TopologyMap({
  snapshot,
  peers,
  onMoveClient,
  onToggleClient,
  onUpdateClient,
  onDeleteClient,
  onResolveDns,
  onAddClient,
  onPairPeer,
  onTrustPeer,
  onEnableCapture,
  onEnableEmulation,
  onRelaunchAsAdmin,
}: TopologyMapProps) {
  const [selectedHandle, setSelectedHandle] = useState<number | null>(
    snapshot.clients[0]?.handle ?? null
  );
  const [dragOverEdge, setDragOverEdge] = useState<EdgePosition | null>(null);
  const [showAddForm, setShowAddForm] = useState(false);
  const [dismissAdminHint, setDismissAdminHint] = useState(false);

  // Add device form state
  const [newHost, setNewHost] = useState("");
  const [newIp, setNewIp] = useState("");
  const [newPort, setNewPort] = useState("4242");
  const [newEdge, setNewEdge] = useState<EdgePosition>("right");

  // Inspector form state
  const selectedClient =
    snapshot.clients.find((c) => c.handle === selectedHandle) ?? null;

  const [editHost, setEditHost] = useState("");
  const [editIps, setEditIps] = useState("");
  const [editPort, setEditPort] = useState("4242");
  const [editEdge, setEditEdge] = useState<EdgePosition>("right");
  const [editEnterHook, setEditEnterHook] = useState("");
  const [editLeaveHook, setEditLeaveHook] = useState("");

  useEffect(() => {
    if (!selectedClient && snapshot.clients.length > 0) {
      setSelectedHandle(snapshot.clients[0].handle);
    }
  }, [snapshot.clients, selectedClient]);

  useEffect(() => {
    if (selectedClient) {
      setEditHost(selectedClient.hostname ?? "");
      setEditIps(selectedClient.fix_ips.join(", "));
      setEditPort(String(selectedClient.port));
      setEditEdge(selectedClient.pos);
      setEditEnterHook(selectedClient.enter_hook ?? "");
      setEditLeaveHook(selectedClient.leave_hook ?? "");
    }
  }, [
    selectedClient?.handle,
    selectedClient?.hostname,
    selectedClient?.port,
    selectedClient?.pos,
    selectedClient?.fix_ips.join(","),
    selectedClient?.enter_hook,
    selectedClient?.leave_hook,
  ]);

  const findLatencyForClient = (client: ClientView): number | null => {
    const match = peers.find(
      (p) =>
        client.fix_ips.includes(p.ip) ||
        client.ips.includes(p.ip) ||
        (client.hostname &&
          p.hostname.toLowerCase() === client.hostname.toLowerCase())
    );
    return match?.latency_ms ?? null;
  };

  const unpairedPeers = peers.filter(
    (peer) =>
      !snapshot.clients.some(
        (c) =>
          c.fix_ips.includes(peer.ip) ||
          c.ips.includes(peer.ip) ||
          (c.hostname &&
            c.hostname.toLowerCase() === peer.hostname.toLowerCase())
      )
  );

  const handleDropOnEdge = (edge: EdgePosition, e: React.DragEvent) => {
    e.preventDefault();
    setDragOverEdge(null);
    const rawClient = e.dataTransfer.getData("application/x-bc-client");
    if (rawClient) {
      const handle = Number(rawClient);
      if (!Number.isNaN(handle)) {
        onMoveClient(handle, edge);
      }
      return;
    }
    const rawPeer = e.dataTransfer.getData("application/x-bc-peer");
    if (rawPeer) {
      try {
        const peer = JSON.parse(rawPeer) as DiscoveredPeer;
        onPairPeer(peer, edge);
      } catch {
        // ignore invalid drag payload
      }
    }
  };

  const handleSaveInspector = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedClient) return;
    const fix_ips = editIps
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    onUpdateClient({
      handle: selectedClient.handle,
      hostname: editHost.trim() || null,
      fix_ips,
      port: Number(editPort) || 4242,
      pos: editEdge,
      enter_hook: editEnterHook.trim() || null,
      leave_hook: editLeaveHook.trim() || null,
    });
  };

  const handleCreateClient = (e: React.FormEvent) => {
    e.preventDefault();
    onAddClient({
      hostname: newHost.trim() || undefined,
      ip: newIp.trim() || undefined,
      port: Number(newPort) || 4242,
      pos: newEdge,
    });
    setNewHost("");
    setNewIp("");
    setNewPort("4242");
    setShowAddForm(false);
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      {(snapshot.capture_status !== "enabled" ||
        snapshot.emulation_status !== "enabled") && (
        <div className="alert-banner">
          <span>
            {snapshot.capture_status !== "enabled" &&
            snapshot.emulation_status !== "enabled"
              ? "Input capture and emulation are currently disabled. Grant OS permissions or re-enable to cross screen borders."
              : snapshot.capture_status !== "enabled"
                ? "Input capture is paused — outgoing screen-edge crossing is inactive."
                : "Input emulation is paused — incoming remote control is inactive."}
          </span>
          <div style={{ display: "flex", gap: 8 }}>
            {snapshot.capture_status !== "enabled" && (
              <button
                type="button"
                className="btn btn-sm"
                onClick={onEnableCapture}
              >
                Enable Capture
              </button>
            )}
            {snapshot.emulation_status !== "enabled" && (
              <button
                type="button"
                className="btn btn-sm"
                onClick={onEnableEmulation}
              >
                Enable Emulation
              </button>
            )}
          </div>
        </div>
      )}

      {snapshot.os_name === "Windows" &&
        !snapshot.is_elevated &&
        !dismissAdminHint && (
          <div className="alert-banner">
            <span>
              <strong>Windows Tip:</strong> Running as Standard User. To click
              inside elevated / Administrator windows on this PC when controlled
              remotely, relaunch as Administrator.
            </span>
            <div style={{ display: "flex", gap: 6, flexShrink: 0 }}>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={onRelaunchAsAdmin}
              >
                <Shield size={12} />
                Relaunch as Admin
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setDismissAdminHint(true)}
              >
                Dismiss
              </button>
            </div>
          </div>
        )}

      <div className="topology-layout">
        {/* Interactive Spatial Screen Map */}
        <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <div className="topology-stage" aria-label="Screen Edge Topology Map">
            {EDGES.map((edge) => {
              const edgeClients = snapshot.clients.filter(
                (c) => c.pos === edge.id
              );
              const isDragOver = dragOverEdge === edge.id;
              return (
                <div
                  key={edge.id}
                  id={`edge-zone-${edge.id}`}
                  className={`edge-slot ${edge.id} ${isDragOver ? "drag-over" : ""}`}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragOverEdge(edge.id);
                  }}
                  onDragLeave={() =>
                    setDragOverEdge((prev) => (prev === edge.id ? null : prev))
                  }
                  onDrop={(e) => handleDropOnEdge(edge.id, e)}
                >
                  <div className="edge-slot-header">
                    <span
                      style={{ display: "inline-flex", alignItems: "center", gap: 5 }}
                    >
                      {edge.icon}
                      {edge.label}
                    </span>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      style={{ padding: "2px 5px" }}
                      title={`Add device to ${edge.label}`}
                      onClick={() => {
                        setNewEdge(edge.id);
                        setShowAddForm(true);
                      }}
                    >
                      <Plus size={13} />
                    </button>
                  </div>

                  {edgeClients.length === 0 ? (
                    <div className="edge-empty-hint">
                      Drop device here to bind {edge.id} border
                    </div>
                  ) : (
                    edgeClients.map((client) => {
                      const rtt = findLatencyForClient(client);
                      const isCursorHere =
                        snapshot.active_client === client.handle;
                      const dnsUnresolved =
                        Boolean(client.hostname) &&
                        !client.resolving &&
                        !client.alive &&
                        client.fix_ips.length === 0 &&
                        client.dns_ips.length === 0;
                      const label =
                        client.hostname ||
                        client.fix_ips[0] ||
                        client.ips[0] ||
                        `Device #${client.handle}`;

                      return (
                        <div
                          key={client.handle}
                          draggable
                          onDragStart={(e) => {
                            e.dataTransfer.setData(
                              "application/x-bc-client",
                              String(client.handle)
                            );
                          }}
                          onClick={() => setSelectedHandle(client.handle)}
                          className={`screen-node ${
                            selectedHandle === client.handle ? "selected" : ""
                          } ${isCursorHere ? "cursor-here" : ""}`}
                        >
                          <div className="screen-node-top">
                            <span
                              style={{
                                display: "inline-flex",
                                alignItems: "center",
                                gap: 6,
                                minWidth: 0,
                                flex: 1,
                              }}
                              title={label}
                            >
                              <GripVertical
                                size={12}
                                style={{
                                  color: "var(--text-muted)",
                                  flexShrink: 0,
                                }}
                              />
                              <span
                                className={`status-dot ${
                                  isCursorHere
                                    ? "cyan"
                                    : client.active
                                      ? client.alive
                                        ? "online"
                                        : "locked"
                                      : "offline"
                                }`}
                              />
                              <span className="screen-node-name">{label}</span>
                            </span>
                          </div>

                          <div className="screen-node-meta">
                            <span
                              style={{
                                overflow: "hidden",
                                textOverflow: "ellipsis",
                                whiteSpace: "nowrap",
                                color: dnsUnresolved
                                  ? "var(--accent-amber)"
                                  : undefined,
                              }}
                              title={
                                dnsUnresolved
                                  ? "Hostname could not be resolved via DNS — set a Fixed IP in the Device Inspector or pair via KVM Radar"
                                  : undefined
                              }
                            >
                              {dnsUnresolved
                                ? "DNS unresolved"
                                : `${
                                    client.fix_ips[0] ||
                                    client.ips[0] ||
                                    "DNS pending"
                                  }:${client.port}`}
                            </span>
                            <div
                              style={{
                                display: "inline-flex",
                                alignItems: "center",
                                gap: 7,
                                flexShrink: 0,
                              }}
                            >
                              {rtt !== null ? (
                                <span
                                  style={{
                                    color: "var(--accent-emerald)",
                                    whiteSpace: "nowrap",
                                  }}
                                >
                                  {rtt.toFixed(1)} ms
                                </span>
                              ) : isCursorHere ? (
                                <span
                                  style={{
                                    color: "var(--accent-cyan)",
                                    whiteSpace: "nowrap",
                                  }}
                                >
                                  ACTIVE
                                </span>
                              ) : null}
                              <button
                                type="button"
                                className={`switch ${client.active ? "on" : ""}`}
                                aria-label={`Toggle ${label}`}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onToggleClient(client.handle, !client.active);
                                }}
                              />
                            </div>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              );
            })}

            {/* Center Host Machine */}
            <div
              className={`edge-slot center-host ${
                snapshot.capture_locked ? "locked" : ""
              }`}
            >
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 6,
                  flexWrap: "wrap",
                }}
              >
                <span className="pill cyan">
                  <Monitor size={11} />
                  THIS PC
                </span>
                <span
                  className={`pill ${
                    snapshot.capture_locked
                      ? "amber"
                      : snapshot.active_client === null
                        ? "green"
                        : "cyan"
                  }`}
                >
                  {snapshot.capture_locked
                    ? "LOCKED"
                    : snapshot.active_client === null
                      ? "LOCAL"
                      : "REMOTE"}
                </span>
              </div>

              <div>
                <div
                  style={{
                    fontFamily: "var(--font-display)",
                    fontSize: 16,
                    fontWeight: 700,
                    letterSpacing: "-0.02em",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                  }}
                  title={snapshot.local_hostname}
                >
                  {snapshot.local_hostname}
                </div>
                <div
                  style={{
                    fontFamily: "var(--font-mono)",
                    fontSize: 11.5,
                    color: "var(--text-secondary)",
                    marginTop: 3,
                    whiteSpace: "nowrap",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                  }}
                >
                  {snapshot.os_name} · {snapshot.local_ips[0] || "127.0.0.1"}:
                  {snapshot.listen_port}
                </div>
              </div>

              <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                <span
                  className={`pill ${
                    snapshot.capture_status === "enabled" ? "green" : "amber"
                  }`}
                  title={`Capture backend: ${snapshot.capture_backend ?? "none"}`}
                >
                  Capture: {snapshot.capture_backend ?? snapshot.capture_status}
                </span>
                <span
                  className={`pill ${
                    snapshot.emulation_status === "enabled" &&
                    snapshot.emulation_backend !== "dummy"
                      ? "green"
                      : "amber"
                  }`}
                  title={`Emulation backend: ${snapshot.emulation_backend ?? "none"}`}
                >
                  Emulation:{" "}
                  {snapshot.emulation_backend ?? snapshot.emulation_status}
                </span>
              </div>
            </div>
          </div>

          {/* Drag-to-Pair or 1-Click Trust Only Discovered LAN Peers Tray */}
          {unpairedPeers.length > 0 && (
            <div className="panel" style={{ padding: "14px 16px" }}>
              <div className="panel-header" style={{ marginBottom: 10 }}>
                <div>
                  <h3 className="panel-title" style={{ fontSize: 13.5 }}>
                    <Wifi size={15} color="var(--accent-cyan)" />
                    Nearby Devices — Drag to an edge (Host) or Trust Only (Receive-Only Client)
                  </h3>
                </div>
              </div>
              <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                {unpairedPeers.map((peer) => {
                  const isTrusted = Boolean(
                    snapshot.authorized_keys[peer.fingerprint.toLowerCase()]
                  );
                  const versionMismatch =
                    Boolean(peer.version) && peer.version !== snapshot.version;
                  return (
                    <div
                      key={peer.fingerprint}
                      draggable
                      onDragStart={(e) => {
                        e.dataTransfer.setData(
                          "application/x-bc-peer",
                          JSON.stringify(peer)
                        );
                      }}
                      className="screen-node"
                      style={{ minWidth: 235, flex: "0 1 auto", gap: 7 }}
                    >
                      <div className="screen-node-top">
                        <span
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: 6,
                            minWidth: 0,
                          }}
                        >
                          <Laptop size={14} color="var(--accent-cyan)" style={{ flexShrink: 0 }} />
                          <span className="screen-node-name">
                            {peer.hostname}
                          </span>
                        </span>
                        <span className="pill">{peer.os}</span>
                      </div>
                      <div className="screen-node-meta">
                        <span>{peer.ip}</span>
                        <span style={{ display: "inline-flex", gap: 6, alignItems: "center" }}>
                          {versionMismatch && (
                            <span
                              className="pill amber"
                              style={{ padding: "1px 5px", fontSize: 10 }}
                              title={`Running v${peer.version}; this PC is v${snapshot.version}`}
                            >
                              <AlertTriangle size={9} />
                              v{peer.version}
                            </span>
                          )}
                          {peer.latency_ms !== null && (
                            <span style={{ color: "var(--accent-emerald)" }}>
                              {peer.latency_ms.toFixed(1)} ms
                            </span>
                          )}
                        </span>
                      </div>
                      <button
                        type="button"
                        className={`btn btn-sm ${isTrusted ? "" : "btn-primary"}`}
                        disabled={isTrusted}
                        style={{ width: "100%", justifyContent: "center", padding: "4px 8px" }}
                        onClick={(e) => {
                          e.stopPropagation();
                          onTrustPeer(peer);
                        }}
                      >
                        <ShieldCheck size={12} />
                        {isTrusted ? "Trusted (Receive Ready) ✓" : "Trust Only (Receive)"}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Right Column: Device Inspector or Add Form */}
        <div className="panel">
          {showAddForm ? (
            <form
              onSubmit={handleCreateClient}
              style={{ display: "flex", flexDirection: "column", gap: 13 }}
            >
              <div className="panel-header" style={{ marginBottom: 2 }}>
                <h2 className="panel-title">Add Remote Machine</h2>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => setShowAddForm(false)}
                >
                  Cancel
                </button>
              </div>
              <div className="field-group">
                <label className="field-label" htmlFor="add-host">
                  Hostname
                </label>
                <input
                  id="add-host"
                  className="input"
                  placeholder="e.g. desktop-win11 or macbook.local"
                  value={newHost}
                  onChange={(e) => setNewHost(e.target.value)}
                />
              </div>
              <div className="field-group">
                <label className="field-label" htmlFor="add-ip">
                  Static IP Address (recommended)
                </label>
                <input
                  id="add-ip"
                  className="input mono"
                  placeholder="192.168.1.50"
                  value={newIp}
                  onChange={(e) => setNewIp(e.target.value)}
                />
              </div>
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "1fr 1fr",
                  gap: 10,
                }}
              >
                <div className="field-group">
                  <label className="field-label" htmlFor="add-edge">
                    Screen Edge
                  </label>
                  <select
                    id="add-edge"
                    className="select"
                    value={newEdge}
                    onChange={(e) => setNewEdge(e.target.value as EdgePosition)}
                  >
                    <option value="left">Left</option>
                    <option value="right">Right</option>
                    <option value="top">Top</option>
                    <option value="bottom">Bottom</option>
                  </select>
                </div>
                <div className="field-group">
                  <label className="field-label" htmlFor="add-port">
                    UDP Port
                  </label>
                  <input
                    id="add-port"
                    className="input mono"
                    type="number"
                    min={1}
                    max={65535}
                    value={newPort}
                    onChange={(e) => setNewPort(e.target.value)}
                  />
                </div>
              </div>
              <button type="submit" className="btn btn-primary">
                <Plus size={14} />
                Create Screen Link
              </button>
            </form>
          ) : selectedClient ? (
            <form
              onSubmit={handleSaveInspector}
              style={{ display: "flex", flexDirection: "column", gap: 13 }}
            >
              <div className="panel-header" style={{ marginBottom: 2 }}>
                <div>
                  <h2 className="panel-title">Device Inspector</h2>
                  <p className="panel-subtitle">
                    Handle #{selectedClient.handle} ·{" "}
                    {selectedClient.alive ? "Reachable" : "Idle / Standby"}
                  </p>
                </div>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => setShowAddForm(true)}
                >
                  <Plus size={13} />
                  Add
                </button>
              </div>

              <div
                className="data-row"
                style={{ padding: "9px 12px", marginBottom: 2 }}
              >
                <span style={{ fontSize: 12.5, fontWeight: 500 }}>
                  Border Crossing Active
                </span>
                <button
                  type="button"
                  className={`switch ${selectedClient.active ? "on" : ""}`}
                  onClick={() =>
                    onToggleClient(
                      selectedClient.handle,
                      !selectedClient.active
                    )
                  }
                />
              </div>

              <div className="field-group">
                <label className="field-label" htmlFor="insp-host">
                  Hostname (optional if Fixed IP is set)
                </label>
                <div style={{ display: "flex", gap: 6 }}>
                  <input
                    id="insp-host"
                    className="input"
                    value={editHost}
                    onChange={(e) => setEditHost(e.target.value)}
                    placeholder="hostname.local"
                  />
                  <button
                    type="button"
                    className="btn btn-sm"
                    title="Resolve DNS now"
                    onClick={() => onResolveDns(selectedClient.handle)}
                  >
                    <RefreshCw size={13} />
                  </button>
                </div>
                {editHost.trim() && editIps.trim() && (
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    style={{
                      alignSelf: "flex-start",
                      padding: "2px 6px",
                      fontSize: 11,
                      marginTop: 2,
                      maxWidth: "100%",
                      whiteSpace: "normal",
                      textAlign: "left",
                    }}
                    title="Clears the hostname so BorderControl connects directly by Fixed IP without DNS lookup warnings"
                    onClick={() => {
                      setEditHost("");
                      const fix_ips = editIps
                        .split(",")
                        .map((s) => s.trim())
                        .filter(Boolean);
                      onUpdateClient({
                        handle: selectedClient.handle,
                        hostname: null,
                        fix_ips,
                        port: Number(editPort) || 4242,
                        pos: editEdge,
                        enter_hook: editEnterHook.trim() || null,
                        leave_hook: editLeaveHook.trim() || null,
                      });
                    }}
                  >
                    Use IP only (clear hostname)
                  </button>
                )}
              </div>

              <div className="field-group">
                <label className="field-label" htmlFor="insp-ips">
                  Fixed IP Addresses (comma-separated)
                </label>
                <input
                  id="insp-ips"
                  className="input mono"
                  value={editIps}
                  onChange={(e) => setEditIps(e.target.value)}
                  placeholder="192.168.1.58"
                />
              </div>

              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "1fr 1fr",
                  gap: 10,
                }}
              >
                <div className="field-group">
                  <label className="field-label" htmlFor="insp-edge">
                    Border Edge
                  </label>
                  <select
                    id="insp-edge"
                    className="select"
                    value={editEdge}
                    onChange={(e) => setEditEdge(e.target.value as EdgePosition)}
                  >
                    <option value="left">Left</option>
                    <option value="right">Right</option>
                    <option value="top">Top</option>
                    <option value="bottom">Bottom</option>
                  </select>
                </div>
                <div className="field-group">
                  <label className="field-label" htmlFor="insp-port">
                    UDP Port
                  </label>
                  <input
                    id="insp-port"
                    className="input mono"
                    type="number"
                    min={1}
                    max={65535}
                    value={editPort}
                    onChange={(e) => setEditPort(e.target.value)}
                  />
                </div>
              </div>

              <div className="field-group">
                <label className="field-label" htmlFor="insp-enter">
                  Enter Shell Hook (optional)
                </label>
                <input
                  id="insp-enter"
                  className="input mono"
                  value={editEnterHook}
                  onChange={(e) => setEditEnterHook(e.target.value)}
                  placeholder="e.g. ddcutil setvcp 60 0x11"
                />
              </div>

              <div className="field-group">
                <label className="field-label" htmlFor="insp-leave">
                  Leave Shell Hook (optional)
                </label>
                <input
                  id="insp-leave"
                  className="input mono"
                  value={editLeaveHook}
                  onChange={(e) => setEditLeaveHook(e.target.value)}
                  placeholder="Command on cursor leave"
                />
              </div>

              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  gap: 8,
                  paddingTop: 6,
                }}
              >
                <button
                  type="button"
                  className="btn btn-danger btn-sm"
                  onClick={() => {
                    onDeleteClient(selectedClient.handle);
                    setSelectedHandle(null);
                  }}
                >
                  <Trash2 size={13} />
                  Remove
                </button>
                <button type="submit" className="btn btn-primary btn-sm">
                  <Save size={13} />
                  Save Changes
                </button>
              </div>
            </form>
          ) : (
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                textAlign: "center",
                gap: 12,
                padding: "28px 10px",
              }}
            >
              <Power size={28} color="var(--text-muted)" />
              <div style={{ fontWeight: 600 }}>No Machine Selected</div>
              <p className="panel-subtitle" style={{ margin: 0 }}>
                Select a screen on the topology map, drag a discovered LAN
                device onto an edge, or add a remote machine manually.
              </p>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => setShowAddForm(true)}
              >
                <Plus size={14} />
                Add Remote Machine
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
