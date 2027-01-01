import { useState } from "react";
import {
  AlertTriangle,
  Check,
  Laptop,
  Radar,
  RefreshCw,
  Search,
  Shield,
  ShieldAlert,
  ShieldCheck,
  X,
} from "lucide-react";
import type {
  AppSnapshot,
  DiscoveredPeer,
  EdgePosition,
} from "../types/bordercontrol";

interface DiscoveryPanelProps {
  snapshot: AppSnapshot;
  peers: DiscoveredPeer[];
  onScan: () => void;
  onProbeIp: (ip: string) => void;
  onConfigureFirewall: () => void;
  onPairPeer: (peer: DiscoveredPeer, pos: EdgePosition) => void;
  onTrustPeer: (peer: DiscoveredPeer) => void;
  onApproveAttempt: (fingerprint: string) => void;
  onDismissAttempt: (fingerprint: string) => void;
}

const EDGE_CHOICES: EdgePosition[] = ["left", "right", "top", "bottom"];

export function DiscoveryPanel({
  snapshot,
  peers,
  onScan,
  onProbeIp,
  onConfigureFirewall,
  onPairPeer,
  onTrustPeer,
  onApproveAttempt,
  onDismissAttempt,
}: DiscoveryPanelProps) {
  const [probeIp, setProbeIp] = useState("");
  const isAuthorized = (fp: string) =>
    Boolean(snapshot.authorized_keys[fp.toLowerCase()]);

  const handleProbeSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!probeIp.trim()) return;
    onProbeIp(probeIp.trim());
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      {/* Incoming Unauthorized Connection Attempts */}
      {snapshot.pending_attempts.length > 0 && (
        <div className="panel" style={{ borderColor: "rgba(245, 158, 11, 0.4)" }}>
          <div className="panel-header">
            <div>
              <h2 className="panel-title">
                <ShieldAlert size={16} color="var(--accent-amber)" />
                Incoming Connection Requests ({snapshot.pending_attempts.length})
              </h2>
              <p className="panel-subtitle">
                A LanMouse or BorderControl host attempted to control this
                machine. Verify its SHA-256 fingerprint before approving.
              </p>
            </div>
          </div>

          <div className="data-list">
            {snapshot.pending_attempts.map((fp) => (
              <div key={fp} className="data-row">
                <code className="fp-code" style={{ fontSize: 11.5 }}>
                  {fp}
                </code>
                <div style={{ display: "flex", gap: 6, flexShrink: 0 }}>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => onApproveAttempt(fp)}
                  >
                    <Check size={13} />
                    Authorize
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => onDismissAttempt(fp)}
                  >
                    <X size={13} />
                    Dismiss
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Active LAN Discovery Grid */}
      <div className="panel">
        <div className="panel-header" style={{ flexWrap: "wrap" }}>
          <div>
            <h2 className="panel-title">
              <Radar size={16} color="var(--accent-cyan)" />
              LAN Auto-Discovery Radar
            </h2>
            <p className="panel-subtitle">
              <strong>Host PC:</strong> pick an edge below to send mouse &amp; keyboard ·{" "}
              <strong>Receive-Only Client (e.g. secondary Mac/PC):</strong> click{" "}
              <strong>Trust Only (Receive)</strong> — no edge binding or manual fingerprint copy needed.
            </p>
          </div>
          <div style={{ display: "flex", gap: 8 }}>
            {snapshot.os_name === "Windows" && (
              <button
                type="button"
                className="btn btn-sm"
                onClick={onConfigureFirewall}
              >
                <Shield size={13} />
                Allow Firewall Ports
              </button>
            )}
            <button
              id="btn-rescan-lan"
              type="button"
              className="btn btn-sm"
              onClick={onScan}
            >
              <RefreshCw size={13} />
              Broadcast Scan
            </button>
          </div>
        </div>

        {/* Direct Unicast Probe Fallback */}
        <form
          onSubmit={handleProbeSubmit}
          style={{
            display: "flex",
            gap: 8,
            alignItems: "center",
            marginBottom: 16,
          }}
        >
          <input
            className="input mono"
            style={{ maxWidth: 260 }}
            placeholder="Direct probe IP (e.g. 192.168.1.58)"
            value={probeIp}
            onChange={(e) => setProbeIp(e.target.value)}
          />
          <button type="submit" className="btn btn-primary btn-sm">
            <Search size={13} />
            Probe Peer IP
          </button>
          <span style={{ fontSize: 12, color: "var(--text-muted)" }}>
            Use if your router or VPN blocks LAN broadcast discovery
          </span>
        </form>

        {peers.length === 0 ? (
          <div
            style={{
              padding: "36px 16px",
              textAlign: "center",
              color: "var(--text-secondary)",
            }}
          >
            <div style={{ fontWeight: 600, color: "var(--text-primary)" }}>
              Listening for BorderControl peers on your LAN...
            </div>
            <p style={{ margin: "6px auto 0", maxWidth: 460, fontSize: 12.5 }}>
              Launch BorderControl on another Windows, macOS, or Linux machine
              on the same network. Stock upstream LanMouse hosts can be paired
              manually in Layout Map + Security &amp; Keys.
            </p>
          </div>
        ) : (
          <div className="peer-grid">
            {peers.map((peer) => {
              const trusted = isAuthorized(peer.fingerprint);
              const versionMismatch =
                Boolean(peer.version) && peer.version !== snapshot.version;
              const existingClient = snapshot.clients.find(
                (c) =>
                  c.fix_ips.includes(peer.ip) ||
                  c.ips.includes(peer.ip) ||
                  c.hostname?.toLowerCase() === peer.hostname.toLowerCase()
              );

              return (
                <div key={peer.fingerprint} className="peer-card">
                  <div className="peer-card-head" style={{ flexDirection: "column", gap: 6 }}>
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        width: "100%",
                        gap: 8,
                      }}
                    >
                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: 7,
                          fontWeight: 600,
                          fontSize: 14,
                          minWidth: 0,
                        }}
                      >
                        <Laptop size={15} color="var(--accent-cyan)" style={{ flexShrink: 0 }} />
                        <span
                          style={{
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                            whiteSpace: "nowrap",
                          }}
                          title={peer.hostname}
                        >
                          {peer.hostname}
                        </span>
                      </div>
                      <span className="pill" style={{ flexShrink: 0 }}>{peer.os}</span>
                    </div>

                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        width: "100%",
                        gap: 8,
                        flexWrap: "wrap",
                      }}
                    >
                      <span
                        style={{
                          fontFamily: "var(--font-mono)",
                          fontSize: 11.5,
                          color: "var(--text-secondary)",
                          whiteSpace: "nowrap",
                        }}
                      >
                        {peer.ip}:{peer.kvm_port} · v{peer.version}
                      </span>
                      <div style={{ display: "inline-flex", gap: 6, alignItems: "center" }}>
                        {versionMismatch && (
                          <span
                            className="pill amber"
                            style={{ flexShrink: 0 }}
                            title={`This machine is on v${snapshot.version}, while ${peer.hostname} is running v${peer.version}. Update both to the same version for reliable handshakes.`}
                          >
                            <AlertTriangle size={10} />
                            Update v{peer.version}
                          </span>
                        )}
                        {peer.latency_ms !== null && (
                          <span className="pill green" style={{ flexShrink: 0 }}>
                            {peer.latency_ms.toFixed(1)} ms
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      fontSize: 11.5,
                    }}
                  >
                    <span
                      style={{
                        fontFamily: "var(--font-mono)",
                        color: "var(--text-muted)",
                      }}
                    >
                      DTLS {peer.fingerprint.slice(0, 17)}…
                    </span>
                    <span className={`pill ${trusted ? "green" : "amber"}`}>
                      {trusted
                        ? existingClient
                          ? `Linked (${existingClient.pos})`
                          : "Trusted (Receive)"
                        : "Unpaired"}
                    </span>
                  </div>

                  <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                    <button
                      type="button"
                      className={`btn btn-sm ${trusted ? "" : "btn-primary"}`}
                      disabled={trusted}
                      style={{ width: "100%", justifyContent: "center" }}
                      title="Trust this peer's DTLS key so it can control THIS machine without binding an outgoing edge"
                      onClick={() => onTrustPeer(peer)}
                    >
                      <ShieldCheck size={13} />
                      {trusted
                        ? "Trusted for Incoming Control ✓"
                        : "Trust Only (Receive Input)"}
                    </button>

                    <div>
                      <div
                        className="field-label"
                        style={{ marginBottom: 5, fontSize: 10.5 }}
                      >
                        Or Control From This PC (Bind Outgoing Edge)
                      </div>
                      <div className="edge-quick-row">
                        {EDGE_CHOICES.map((edge) => {
                          const isCurrent = existingClient?.pos === edge;
                          return (
                            <button
                              key={edge}
                              type="button"
                              className={`btn btn-sm ${
                                isCurrent ? "btn-primary" : ""
                              }`}
                              style={{ textTransform: "capitalize" }}
                              onClick={() => onPairPeer(peer, edge)}
                            >
                              {edge}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Currently Connected Incoming Controllers */}
      <div className="panel">
        <div className="panel-header">
          <div>
            <h2 className="panel-title">Active Incoming Controllers</h2>
            <p className="panel-subtitle">
              Remote machines currently connected via DTLS to send mouse and
              keyboard events to this computer.
            </p>
          </div>
        </div>
        {snapshot.incoming_devices.length === 0 ? (
          <div style={{ fontSize: 12.5, color: "var(--text-muted)" }}>
            No incoming controllers connected right now.
          </div>
        ) : (
          <div className="data-list">
            {snapshot.incoming_devices.map((dev) => (
              <div key={dev.addr} className="data-row">
                <div>
                  <div style={{ fontWeight: 600, fontFamily: "var(--font-mono)" }}>
                    {dev.addr}
                  </div>
                  <div
                    style={{
                      fontFamily: "var(--font-mono)",
                      fontSize: 11,
                      color: "var(--text-muted)",
                    }}
                  >
                    {dev.fingerprint}
                  </div>
                </div>
                <span className={`pill ${dev.entered ? "cyan" : "green"}`}>
                  {dev.entered
                    ? `Controlling (${dev.pos ?? "edge"})`
                    : "Connected"}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
