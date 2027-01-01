import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, Crosshair, Lock, Unlock } from "lucide-react";
import { api, isTauriRuntime } from "./lib/tauriApi";
import type {
  AppSettings,
  AppSnapshot,
  ClipboardEntry,
  DiscoveredPeer,
  EdgePosition,
  LogEntry,
  NavTab,
  NetworkTopologyState,
} from "./types/bordercontrol";
import { Sidebar } from "./components/Sidebar";
import { DashboardView } from "./components/DashboardView";
import { TopologyMap } from "./components/TopologyMap";
import { NetworkTopologyView } from "./components/NetworkTopologyView";
import { LanScannerView } from "./components/LanScannerView";
import { DiscoveryPanel } from "./components/DiscoveryPanel";
import { SecurityView } from "./components/SecurityView";
import { ClipboardView } from "./components/ClipboardView";
import { HotkeysView } from "./components/HotkeysView";
import { TelemetryLogsView } from "./components/TelemetryLogsView";
import { SettingsView } from "./components/SettingsView";

const TAB_TITLES: Record<NavTab, { title: string; subtitle: string }> = {
  overview: {
    title: "Dashboard Overview",
    subtitle: "Unified Software KVM status, UniFi OS network inventory, and 1-click quick connect",
  },
  topology: {
    title: "KVM Screen Layout",
    subtitle: "Drag devices onto borders to configure seamless edge crossing",
  },
  network: {
    title: "Network Topology",
    subtitle: "UniFi OS-style live infrastructure graph with 1-click RDP, Web & PuTTY launchers",
  },
  scanner: {
    title: "Advanced LAN Scanner",
    subtitle: "Discover switches, routers, VM hosts, VMs, PCs & printers and probe open ports",
  },
  discovery: {
    title: "KVM Radar & Pairing",
    subtitle: "Auto-discover BorderControl KVM peers and approve incoming requests",
  },
  security: {
    title: "Security & Trusted Keys",
    subtitle: "DTLS 1.2 certificate fingerprints & zero-trust peer authorization",
  },
  clipboard: {
    title: "Shared Clipboard",
    subtitle: "Fingerprint-verified text synchronization across paired devices",
  },
  hotkeys: {
    title: "Hotkeys & Release Chord",
    subtitle: "Global shortcuts and kernel-level capture escape binds",
  },
  telemetry: {
    title: "Telemetry & Live Logs",
    subtitle: "Real-time RTT latency probes and engine event diagnostics",
  },
  settings: {
    title: "Preferences & System",
    subtitle: "Startup behavior, system tray integration, PuTTY path & network ports",
  },
};

