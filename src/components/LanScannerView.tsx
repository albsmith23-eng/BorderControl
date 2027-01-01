import { useMemo, useState } from "react";
import {
  BookmarkPlus,
  ExternalLink,
  FolderOpen,
  Globe,
  Monitor,
  Plus,
  Radar,
  RefreshCw,
  Search,
  Square,
  Terminal,
  Trash2,
  X,
} from "lucide-react";
import type {
  AppSettings,
  DeviceCategory,
  NetworkDevice,
  NetworkTopologyState,
  SaveNetworkDevicePayload,
} from "../types/bordercontrol";
import {
  CATEGORY_LABELS,
  CATEGORY_OPTIONS,
  getDeviceActions,
  type DeviceActionSpec,
} from "../lib/deviceActions";
import { CategoryIcon } from "./NetworkTopologyView";

interface LanScannerViewProps {
  topology: NetworkTopologyState;
  settings: AppSettings;
  defaultCidr: string;
  onStartScan: (cidr: string) => void;
  onCancelScan: () => void;
  onRescanDevice: (id: string) => Promise<void>;
  onSaveDevice: (payload: SaveNetworkDevicePayload) => Promise<void>;
  onDeleteDevice: (id: string) => void;
  onClearScanned: () => void;
  onUpdateSettings: (next: AppSettings) => void;
  onLaunchAction: (params: {
    action: DeviceActionSpec["action"];
    ip: string;
    port?: number;
    username?: string;
  }) => void;
}

type FilterGroup =
  | "all"
  | "infra"
  | "vms"
  | "pcs"
  | "printers"
  | "wan"
  | "other";

