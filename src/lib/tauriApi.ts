import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import type {
  AppSettings,
  AppSnapshot,
  ClipboardEntry,
  DiscoveredPeer,
  EdgePosition,
  LogEntry,
} from "../types/bordercontrol";

export function isTauriRuntime(): boolean {
  return (
    typeof window !== "undefined" &&
    ("__TAURI_INTERNALS__" in window || "__TAURI__" in window)
  );
}

// Clean interactive preview state used only when running outside the Tauri desktop shell
let mockSnapshot: AppSnapshot = {
  version: "1.0.0",
  daemon_connected: true,
  daemon_error: null,
  local_hostname: "WORKSTATION-WIN11",
  local_ips: ["192.168.1.42"],
  os_name: "Windows",
  config_dir: "%LOCALAPPDATA%\\bordercontrol",
  listen_port: 4242,
  port_error: null,
  fingerprint:
    "4a:9c:1e:8b:20:f4:6d:33:a1:5f:77:09:e2:bc:14:88:c5:3e:91:fa:62:0d:b8:41:7c:19:e0:53:8f:2a:64:d1",
  capture_status: "enabled",
  emulation_status: "enabled",
  capture_locked: false,
  active_client: null,
  release_bind: [
    "KeyLeftCtrl",
    "KeyLeftShift",
    "KeyLeftMeta",
    "KeyLeftAlt",
  ],
  clients: [
    {
      handle: 1,
      hostname: "MACBOOK-PRO-M4",
      fix_ips: ["192.168.1.58"],
      dns_ips: ["192.168.1.58"],
      ips: ["192.168.1.58"],
      port: 4242,
      pos: "right",
      active: true,
      alive: true,
      resolving: false,
      has_pressed_keys: false,
      active_addr: "192.168.1.58:4242",
      enter_hook: null,
      leave_hook: null,
      peer_commit: "bc100001",
    },
    {
      handle: 2,
      hostname: "UBUNTU-WAYLAND-DEV",
      fix_ips: ["192.168.1.74"],
      dns_ips: [],
      ips: ["192.168.1.74"],
      port: 4242,
      pos: "left",
      active: true,
      alive: true,
      resolving: false,
      has_pressed_keys: false,
      active_addr: "192.168.1.74:4242",
      enter_hook: null,
      leave_hook: null,
      peer_commit: "bc100001",
    },
  ],
  authorized_keys: {
    "8f:12:aa:3c:71:9e:04:d2:55:b1:60:4e:c8:29:17:f0:a3:5b:92:11:6d:e4:08:3f:c1:72:8a:49:e5:0c:b3:96":
      "MACBOOK-PRO-M4",
    "1c:77:e2:40:9a:53:b8:11:06:d4:2f:88:e1:63:4a:90:7b:25:dc:38:51:a9:f4:02:8e:66:3d:c0:15:b7:42:ea":
      "UBUNTU-WAYLAND-DEV",
  },
  incoming_devices: [],
  pending_attempts: [],
  last_error: null,
};

let mockPeers: DiscoveredPeer[] = [
  {
    fingerprint:
      "8f:12:aa:3c:71:9e:04:d2:55:b1:60:4e:c8:29:17:f0:a3:5b:92:11:6d:e4:08:3f:c1:72:8a:49:e5:0c:b3:96",
    hostname: "MACBOOK-PRO-M4",
    os: "macOS",
    ip: "192.168.1.58",
    kvm_port: 4242,
    clipboard_port: 4244,
    version: "1.0.0",
    latency_ms: 0.42,
    latency_history: [0.51, 0.46, 0.44, 0.39, 0.42, 0.48, 0.41, 0.42],
    last_seen_iso: new Date().toISOString(),
  },
  {
    fingerprint:
      "1c:77:e2:40:9a:53:b8:11:06:d4:2f:88:e1:63:4a:90:7b:25:dc:38:51:a9:f4:02:8e:66:3d:c0:15:b7:42:ea",
    hostname: "UBUNTU-WAYLAND-DEV",
    os: "Linux",
    ip: "192.168.1.74",
    kvm_port: 4242,
    clipboard_port: 4244,
    version: "1.0.0",
    latency_ms: 0.68,
    latency_history: [0.74, 0.69, 0.72, 0.65, 0.68, 0.66, 0.7, 0.68],
    last_seen_iso: new Date().toISOString(),
  },
  {
    fingerprint:
      "d4:09:3b:81:c2:6f:55:19:e8:40:7a:21:9c:f3:10:64:b7:2e:85:d1:44:90:3a:6c:52:e9:18:0f:73:a4:2d:c8",
    hostname: "STUDIO-HTPC-WIN11",
    os: "Windows",
    ip: "192.168.1.91",
    kvm_port: 4242,
    clipboard_port: 4244,
    version: "1.0.0",
    latency_ms: 1.15,
    latency_history: [1.3, 1.18, 1.22, 1.12, 1.15, 1.19, 1.14, 1.15],
    last_seen_iso: new Date().toISOString(),
  },
];

