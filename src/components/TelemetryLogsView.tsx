import { useEffect, useMemo, useRef, useState } from "react";
import { Activity, Copy, Search, Trash2 } from "lucide-react";
import type {
  AppSnapshot,
  DiscoveredPeer,
  LogEntry,
} from "../types/bordercontrol";

interface TelemetryLogsViewProps {
  snapshot: AppSnapshot;
  peers: DiscoveredPeer[];
  logs: LogEntry[];
  onClearLogs: () => void;
}

function LatencySparkline({ samples }: { samples: number[] }) {
  if (samples.length < 2) {
    return (
      <div style={{ fontSize: 11, color: "var(--text-muted)", height: 36 }}>
        Collecting RTT samples…
      </div>
    );
  }
  const width = 220;
  const height = 36;
  const max = Math.max(...samples, 1);
  const min = Math.min(...samples, 0);
  const range = Math.max(max - min, 0.2);

  const points = samples
    .map((val, idx) => {
      const x = (idx / (samples.length - 1)) * width;
      const y = height - ((val - min) / range) * (height - 8) - 4;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");

  return (
    <svg
      width="100%"
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="none"
      aria-label="Latency sparkline"
    >
      <polyline
        fill="none"
        stroke="#22D3EE"
        strokeWidth="1.8"
        strokeLinejoin="round"
        strokeLinecap="round"
        points={points}
      />
    </svg>
  );
}

export function TelemetryLogsView({
  snapshot,
  peers,
  logs,
  onClearLogs,
}: TelemetryLogsViewProps) {
  const [levelFilter, setLevelFilter] = useState<string>("ALL");
  const [query, setQuery] = useState("");
  const [autoScroll, setAutoScroll] = useState(true);
  const terminalRef = useRef<HTMLDivElement | null>(null);

  const filteredLogs = useMemo(() => {
    const q = query.trim().toLowerCase();
    return logs.filter((entry) => {
      if (levelFilter !== "ALL" && entry.level !== levelFilter) return false;
      if (
        q &&
        !entry.message.toLowerCase().includes(q) &&
        !entry.target.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [logs, levelFilter, query]);

  useEffect(() => {
    if (autoScroll && terminalRef.current) {
      terminalRef.current.scrollTop = terminalRef.current.scrollHeight;
    }
  }, [filteredLogs.length, autoScroll]);

  const avgLatency = useMemo(() => {
    const vals = peers
      .map((p) => p.latency_ms)
      .filter((v): v is number => v !== null);
    if (vals.length === 0) return null;
    return vals.reduce((a, b) => a + b, 0) / vals.length;
  }, [peers]);

  const handleCopyLogs = () => {
    const text = filteredLogs
      .map((l) => `[${l.timestamp} ${l.level} ${l.target}] ${l.message}`)
      .join("\n");
    navigator.clipboard?.writeText(text).catch(() => {});
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      {/* Live Health Metrics */}
      <div className="health-strip">
        <div className="metric-tile">
          <span className="metric-label">KVM Daemon IPC</span>
          <div className="metric-value">
            <span
              className={`status-dot ${
                snapshot.daemon_connected ? "online" : "offline"
              }`}
            />
            {snapshot.daemon_connected ? "Connected" : "Offline"}
          </div>
          <div className="metric-sub mono">
            {snapshot.os_name} · v{snapshot.version}
          </div>
        </div>
        <div className="metric-tile">
          <span className="metric-label">Input Capture</span>
          <div className="metric-value" style={{ textTransform: "capitalize" }}>
            <span
              className={`status-dot ${
                snapshot.capture_status === "enabled" &&
                snapshot.capture_backend !== "dummy"
                  ? "online"
                  : "locked"
              }`}
            />
            {snapshot.capture_status}
          </div>
          <div className="metric-sub mono">
            Backend: {snapshot.capture_backend ?? "none (inactive)"}
          </div>
        </div>
        <div className="metric-tile">
          <span className="metric-label">Input Emulation</span>
          <div className="metric-value" style={{ textTransform: "capitalize" }}>
            <span
              className={`status-dot ${
                snapshot.emulation_status === "enabled" &&
                snapshot.emulation_backend !== "dummy"
                  ? "online"
                  : "offline"
              }`}
            />
            {snapshot.emulation_backend === "dummy"
              ? "Dummy (No-Op)"
              : snapshot.emulation_status}
          </div>
          <div
            className="metric-sub mono"
            style={
              snapshot.emulation_backend === "dummy"
                ? { color: "var(--accent-rose)" }
                : undefined
            }
          >
            Backend: {snapshot.emulation_backend ?? "none (permission needed)"}
          </div>
        </div>
        <div className="metric-tile">
          <span className="metric-label">Mean LAN RTT</span>
          <div className="metric-value">
            <Activity size={17} color="var(--accent-cyan)" />
            {avgLatency !== null ? `${avgLatency.toFixed(2)} ms` : "—"}
          </div>
          <div className="metric-sub">
            {peers.length} peer{peers.length === 1 ? "" : "s"} probed
          </div>
        </div>
      </div>

      {/* Per-Peer RTT Sparklines */}
      {peers.length > 0 && (
        <div className="panel">
          <div className="panel-header">
            <div>
              <h2 className="panel-title">Peer Latency Telemetry</h2>
              <p className="panel-subtitle">
                Continuous UDP echo RTT probes to discovered BorderControl peers
              </p>
            </div>
          </div>
          <div className="peer-grid">
            {peers.map((peer) => (
              <div key={peer.fingerprint} className="peer-card">
                <div className="peer-card-head">
                  <div>
                    <div style={{ fontWeight: 600 }}>{peer.hostname}</div>
                    <div
                      style={{
                        fontFamily: "var(--font-mono)",
                        fontSize: 11,
                        color: "var(--text-muted)",
                      }}
                    >
                      {peer.ip} · {peer.os}
                    </div>
                  </div>
                  <span className="pill green">
                    {peer.latency_ms !== null
                      ? `${peer.latency_ms.toFixed(2)} ms`
                      : "probing"}
                  </span>
                </div>
                <LatencySparkline samples={peer.latency_history} />
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Live Log Viewer */}
      <div className="panel">
        <div className="panel-header" style={{ flexWrap: "wrap" }}>
          <div>
            <h2 className="panel-title">Live Engine Log Stream</h2>
            <p className="panel-subtitle">
              Real-time events from LanMouse DTLS transport, input backends,
              discovery, and clipboard sync
            </p>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <div style={{ position: "relative", width: 200 }}>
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
                style={{ paddingLeft: 28, paddingTop: 5, paddingBottom: 5 }}
                placeholder="Filter logs..."
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>

            <select
              className="select"
              style={{ width: 96, paddingTop: 5, paddingBottom: 5 }}
              value={levelFilter}
              onChange={(e) => setLevelFilter(e.target.value)}
            >
              <option value="ALL">All</option>
              <option value="ERROR">Error</option>
              <option value="WARN">Warn</option>
              <option value="INFO">Info</option>
              <option value="DEBUG">Debug</option>
            </select>

            <button
              type="button"
              className={`btn btn-sm ${autoScroll ? "btn-primary" : ""}`}
              onClick={() => setAutoScroll((v) => !v)}
            >
              Follow
            </button>
            <button type="button" className="btn btn-sm" onClick={handleCopyLogs}>
              <Copy size={13} />
            </button>
            <button
              type="button"
              className="btn btn-danger btn-sm"
              onClick={onClearLogs}
            >
              <Trash2 size={13} />
            </button>
          </div>
        </div>

        <div className="log-terminal selectable" ref={terminalRef}>
          {filteredLogs.length === 0 ? (
            <div style={{ color: "var(--text-muted)", padding: 12 }}>
              No matching log entries.
            </div>
          ) : (
            filteredLogs.map((entry) => (
              <div key={entry.id} className="log-line">
                <span style={{ color: "var(--text-muted)" }}>
                  {entry.timestamp}
                </span>
                <span className={`log-lvl-${entry.level}`}>{entry.level}</span>
                <span
                  style={{
                    color: "var(--text-secondary)",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                  }}
                  title={entry.target}
                >
                  {entry.target}
                </span>
                <span style={{ color: "var(--text-primary)" }}>
                  {entry.message}
                </span>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