export function App() {
  const [activeTab, setActiveTab] = useState<NavTab>("overview");
  const [snapshot, setSnapshot] = useState<AppSnapshot | null>(null);
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [autostart, setAutostart] = useState<boolean>(false);
  const [peers, setPeers] = useState<DiscoveredPeer[]>([]);
  const [topology, setTopology] = useState<NetworkTopologyState | null>(null);
  const [clipboardHistory, setClipboardHistory] = useState<ClipboardEntry[]>(
    []
  );
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [toast, setToast] = useState<string | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3200);
    return () => clearTimeout(t);
  }, [toast]);

  useEffect(() => {
    let mounted = true;
    const unlisteners: Array<() => void> = [];

    (async () => {
      try {
        const [snap, cfg, auto, disc, cbHist, initLogs, netTopo] =
          await Promise.all([
            api.getSnapshot(),
            api.getSettings(),
            api.getAutostart().catch(() => false),
            api.getDiscoveredPeers(),
            api.getClipboardHistory(),
            api.getLogs(),
            api.getNetworkTopology(),
          ]);
        if (!mounted) return;
        setSnapshot(snap);
        setSettings(cfg);
        setAutostart(auto);
        setPeers(disc);
        setClipboardHistory(cbHist);
        setLogs(initLogs);
        setTopology(netTopo);
      } catch (err) {
        console.error("Failed to initialize BorderControl state:", err);
      }

      const u1 = await api.onState((next) => {
        if (mounted) setSnapshot(next);
      });
      const u2 = await api.onDiscovery((next) => {
        if (mounted) setPeers(next);
      });
      const u3 = await api.onClipboard((next) => {
        if (mounted) setClipboardHistory(next);
      });
      const u4 = await api.onLog((entry) => {
        if (mounted) {
          setLogs((prev) => {
            const next = [...prev, entry];
            return next.length > 600 ? next.slice(next.length - 600) : next;
          });
        }
      });
      const u5 = await api.onTopology((next) => {
        if (mounted) setTopology(next);
      });
      unlisteners.push(u1, u2, u3, u4, u5);
    })();

    return () => {
      mounted = false;
      unlisteners.forEach((fn) => fn());
    };
  }, []);

  const runAction = async (fn: () => Promise<unknown>, successMsg?: string) => {
    try {
      await fn();
      if (successMsg) showToast(successMsg);
    } catch (err) {
      showToast(`Error: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  if (!snapshot || !settings || !topology) {
    return (
      <div
        style={{
          height: "100vh",
          display: "grid",
          placeItems: "center",
          color: "var(--text-secondary)",
          fontFamily: "var(--font-mono)",
        }}
      >
        Initializing BorderControl v2.0…
      </div>
    );
  }

  const meta = TAB_TITLES[activeTab];
  const defaultCidr =
    settings.default_scan_cidr ||
    (snapshot.local_ips[0]
      ? `${snapshot.local_ips[0].split(".").slice(0, 3).join(".")}.0/24`
      : "192.168.1.0/24");

  return (
    <div className="app-shell">
      <Sidebar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        snapshot={snapshot}
        peers={peers}
        networkDeviceCount={topology.devices.length}
        onToggleLock={() =>
          runAction(
            () => api.setCaptureLocked(!snapshot.capture_locked),
            snapshot.capture_locked
              ? "Cursor unlocked — edge barriers active"
              : "Cursor locked to this screen"
          )
        }
      />

      <main className="main-area">
        <header className="topbar">
          <div className="topbar-left">
            <h1 className="page-title">{meta.title}</h1>
            <button
              type="button"
              className="page-meta"
              style={{ cursor: "pointer" }}
              title="Click to copy local LAN IP"
              onClick={() => {
                const ip = snapshot.local_ips[0];
                if (ip) {
                  navigator.clipboard?.writeText(ip).catch(() => {});
                  showToast(`Copied local IP ${ip}`);
                } else {
                  runAction(
                    () => api.refreshLocalIps(),
                    "Refreshed network interfaces"
                  );
                }
              }}
            >
              {snapshot.local_hostname} · {snapshot.local_ips[0] || "No LAN IP"}
            </button>
            {!isTauriRuntime() && (
              <span className="pill amber">UI Preview Mode</span>
            )}
          </div>

          <div className="topbar-actions">
            <button
              id="topbar-release-cursor"
              type="button"
              className="btn btn-sm"
              onClick={() =>
                runAction(() => api.releaseCursor(), "Cursor released to host")
              }
            >
              <Crosshair size={13} />
              Release Cursor
            </button>

            <button
              id="topbar-lock-toggle"
              type="button"
              className={`btn btn-sm ${
                snapshot.capture_locked ? "btn-amber" : "btn-primary"
              }`}
              onClick={() =>
                runAction(
                  () => api.setCaptureLocked(!snapshot.capture_locked),
                  snapshot.capture_locked
                    ? "Screen borders unlocked"
                    : "Cursor locked to local screen"
                )
              }
            >
              {snapshot.capture_locked ? (
                <Lock size={13} />
              ) : (
                <Unlock size={13} />
              )}
              {snapshot.capture_locked ? "Locked" : "Active"}
            </button>
          </div>
        </header>

        <div className="workspace-body">
          {snapshot.daemon_error && (
            <div className="alert-banner danger">
              <span>Engine Notice: {snapshot.daemon_error}</span>
            </div>
          )}

          {activeTab === "overview" && (
            <DashboardView
              snapshot={snapshot}
              settings={settings}
              peers={peers}
              topology={topology}
              clipboardHistory={clipboardHistory}
              logs={logs}
              defaultCidr={defaultCidr}
              onNavigate={setActiveTab}
              onStartScan={(cidr) =>
                runAction(
                  () => api.startLanScan(cidr),
                  `Started LAN scan on ${cidr}`
                )
              }
              onToggleLock={() =>
                runAction(
                  () => api.setCaptureLocked(!snapshot.capture_locked),
                  snapshot.capture_locked
                    ? "Screen borders unlocked"
                    : "Cursor locked to local screen"
                )
              }
              onReleaseCursor={() =>
                runAction(() => api.releaseCursor(), "Cursor released to host")
              }
              onPushClipboard={() =>
                runAction(async () => {
                  const count = await api.pushClipboardNow();
                  showToast(`Clipboard pushed to ${count} peer(s)`);
                })
              }
              onConfigureFirewall={() =>
                runAction(async () => {
                  const msg = await api.configureWindowsFirewall();
                  showToast(msg);
                })
              }
              onToggleClient={(handle, active) =>
                runAction(
                  () => api.activateClient(handle, active),
                  active ? `Armed device #${handle}` : `Paused device #${handle}`
                )
              }
              onCopyText={(text, label) => {
                navigator.clipboard?.writeText(text).catch(() => {});
                showToast(label);
              }}
              onLaunchAction={(params) =>
                runAction(async () => {
                  const msg = await api.launchDeviceAction(params);
                  showToast(msg);
                })
              }
            />
          )}

          {activeTab === "topology" && (
            <TopologyMap
              snapshot={snapshot}
              peers={peers}
              onMoveClient={(handle, pos) =>
                runAction(
                  () => api.setClientPosition(handle, pos),
                  `Moved device #${handle} to ${pos} border`
                )
              }
              onToggleClient={(handle, active) =>
                runAction(
                  () => api.activateClient(handle, active),
                  active ? `Armed device #${handle}` : `Paused device #${handle}`
                )
              }
              onUpdateClient={(payload) =>
                runAction(
                  () => api.updateClient(payload),
                  "Device settings saved"
                )
              }
              onDeleteClient={(handle) =>
                runAction(() => api.deleteClient(handle), "Device removed")
              }
              onResolveDns={(handle) =>
                runAction(
                  () => api.resolveClientDns(handle),
                  "DNS lookup triggered"
                )
              }
              onAddClient={(params) =>
                runAction(() => api.addClient(params), "Remote device added")
              }
              onPairPeer={(peer, pos: EdgePosition) =>
                runAction(
                  () =>
                    api.pairDiscoveredPeer({
                      fingerprint: peer.fingerprint,
                      hostname: peer.hostname,
                      ip: peer.ip,
                      port: peer.kvm_port,
                      pos,
                    }),
                  `Paired ${peer.hostname} on ${pos} edge`
                )
              }
              onEnableCapture={() =>
                runAction(() => api.enableCapture(), "Requested capture enable")
              }
              onEnableEmulation={() =>
                runAction(
                  () => api.enableEmulation(),
                  "Requested emulation enable"
                )
              }
            />
          )}

          {activeTab === "network" && (
            <NetworkTopologyView
              topology={topology}
              settings={settings}
              onSyncUnifi={async (cfg) => {
                await runAction(async () => {
                  const summary = await api.syncUnifiOs(cfg);
                  showToast(summary);
                });
              }}
              onStartScan={(cidr) =>
                runAction(
                  () => api.startLanScan(cidr),
                  `Started LAN scan on ${cidr}`
                )
              }
              onRescanDevice={async (id) => {
                await runAction(
                  () => api.rescanNetworkDevice(id),
                  "Open ports rescanned"
                );
              }}
              onSaveDevice={async (payload) => {
                await runAction(
                  () => api.saveNetworkDevice(payload),
                  `Saved ${payload.hostname || payload.ip}`
                );
              }}
              onDeleteDevice={(id) =>
                runAction(
                  () => api.deleteNetworkDevice(id),
                  "Removed device from topology"
                )
              }
              onLaunchAction={(params) =>
                runAction(async () => {
                  const msg = await api.launchDeviceAction(params);
                  showToast(msg);
                })
              }
              onUpdateSettings={(next) =>
                runAction(async () => {
                  const saved = await api.updateSettings(next);
                  setSettings(saved);
                })
              }
              onOpenScanner={() => setActiveTab("scanner")}
            />
          )}

          {activeTab === "scanner" && (
            <LanScannerView
              topology={topology}
              defaultCidr={defaultCidr}
              onStartScan={(cidr) =>
                runAction(
                  () => api.startLanScan(cidr),
                  `Started LAN scan on ${cidr}`
                )
              }
              onCancelScan={() =>
                runAction(() => api.cancelLanScan(), "LAN scan stopped")
              }
              onRescanDevice={async (id) => {
                await runAction(
                  () => api.rescanNetworkDevice(id),
                  "Open ports rescanned"
                );
              }}
              onSaveDevice={async (payload) => {
                await runAction(
                  () => api.saveNetworkDevice(payload),
                  `Saved ${payload.hostname || payload.ip}`
                );
              }}
              onDeleteDevice={(id) =>
                runAction(
                  () => api.deleteNetworkDevice(id),
                  "Removed device from inventory"
                )
              }
              onClearScanned={() =>
                runAction(
                  () => api.clearScannedDevices(),
                  "Cleared auto-scanned hosts"
                )
              }
              onLaunchAction={(params) =>
                runAction(async () => {
                  const msg = await api.launchDeviceAction(params);
                  showToast(msg);
                })
              }
            />
          )}

          {activeTab === "discovery" && (
            <DiscoveryPanel
              snapshot={snapshot}
              peers={peers}
              onScan={() =>
                runAction(
                  () => api.triggerDiscoveryScan(),
                  "Broadcast discovery scan sent across all adapters"
                )
              }
              onProbeIp={(ip) =>
                runAction(
                  () => api.probePeerIp(ip),
                  `Sent direct discovery probe to ${ip}`
                )
              }
              onConfigureFirewall={() =>
                runAction(async () => {
                  const msg = await api.configureWindowsFirewall();
                  showToast(msg);
                })
              }
              onPairPeer={(peer, pos) =>
                runAction(
                  () =>
                    api.pairDiscoveredPeer({
                      fingerprint: peer.fingerprint,
                      hostname: peer.hostname,
                      ip: peer.ip,
                      port: peer.kvm_port,
                      pos,
                    }),
                  `Paired & linked ${peer.hostname} (${pos})`
                )
              }
              onApproveAttempt={(fp) =>
                runAction(
                  () => api.authorizeFingerprint("Approved Peer", fp),
                  "Device fingerprint authorized"
                )
              }
              onDismissAttempt={(fp) =>
                runAction(() => api.dismissConnectionAttempt(fp))
              }
            />
          )}

          {activeTab === "security" && (
            <SecurityView
              snapshot={snapshot}
              onAuthorize={(desc, fp) =>
                runAction(
                  () => api.authorizeFingerprint(desc, fp),
                  `Trusted ${desc}`
                )
              }
              onRevoke={(fp) =>
                runAction(
                  () => api.removeAuthorizedFingerprint(fp),
                  "Fingerprint revoked"
                )
              }
            />
          )}

          {activeTab === "clipboard" && (
            <ClipboardView
              settings={settings}
              history={clipboardHistory}
              connectedPeerCount={snapshot.clients.length}
              onUpdateSettings={(next) =>
                runAction(async () => {
                  const saved = await api.updateSettings(next);
                  setSettings(saved);
                }, "Clipboard settings updated")
              }
              onPushNow={() =>
                runAction(async () => {
                  const count = await api.pushClipboardNow();
                  showToast(`Clipboard pushed to ${count} peer(s)`);
                })
              }
              onCopyItem={(text) =>
                runAction(
                  () => api.copyHistoryItem(text),
                  "Copied back to local clipboard"
                )
              }
            />
          )}

          {activeTab === "hotkeys" && (
            <HotkeysView
              snapshot={snapshot}
              settings={settings}
              onUpdateSettings={(next) =>
                runAction(async () => {
                  const saved = await api.updateSettings(next);
                  setSettings(saved);
                }, "Global hotkeys updated")
              }
              onUpdateReleaseBind={(keys) =>
                runAction(
                  () => api.updateReleaseBind(keys),
                  "Capture release chord saved"
                )
              }
            />
          )}

          {activeTab === "telemetry" && (
            <TelemetryLogsView
              snapshot={snapshot}
              peers={peers}
              logs={logs}
              onClearLogs={() =>
                runAction(async () => {
                  await api.clearLogs();
                  setLogs([]);
                }, "Logs cleared")
              }
            />
          )}

          {activeTab === "settings" && (
            <SettingsView
              snapshot={snapshot}
              settings={settings}
              autostart={autostart}
              onUpdateSettings={(next) =>
                runAction(async () => {
                  const saved = await api.updateSettings(next);
                  setSettings(saved);
                }, "Preferences saved")
              }
              onToggleAutostart={(enabled) =>
                runAction(async () => {
                  const actual = await api.setAutostart(enabled);
                  setAutostart(actual);
                }, enabled ? "Autostart enabled" : "Autostart disabled")
              }
              onChangeListenPort={(port) =>
                runAction(
                  () => api.setListenPort(port),
                  `Switched KVM listen port to UDP :${port}`
                )
              }
              onRefreshIps={() =>
                runAction(async () => {
                  const ips = await api.refreshLocalIps();
                  showToast(
                    ips.length > 0
                      ? `Active LAN IP: ${ips[0]}`
                      : "No active LAN IPv4 found"
                  );
                })
              }
              onConfigureFirewall={() =>
                runAction(async () => {
                  const msg = await api.configureWindowsFirewall();
                  showToast(msg);
                })
              }
            />
          )}
        </div>
      </main>

      {toast && (
        <div className="toast" role="status" aria-live="polite">
          <CheckCircle2 size={15} color="var(--accent-cyan)" />
          <span>{toast}</span>
        </div>
      )}
    </div>
  );
}

export default App;