let mockSettings: AppSettings = {
  minimize_to_tray: true,
  start_minimized: false,
  clipboard_sync_enabled: true,
  clipboard_max_bytes: 262144,
  discovery_enabled: true,
  discovery_port: 4243,
  clipboard_port: 4244,
  hotkey_toggle_lock: "CommandOrControl+Shift+L",
  hotkey_release_cursor: "CommandOrControl+Shift+R",
  hotkey_quick_switch: "CommandOrControl+Shift+S",
  device_alias: null,
};

let mockAutostart = true;

let mockClipboard: ClipboardEntry[] = [
  {
    id: 2,
    timestamp: "12:04:18",
    direction: "received",
    peer_name: "MACBOOK-PRO-M4",
    preview: "cargo tauri build --bundles nsis",
    full_text: "cargo tauri build --bundles nsis",
    byte_len: 32,
  },
  {
    id: 1,
    timestamp: "12:02:44",
    direction: "sent",
    peer_name: "2 peer(s)",
    preview: "https://github.com/albsmith23-eng/BorderControl",
    full_text: "https://github.com/albsmith23-eng/BorderControl",
    byte_len: 47,
  },
];

let mockLogs: LogEntry[] = [
  {
    id: 1,
    timestamp: "12:00:01.104",
    level: "INFO",
    target: "bordercontrol_lib",
    message: "starting BorderControl v1.0.0",
  },
  {
    id: 2,
    timestamp: "12:00:01.218",
    level: "INFO",
    target: "bordercontrol_core::service",
    message: "DTLS listener bound on UDP 0.0.0.0:4242 (LanMouse v0.12 wire-compatible)",
  },
  {
    id: 3,
    timestamp: "12:00:01.255",
    level: "INFO",
    target: "bordercontrol_lib::discovery",
    message: "LAN auto-discovery listening on UDP :4243",
  },
  {
    id: 4,
    timestamp: "12:00:01.261",
    level: "INFO",
    target: "bordercontrol_lib::clipboard_sync",
    message: "shared clipboard receiver listening on TCP :4244",
  },
];

const mockStateListeners = new Set<(s: AppSnapshot) => void>();
const mockClipboardListeners = new Set<(c: ClipboardEntry[]) => void>();
const mockLogListeners = new Set<(l: LogEntry) => void>();

function notifyMockState() {
  const clone = structuredClone(mockSnapshot);
  mockStateListeners.forEach((fn) => fn(clone));
}

function appendMockLog(level: string, target: string, message: string) {
  const entry: LogEntry = {
    id: mockLogs.length + 1,
    timestamp: new Date().toTimeString().slice(0, 8) + ".000",
    level,
    target,
    message,
  };
  mockLogs = [...mockLogs, entry];
  mockLogListeners.forEach((fn) => fn(entry));
}