export function LanScannerView({
  topology,
  settings,
  defaultCidr,
  onStartScan,
  onCancelScan,
  onRescanDevice,
  onSaveDevice,
  onDeleteDevice,
  onClearScanned,
  onUpdateSettings,
  onLaunchAction,
}: LanScannerViewProps) {
  const [cidr, setCidr] = useState(topology.scan.cidr || defaultCidr);
  const [filter, setFilter] = useState<FilterGroup>("all");
  const [query, setQuery] = useState("");
  const [showAdd, setShowAdd] = useState(false);
  const [rescanningId, setRescanningId] = useState<string | null>(null);

  // Add/Edit device form
  const [formIp, setFormIp] = useState("");
  const [formHost, setFormHost] = useState("");
  const [formMac, setFormMac] = useState("");
  const [formVendor, setFormVendor] = useState("");
  const [formCategory, setFormCategory] = useState<DeviceCategory>("pc");
  const [formParent, setFormParent] = useState("");
  const [formModel, setFormModel] = useState("");
  const [formScanPorts, setFormScanPorts] = useState(true);

  const filteredDevices = useMemo(() => {
    const q = query.trim().toLowerCase();
    return topology.devices.filter((d) => {
      if (filter === "infra" && !["router", "switch", "access_point"].includes(d.category)) {
        return false;
      }
      if (filter === "vms" && !["vm_host", "vm"].includes(d.category)) {
        return false;
      }
      if (filter === "pcs" && !["pc", "server"].includes(d.category)) {
        return false;
      }
      if (filter === "printers" && !["printer", "projector"].includes(d.category)) {
        return false;
      }
      if (
        filter === "wan" &&
        !d.is_wan &&
        !(d.subnet && !topology.local_subnets.includes(d.subnet))
      ) {
        return false;
      }
      if (filter === "other" && !["nas", "peripheral", "unknown"].includes(d.category)) {
        return false;
      }
      if (!q) return true;
      const portMatch = d.open_ports.some(
        (p) => String(p.port).includes(q) || p.service.toLowerCase().includes(q)
      );
      return (
        d.ip.toLowerCase().includes(q) ||
        d.hostname.toLowerCase().includes(q) ||
        (d.mac?.toLowerCase().includes(q) ?? false) ||
        (d.vendor?.toLowerCase().includes(q) ?? false) ||
        (d.subnet?.toLowerCase().includes(q) ?? false) ||
        CATEGORY_LABELS[d.category].toLowerCase().includes(q) ||
        portMatch
      );
    });
  }, [topology.devices, topology.local_subnets, filter, query]);

  const counts = useMemo(() => {
    const c = {
      all: topology.devices.length,
      infra: 0,
      vms: 0,
      pcs: 0,
      printers: 0,
      wan: 0,
      other: 0,
    };
    for (const d of topology.devices) {
      if (["router", "switch", "access_point"].includes(d.category)) c.infra++;
      else if (["vm_host", "vm"].includes(d.category)) c.vms++;
      else if (["pc", "server"].includes(d.category)) c.pcs++;
      else if (d.category === "printer" || d.category === "projector") c.printers++;
      else c.other++;
      if (d.is_wan || (d.subnet && !topology.local_subnets.includes(d.subnet))) {
        c.wan++;
      }
    }
    return c;
  }, [topology.devices, topology.local_subnets]);

  const handleAddDevice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formIp.trim()) return;
    await onSaveDevice({
      ip: formIp.trim(),
      hostname: formHost.trim() || formIp.trim(),
      mac: formMac.trim() || null,
      vendor: formVendor.trim() || null,
      category: formCategory,
      parent_id: formParent || null,
      model: formModel.trim() || null,
      scan_ports_now: formScanPorts,
    });
    setFormIp("");
    setFormHost("");
    setFormMac("");
    setFormVendor("");
    setFormModel("");
    setShowAdd(false);
  };

  const progressPct =
    topology.scan.total > 0
      ? Math.min(100, Math.round((topology.scan.scanned / topology.scan.total) * 100))
      : 0;

  const launchPort = (dev: NetworkDevice, port: number) => {
    const action: DeviceActionSpec["action"] =
      port === 3389
        ? settings.rdp_shadow_enabled
          ? "rdp_shadow"
          : "rdp_standard"
        : port === 22
          ? "ssh"
          : port === 23
            ? "telnet"
            : port === 5900
              ? "vnc"
              : port === 445
                ? "smb"
                : port === 80 || port === 8080 || port === 631
                  ? "http"
                  : "https";
    onLaunchAction({ action, ip: dev.ip, port });
  };

  const allLocalCombined = useMemo(() => {
    const subs = topology.local_subnets.length > 0 ? topology.local_subnets : [defaultCidr];
    return subs.join(", ");
  }, [topology.local_subnets, defaultCidr]);

  const allSavedAndLocalCombined = useMemo(() => {
    const set = new Set<string>([
      ...(topology.local_subnets.length > 0 ? topology.local_subnets : [defaultCidr]),
      ...(settings.scan_subnets ?? []),
    ]);
    return Array.from(set).filter(Boolean).join(", ");
  }, [topology.local_subnets, settings.scan_subnets, defaultCidr]);

  const saveCurrentTarget = () => {
    const trimmed = cidr.trim();
    if (!trimmed) return;
    const existing = settings.scan_subnets ?? [];
    if (existing.includes(trimmed)) return;
    onUpdateSettings({
      ...settings,
      scan_subnets: [...existing, trimmed],
    });
  };

  const removeSavedTarget = (target: string) => {
    onUpdateSettings({
      ...settings,
      scan_subnets: (settings.scan_subnets ?? []).filter((s) => s !== target),
    });
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      {/* Advanced IP Scanner Control Strip */}
      <div className="panel" style={{ padding: "14px 16px" }}>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 10,
            flexWrap: "wrap",
          }}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              onStartScan(cidr.trim());
            }}
            style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", flex: "1 1 360px" }}
          >
            <input
              id="scanner-cidr-input"
              className="input mono"
              style={{ width: 320, maxWidth: "100%" }}
              value={cidr}
              onChange={(e) => setCidr(e.target.value)}
              placeholder="192.168.1.0/24, 10.0.20.0/24, host.example.com"
              title="Enter one or more comma-separated LAN CIDRs, IP ranges, public WAN IPs, or DNS hostnames"
            />
            {topology.scan.running ? (
              <button
                type="button"
                className="btn btn-danger btn-sm"
                onClick={onCancelScan}
              >
                <Square size={12} />
                Stop Scan
              </button>
            ) : (
              <button
                id="btn-start-lan-scan"
                type="submit"
                className="btn btn-primary btn-sm"
              >
                <Radar size={13} />
                Scan Targets
              </button>
            )}
            <button
              type="button"
              className="btn btn-sm"
              title="Save this LAN/WAN target list as a quick-scan preset"
              onClick={saveCurrentTarget}
            >
              <BookmarkPlus size={13} />
              Save Subnet
            </button>
          </form>

          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <div style={{ position: "relative", width: 225 }}>
              <Search
                size={13}
                style={{
                  position: "absolute",
                  left: 9,
                  top: "50%",
                  transform: "translateY(-50%)",
                  color: "var(--text-muted)",
                }}
              />
              <input
                className="input"
                style={{ paddingLeft: 28, paddingTop: 6, paddingBottom: 6 }}
                placeholder="Filter IP, host, port…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>

            <button
              id="btn-add-network-device"
              type="button"
              className="btn btn-sm"
              onClick={() => setShowAdd((v) => !v)}
            >
              <Plus size={13} />
              Add Device
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={onClearScanned}
            >
              Clear Scanned
            </button>
          </div>
        </div>

        {/* Multi-Subnet LAN & WAN Preset Chips */}
        <div
          style={{
            marginTop: 10,
            display: "flex",
            alignItems: "center",
            gap: 6,
            flexWrap: "wrap",
          }}
        >
          <span style={{ fontSize: 11, color: "var(--text-muted)", marginRight: 2 }}>
            Subnets &amp; WAN:
          </span>
          {topology.local_subnets.length > 1 && (
            <button
              type="button"
              className="pill cyan"
              style={{ cursor: "pointer" }}
              disabled={topology.scan.running}
              onClick={() => {
                setCidr(allLocalCombined);
                onStartScan(allLocalCombined);
              }}
            >
              All Local ({topology.local_subnets.length})
            </button>
          )}
          {(settings.scan_subnets?.length ?? 0) > 0 && (
            <button
              type="button"
              className="pill green"
              style={{ cursor: "pointer" }}
              disabled={topology.scan.running}
              onClick={() => {
                setCidr(allSavedAndLocalCombined);
                onStartScan(allSavedAndLocalCombined);
              }}
            >
              <Globe size={10} />
              Scan All LAN + Saved
            </button>
          )}
          {topology.local_subnets.map((sub) => (
            <button
              key={`local-${sub}`}
              type="button"
              className="pill"
              style={{ cursor: "pointer", fontFamily: "var(--font-mono)" }}
              onClick={() => setCidr(sub)}
              title="Click to load this local adapter subnet"
            >
              {sub}
            </button>
          ))}
          {(settings.scan_subnets ?? []).map((sub) => (
            <span
              key={`saved-${sub}`}
              className="pill amber"
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 4,
                fontFamily: "var(--font-mono)",
              }}
            >
              <button
                type="button"
                style={{
                  background: "none",
                  border: "none",
                  color: "inherit",
                  font: "inherit",
                  padding: 0,
                  cursor: "pointer",
                }}
                onClick={() => setCidr(sub)}
                title="Load saved subnet / WAN target"
              >
                {sub}
              </button>
              <button
                type="button"
                style={{
                  background: "none",
                  border: "none",
                  color: "inherit",
                  padding: 0,
                  cursor: "pointer",
                  display: "inline-flex",
                }}
                title="Remove saved target"
                onClick={() => removeSavedTarget(sub)}
              >
                <X size={10} />
              </button>
            </span>
          ))}
        </div>

        {/* Live Scan Progress Bar */}
        {topology.scan.running && (
          <div style={{ marginTop: 12 }}>
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                fontSize: 11.5,
                fontFamily: "var(--font-mono)",
                color: "var(--text-secondary)",
                marginBottom: 5,
              }}
            >
              <span>
                Probing {topology.scan.cidr} ({topology.scan.scanned}/
                {topology.scan.total} hosts)
              </span>
              <span style={{ color: "var(--accent-cyan)" }}>
                {topology.scan.found} online · {progressPct}%
              </span>
            </div>
            <div className="progress-track">
              <div className="progress-fill" style={{ width: `${progressPct}%` }} />
            </div>
          </div>
        )}

        {/* Collapsible Add Device Drawer */}
        {showAdd && (
          <form
            onSubmit={handleAddDevice}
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
              <label className="field-label">IP Address *</label>
              <input
                className="input mono"
                required
                placeholder="192.168.1.25"
                value={formIp}
                onChange={(e) => setFormIp(e.target.value)}
              />
            </div>
            <div className="field-group">
              <label className="field-label">Hostname / Label</label>
              <input
                className="input"
                placeholder="e.g. Switch-Floor2, ESXi-01, HP-Laser"
                value={formHost}
                onChange={(e) => setFormHost(e.target.value)}
              />
            </div>
            <div className="field-group">
              <label className="field-label">Device Type</label>
              <select
                className="select"
                value={formCategory}
                onChange={(e) => setFormCategory(e.target.value as DeviceCategory)}
              >
                {CATEGORY_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="field-group">
              <label className="field-label">Parent Switch / Host</label>
              <select
                className="select"
                value={formParent}
                onChange={(e) => setFormParent(e.target.value)}
              >
                <option value="">Auto-link in Topology</option>
                {topology.devices.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.hostname} ({d.ip})
                  </option>
                ))}
              </select>
            </div>
            <div className="field-group">
              <label className="field-label">MAC Address (optional)</label>
              <input
                className="input mono"
                placeholder="74:ac:b9:..."
                value={formMac}
                onChange={(e) => setFormMac(e.target.value)}
              />
            </div>
            <div className="field-group">
              <label className="field-label">Model / Vendor</label>
              <input
                className="input"
                placeholder="e.g. Cisco SG350 / Proxmox"
                value={formModel}
                onChange={(e) => setFormModel(e.target.value)}
              />
            </div>
            <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
              <label
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 6,
                  fontSize: 12,
                  color: "var(--text-secondary)",
                  cursor: "pointer",
                }}
              >
                <input
                  type="checkbox"
                  checked={formScanPorts}
                  onChange={(e) => setFormScanPorts(e.target.checked)}
                />
                Check open ports
              </label>
              <button type="submit" className="btn btn-primary btn-sm">
                <Plus size={13} />
                Save
              </button>
            </div>
          </form>
        )}
      </div>

      {/* Category Filter Strip */}
      <div style={{ display: "flex", gap: 7, flexWrap: "wrap" }}>
        {(
          [
            ["all", `All Devices (${counts.all})`],
            ["infra", `Routers, Switches & APs (${counts.infra})`],
            ["vms", `VM Hosts & VMs (${counts.vms})`],
            ["pcs", `PCs & Servers (${counts.pcs})`],
            ["printers", `Printers & Projectors (${counts.printers})`],
            ["wan", `Remote / WAN (${counts.wan})`],
            ["other", `NAS & Peripherals (${counts.other})`],
          ] as Array<[FilterGroup, string]>
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            className={`btn btn-sm ${filter === id ? "btn-primary" : ""}`}
            onClick={() => setFilter(id)}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Actionable Inventory Table */}
      <div className="panel" style={{ padding: 0, overflow: "hidden" }}>
        <div className="scanner-table-wrap">
          <table className="scanner-table">
            <thead>
              <tr>
                <th>Device</th>
                <th>IP &amp; Latency</th>
                <th>MAC &amp; Vendor</th>
                <th>Open Ports</th>
                <th style={{ textAlign: "right" }}>Connect / Actions</th>
              </tr>
            </thead>
            <tbody>
              {filteredDevices.length === 0 ? (
                <tr>
                  <td
                    colSpan={5}
                    style={{
                      textAlign: "center",
                      padding: "32px 16px",
                      color: "var(--text-muted)",
                    }}
                  >
                    No devices match the current filter. Click{" "}
                    <strong>Scan Network</strong> or <strong>Add Device</strong>.
                  </td>
                </tr>
              ) : (
                filteredDevices.map((dev) => {
                  const actions = getDeviceActions(dev, {
                    rdpShadowEnabled: settings.rdp_shadow_enabled,
                  });
                  return (
                    <tr key={dev.id}>
                      <td>
                        <div style={{ display: "flex", alignItems: "center", gap: 9 }}>
                          <span className={`topo-node-icon cat-${dev.category}`}>
                            <CategoryIcon category={dev.category} size={14} />
                          </span>
                          <div style={{ minWidth: 0 }}>
                            <div
                              style={{
                                display: "flex",
                                alignItems: "center",
                                gap: 6,
                                fontWeight: 600,
                              }}
                            >
                              <span
                                className={`status-dot ${
                                  dev.status === "online" ? "online" : "offline"
                                }`}
                              />
                              <span>{dev.hostname}</span>
                              {dev.is_unifi_managed && (
                                <span className="pill cyan">UniFi</span>
                              )}
                              {dev.is_wan && (
                                <span className="pill amber">WAN</span>
                              )}
                            </div>
                            <div
                              style={{
                                fontSize: 11.5,
                                color: "var(--text-muted)",
                              }}
                            >
                              {CATEGORY_LABELS[dev.category]}
                              {dev.model ? ` · ${dev.model}` : ""}
                              {dev.uplink_port ? ` · ${dev.uplink_port}` : ""}
                            </div>
                          </div>
                        </div>
                      </td>

                      <td>
                        <div
                          className="selectable"
                          style={{ fontFamily: "var(--font-mono)", fontWeight: 500 }}
                        >
                          {dev.ip}
                        </div>
                        <div
                          style={{
                            fontFamily: "var(--font-mono)",
                            fontSize: 11,
                            color: "var(--accent-emerald)",
                          }}
                        >
                          {dev.latency_ms !== null
                            ? `${dev.latency_ms.toFixed(1)} ms`
                            : "—"}
                          {dev.subnet ? ` · ${dev.subnet}` : ""}
                        </div>
                      </td>

                      <td>
                        <div
                          className="selectable"
                          style={{
                            fontFamily: "var(--font-mono)",
                            fontSize: 11.5,
                            color: "var(--text-secondary)",
                          }}
                        >
                          {dev.mac || "—"}
                        </div>
                        <div style={{ fontSize: 11.5, color: "var(--text-muted)" }}>
                          {dev.vendor || "Unknown"}
                        </div>
                      </td>

                      <td>
                        <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
                          {dev.open_ports.length === 0 ? (
                            <span style={{ fontSize: 11.5, color: "var(--text-muted)" }}>
                              None probed
                            </span>
                          ) : (
                            dev.open_ports.map((op) => (
                              <button
                                key={op.port}
                                type="button"
                                className="pill"
                                style={{ cursor: "pointer" }}
                                title={`Open ${op.service} on ${dev.ip}:${op.port}`}
                                onClick={() => launchPort(dev, op.port)}
                              >
                                {op.port}/{op.service}
                              </button>
                            ))
                          )}
                        </div>
                      </td>

                      <td>
                        <div
                          style={{
                            display: "flex",
                            justifyContent: "flex-end",
                            gap: 5,
                            flexWrap: "wrap",
                          }}
                        >
                          {actions.slice(0, 3).map((act) => (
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
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            title="Rescan open ports"
                            disabled={rescanningId === dev.id}
                            onClick={async () => {
                              setRescanningId(dev.id);
                              try {
                                await onRescanDevice(dev.id);
                              } finally {
                                setRescanningId(null);
                              }
                            }}
                          >
                            <RefreshCw size={12} />
                          </button>
                          {!dev.is_local_host && (
                            <button
                              type="button"
                              className="btn btn-ghost btn-sm"
                              title="Remove device"
                              onClick={() => onDeleteDevice(dev.id)}
                            >
                              <Trash2 size={12} />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
