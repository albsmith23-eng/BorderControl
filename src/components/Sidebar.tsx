import {
  Activity,
  Clipboard,
  Keyboard,
  LayoutDashboard,
  LayoutGrid,
  Lock,
  Network,
  Radar,
  ScanSearch,
  Settings,
  ShieldCheck,
  Unlock,
} from "lucide-react";
import type { AppSnapshot, DiscoveredPeer, NavTab } from "../types/bordercontrol";

interface SidebarProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  snapshot: AppSnapshot;
  peers: DiscoveredPeer[];
  networkDeviceCount: number;
  onToggleLock: () => void;
}

export function Sidebar({
  activeTab,
  onSelectTab,
  snapshot,
  peers,
  networkDeviceCount,
  onToggleLock,
}: SidebarProps) {
  const activeCount = snapshot.clients.filter((c) => c.active).length;
  const pendingCount = snapshot.pending_attempts.length;

  const navItems: Array<{
    id: NavTab;
    label: string;
    icon: React.ReactNode;
    badge?: string | number;
    badgeTone?: "live" | "alert";
  }> = [
    {
      id: "overview",
      label: "Overview",
      icon: <LayoutDashboard size={16} />,
    },
    {
      id: "topology",
      label: "KVM Layout",
      icon: <LayoutGrid size={16} />,
      badge: activeCount > 0 ? `${activeCount} on` : undefined,
      badgeTone: "live",
    },
    {
      id: "network",
      label: "Network Topology",
      icon: <Network size={16} />,
      badge: networkDeviceCount > 0 ? networkDeviceCount : undefined,
      badgeTone: "live",
    },
    {
      id: "scanner",
      label: "LAN Scanner",
      icon: <ScanSearch size={16} />,
    },
    {
      id: "discovery",
      label: "KVM Radar",
      icon: <Radar size={16} />,
      badge: pendingCount > 0 ? `${pendingCount} req` : peers.length || undefined,
      badgeTone: pendingCount > 0 ? "alert" : "live",
    },
    {
      id: "security",
      label: "Security & Keys",
      icon: <ShieldCheck size={16} />,
      badge: Object.keys(snapshot.authorized_keys).length || undefined,
    },
    {
      id: "clipboard",
      label: "Clipboard Sync",
      icon: <Clipboard size={16} />,
    },
    {
      id: "hotkeys",
      label: "Hotkeys",
      icon: <Keyboard size={16} />,
    },
    {
      id: "telemetry",
      label: "Telemetry & Logs",
      icon: <Activity size={16} />,
    },
    {
      id: "settings",
      label: "Settings",
      icon: <Settings size={16} />,
    },
  ];

  return (
    <aside className="sidebar" aria-label="Primary Navigation">
      <div className="brand-header">
        <div className="brand-mark" aria-hidden="true">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
            <rect
              x="2.5"
              y="4.5"
              width="8.5"
              height="11"
              rx="1.8"
              stroke="currentColor"
              strokeWidth="1.6"
              opacity="0.7"
            />
            <rect
              x="13"
              y="7.5"
              width="8.5"
              height="11"
              rx="1.8"
              stroke="currentColor"
              strokeWidth="1.6"
            />
            <line
              x1="12"
              y1="2.5"
              x2="12"
              y2="21.5"
              stroke="#22D3EE"
              strokeWidth="1.6"
              strokeLinecap="round"
            />
            <path
              d="M14.5 11.5L18.5 13.5L16.3 14.4L15.4 16.6L14.5 11.5Z"
              fill="#22D3EE"
            />
          </svg>
        </div>
        <div>
          <div className="brand-title">BorderControl</div>
          <div className="brand-sub">v{snapshot.version} · LanMouse Core</div>
        </div>
      </div>

      <nav className="nav-list">
        {navItems.map((item) => (
          <button
            key={item.id}
            id={`nav-${item.id}`}
            type="button"
            className={`nav-item ${activeTab === item.id ? "active" : ""}`}
            onClick={() => onSelectTab(item.id)}
          >
            {item.icon}
            <span>{item.label}</span>
            {item.badge !== undefined && (
              <span className={`nav-badge ${item.badgeTone ?? ""}`}>
                {item.badge}
              </span>
            )}
          </button>
        ))}
      </nav>

      <div className="rail-footer">
        <button
          id="rail-lock-toggle"
          type="button"
          className={`btn ${snapshot.capture_locked ? "btn-amber" : ""}`}
          style={{ width: "100%" }}
          onClick={onToggleLock}
        >
          {snapshot.capture_locked ? <Lock size={14} /> : <Unlock size={14} />}
          {snapshot.capture_locked ? "Cursor Locked Local" : "Lock Cursor Here"}
        </button>

        <div className="daemon-pill">
          <span
            className={`status-dot ${
              !snapshot.daemon_connected
                ? "offline"
                : snapshot.capture_locked
                  ? "locked"
                  : "online"
            }`}
          />
          <div style={{ minWidth: 0, flex: 1 }}>
            <div
              style={{
                fontWeight: 600,
                fontSize: 12,
                color: "var(--text-primary)",
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
              }}
            >
              {snapshot.daemon_connected
                ? snapshot.capture_locked
                  ? "Barriers Paused"
                  : "KVM Engine Live"
                : "Connecting Engine..."}
            </div>
            <div
              style={{
                fontFamily: "var(--font-mono)",
                fontSize: 10.5,
                color: "var(--text-muted)",
              }}
            >
              UDP :{snapshot.listen_port} · DTLS
            </div>
          </div>
        </div>
      </div>
    </aside>
  );
}