export const api = {
  async getSnapshot(): Promise<AppSnapshot> {
    if (!isTauriRuntime()) return structuredClone(mockSnapshot);
    return invoke<AppSnapshot>("get_snapshot");
  },

  async addClient(params: {
    hostname?: string;
    ip?: string;
    port?: number;
    pos?: EdgePosition;
  }): Promise<void> {
    if (!isTauriRuntime()) {
      const nextHandle =
        mockSnapshot.clients.reduce((m, c) => Math.max(m, c.handle), 0) + 1;
      mockSnapshot.clients.push({
        handle: nextHandle,
        hostname: params.hostname || null,
        fix_ips: params.ip ? [params.ip] : [],
        dns_ips: [],
        ips: params.ip ? [params.ip] : [],
        port: params.port ?? 4242,
        pos: params.pos ?? "right",
        active: false,
        alive: false,
        resolving: false,
        has_pressed_keys: false,
        active_addr: null,
        enter_hook: null,
        leave_hook: null,
        peer_commit: null,
      });
      appendMockLog("INFO", "bordercontrol_core::service", `added client ${nextHandle}`);
      notifyMockState();
      return;
    }
    return invoke("add_client", params);
  },

  async updateClient(payload: {
    handle: number;
    hostname: string | null;
    fix_ips: string[];
    port: number;
    pos: EdgePosition;
    enter_hook: string | null;
    leave_hook: string | null;
  }): Promise<void> {
    if (!isTauriRuntime()) {
      mockSnapshot.clients = mockSnapshot.clients.map((c) =>
        c.handle === payload.handle
          ? {
              ...c,
              hostname: payload.hostname,
              fix_ips: payload.fix_ips,
              ips: payload.fix_ips,
              port: payload.port,
              pos: payload.pos,
              enter_hook: payload.enter_hook,
              leave_hook: payload.leave_hook,
            }
          : c
      );
      notifyMockState();
      return;
    }
    return invoke("update_client", { payload });
  },

  async deleteClient(handle: number): Promise<void> {
    if (!isTauriRuntime()) {
      mockSnapshot.clients = mockSnapshot.clients.filter((c) => c.handle !== handle);
      notifyMockState();
      return;
    }
    return invoke("delete_client", { handle });
  },

  async activateClient(handle: number, active: boolean): Promise<void> {
    if (!isTauriRuntime()) {
      const target = mockSnapshot.clients.find((c) => c.handle === handle);
      if (target && active) {
        mockSnapshot.clients.forEach((c) => {
          if (c.pos === target.pos && c.handle !== handle) c.active = false;
        });
      }
      if (target) target.active = active;
      notifyMockState();
      return;
    }
    return invoke("activate_client", { handle, active });
  },

  async setClientPosition(handle: number, pos: EdgePosition): Promise<void> {
    if (!isTauriRuntime()) {
      const target = mockSnapshot.clients.find((c) => c.handle === handle);
      if (target) {
        if (target.active) {
          mockSnapshot.clients.forEach((c) => {
            if (c.pos === pos && c.handle !== handle) c.active = false;
          });
        }
        target.pos = pos;
      }
      appendMockLog("INFO", "bordercontrol_core::service", `moved client ${handle} to ${pos} edge`);
      notifyMockState();
      return;
    }
    return invoke("set_client_position", { handle, pos });
  },

  async resolveClientDns(handle: number): Promise<void> {
    if (!isTauriRuntime()) return;
    return invoke("resolve_client_dns", { handle });
  },

  async pairDiscoveredPeer(payload: {
    fingerprint: string;
    hostname: string;
    ip: string;
    port: number;
    pos: EdgePosition;
  }): Promise<void> {
    if (!isTauriRuntime()) {
      mockSnapshot.authorized_keys[payload.fingerprint.toLowerCase()] = payload.hostname;
      const existing = mockSnapshot.clients.find(
        (c) => c.fix_ips.includes(payload.ip) || c.hostname === payload.hostname
      );
      if (existing) {
        existing.pos = payload.pos;
        existing.active = true;
      } else {
        const nextHandle =
          mockSnapshot.clients.reduce((m, c) => Math.max(m, c.handle), 0) + 1;
        mockSnapshot.clients.forEach((c) => {
          if (c.pos === payload.pos) c.active = false;
        });
        mockSnapshot.clients.push({
          handle: nextHandle,
          hostname: payload.hostname,
          fix_ips: [payload.ip],
          dns_ips: [payload.ip],
          ips: [payload.ip],
          port: payload.port,
          pos: payload.pos,
          active: true,
          alive: true,
          resolving: false,
          has_pressed_keys: false,
          active_addr: `${payload.ip}:${payload.port}`,
          enter_hook: null,
          leave_hook: null,
          peer_commit: "bc100001",
        });
      }
      appendMockLog(
        "INFO",
        "bordercontrol_lib::discovery",
        `paired ${payload.hostname} (${payload.ip}) on ${payload.pos} edge`
      );
      notifyMockState();
      return;
    }
    return invoke("pair_discovered_peer", { payload });
  },

  async authorizeFingerprint(description: string, fingerprint: string): Promise<void> {
    if (!isTauriRuntime()) {
      mockSnapshot.authorized_keys[fingerprint.toLowerCase()] = description;
      mockSnapshot.pending_attempts = mockSnapshot.pending_attempts.filter(
        (f) => f.toLowerCase() !== fingerprint.toLowerCase()
      );
      notifyMockState();
      return;
    }
    return invoke("authorize_fingerprint", { description, fingerprint });
  },

  async removeAuthorizedFingerprint(fingerprint: string): Promise<void> {
    if (!isTauriRuntime()) {
      delete mockSnapshot.authorized_keys[fingerprint.toLowerCase()];
      notifyMockState();
      return;
    }
    return invoke("remove_authorized_fingerprint", { fingerprint });
  },

  async dismissConnectionAttempt(fingerprint: string): Promise<void> {
    if (!isTauriRuntime()) {
      mockSnapshot.pending_attempts = mockSnapshot.pending_attempts.filter(
        (f) => f !== fingerprint
      );
      notifyMockState();
      return;
    }
    return invoke("dismiss_connection_attempt", { fingerprint });
  },

  async setListenPort(port: number): Promise<void> {
    if (!isTauriRuntime()) {
      mockSnapshot.listen_port = port;
      notifyMockState();
      return;
    }
    return invoke("set_listen_port", { port });
  },

  async enableCapture(): Promise<void> {
    if (!isTauriRuntime()) {
      mockSnapshot.capture_status = "enabled";
      notifyMockState();
      return;
    }
    return invoke("enable_capture");
  },

  async enableEmulation(): Promise<void> {
    if (!isTauriRuntime()) {
      mockSnapshot.emulation_status = "enabled";
      notifyMockState();
      return;
    }
    return invoke("enable_emulation");
  },

  async setCaptureLocked(locked: boolean): Promise<void> {
    if (!isTauriRuntime()) {
      mockSnapshot.capture_locked = locked;
      appendMockLog(
        "INFO",
        "bordercontrol_core::service",
        locked ? "cursor locked to local screen" : "cursor unlocked"
      );
      notifyMockState();
      return;
    }
    return invoke("set_capture_locked", { locked });
  },

  async releaseCursor(): Promise<void> {
    if (!isTauriRuntime()) {
      mockSnapshot.active_client = null;
      appendMockLog("INFO", "bordercontrol_core::service", "emergency capture release triggered");
      notifyMockState();
      return;
    }
    return invoke("release_cursor");
  },

  async updateReleaseBind(keys: string[]): Promise<void> {
    if (!isTauriRuntime()) {
      mockSnapshot.release_bind = keys;
      notifyMockState();
      return;
    }
    return invoke("update_release_bind", { keys });
  },

  async getSettings(): Promise<AppSettings> {
    if (!isTauriRuntime()) return structuredClone(mockSettings);
    return invoke<AppSettings>("get_settings");
  },

  async updateSettings(newSettings: AppSettings): Promise<AppSettings> {
    if (!isTauriRuntime()) {
      mockSettings = structuredClone(newSettings);
      if (newSettings.device_alias) {
        mockSnapshot.local_hostname = newSettings.device_alias;
        notifyMockState();
      }
      return structuredClone(mockSettings);
    }
    return invoke<AppSettings>("update_settings", { newSettings });
  },

  async getAutostart(): Promise<boolean> {
    if (!isTauriRuntime()) return mockAutostart;
    return invoke<boolean>("get_autostart");
  },

  async setAutostart(enabled: boolean): Promise<boolean> {
    if (!isTauriRuntime()) {
      mockAutostart = enabled;
      return mockAutostart;
    }
    return invoke<boolean>("set_autostart", { enabled });
  },

  async getDiscoveredPeers(): Promise<DiscoveredPeer[]> {
    if (!isTauriRuntime()) return structuredClone(mockPeers);
    return invoke<DiscoveredPeer[]>("get_discovered_peers");
  },

  async triggerDiscoveryScan(): Promise<void> {
    if (!isTauriRuntime()) {
      appendMockLog("INFO", "bordercontrol_lib::discovery", "LAN broadcast discovery scan sent");
      return;
    }
    return invoke("trigger_discovery_scan");
  },

  async refreshLocalIps(): Promise<string[]> {
    if (!isTauriRuntime()) return [...mockSnapshot.local_ips];
    return invoke<string[]>("refresh_local_ips");
  },

  async probePeerIp(ip: string): Promise<void> {
    if (!isTauriRuntime()) {
      appendMockLog("INFO", "bordercontrol_lib::discovery", `sent direct discovery probe to ${ip}:4243`);
      return;
    }
    return invoke("probe_peer_ip", { ip });
  },

  async configureWindowsFirewall(): Promise<string> {
    if (!isTauriRuntime()) {
      return "Opened UDP 4242, UDP 4243, and TCP 4244 in Windows Firewall";
    }
    return invoke<string>("configure_windows_firewall");
  },

  async getClipboardHistory(): Promise<ClipboardEntry[]> {
    if (!isTauriRuntime()) return structuredClone(mockClipboard);
    return invoke<ClipboardEntry[]>("get_clipboard_history");
  },

  async pushClipboardNow(): Promise<number> {
    if (!isTauriRuntime()) {
      const entry: ClipboardEntry = {
        id: mockClipboard.length + 1,
        timestamp: new Date().toTimeString().slice(0, 8),
        direction: "sent",
        peer_name: "2 peer(s)",
        preview: "Manual clipboard push synced across LAN",
        full_text: "Manual clipboard push synced across LAN",
        byte_len: 39,
      };
      mockClipboard = [entry, ...mockClipboard];
      mockClipboardListeners.forEach((fn) => fn(structuredClone(mockClipboard)));
      return 2;
    }
    return invoke<number>("push_clipboard_now");
  },

  async copyHistoryItem(text: string): Promise<void> {
    if (!isTauriRuntime()) {
      if (navigator.clipboard) {
        await navigator.clipboard.writeText(text).catch(() => {});
      }
      return;
    }
    return invoke("copy_history_item", { text });
  },

  async getLogs(): Promise<LogEntry[]> {
    if (!isTauriRuntime()) return structuredClone(mockLogs);
    return invoke<LogEntry[]>("get_logs");
  },

  async clearLogs(): Promise<void> {
    if (!isTauriRuntime()) {
      mockLogs = [];
      return;
    }
    return invoke("clear_logs");
  },

  async onState(cb: (snap: AppSnapshot) => void): Promise<UnlistenFn> {
    if (!isTauriRuntime()) {
      mockStateListeners.add(cb);
      return () => mockStateListeners.delete(cb);
    }
    return listen<AppSnapshot>("bordercontrol://state", (e) => cb(e.payload));
  },

  async onDiscovery(cb: (peers: DiscoveredPeer[]) => void): Promise<UnlistenFn> {
    if (!isTauriRuntime()) {
      return () => {};
    }
    return listen<DiscoveredPeer[]>("bordercontrol://discovery", (e) => cb(e.payload));
  },

  async onClipboard(cb: (entries: ClipboardEntry[]) => void): Promise<UnlistenFn> {
    if (!isTauriRuntime()) {
      mockClipboardListeners.add(cb);
      return () => mockClipboardListeners.delete(cb);
    }
    return listen<ClipboardEntry[]>("bordercontrol://clipboard", (e) => cb(e.payload));
  },

  async onLog(cb: (entry: LogEntry) => void): Promise<UnlistenFn> {
    if (!isTauriRuntime()) {
      mockLogListeners.add(cb);
      return () => mockLogListeners.delete(cb);
    }
    return listen<LogEntry>("bordercontrol://log", (e) => cb(e.payload));
  },
};
