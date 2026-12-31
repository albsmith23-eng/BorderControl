export type EdgePosition = "left" | "right" | "top" | "bottom";

export interface ClientView {
  handle: number;
  hostname: string | null;
  fix_ips: string[];
  dns_ips: string[];
  ips: string[];
  port: number;
  pos: EdgePosition;
  active: boolean;
  alive: boolean;
  resolving: boolean;
  has_pressed_keys: boolean;
  active_addr: string | null;
  enter_hook: string | null;
  leave_hook: string | null;
  peer_commit: string | null;
}

export interface IncomingDevice {
  addr: string;
  fingerprint: string;
  pos: EdgePosition | null;
  entered: boolean;
}

export interface AppSnapshot {
  version: string;
  daemon_connected: boolean;
  daemon_error: string | null;
  local_hostname: string;
  local_ips: string[];
  os_name: string;
  config_dir: string;
  listen_port: number;
  port_error: string | null;
  fingerprint: string;
  capture_status: "enabled" | "disabled" | string;
  emulation_status: "enabled" | "disabled" | string;
  capture_locked: boolean;
  active_client: number | null;
  release_bind: string[];
  clients: ClientView[];
  authorized_keys: Record<string, string>;
  incoming_devices: IncomingDevice[];
  pending_attempts: string[];
  last_error: string | null;
}

export interface DiscoveredPeer {
  fingerprint: string;
  hostname: string;
  os: string;
  ip: string;
  kvm_port: number;
  clipboard_port: number;
  version: string;
  latency_ms: number | null;
  latency_history: number[];
  last_seen_iso: string;
}

export interface ClipboardEntry {
  id: number;
  timestamp: string;
  direction: "sent" | "received" | string;
  peer_name: string;
  preview: string;
  full_text: string;
  byte_len: number;
}

export interface LogEntry {
  id: number;
  timestamp: string;
  level: "ERROR" | "WARN" | "INFO" | "DEBUG" | string;
  target: string;
  message: string;
}

export interface AppSettings {
  minimize_to_tray: boolean;
  start_minimized: boolean;
  clipboard_sync_enabled: boolean;
  clipboard_max_bytes: number;
  discovery_enabled: boolean;
  discovery_port: number;
  clipboard_port: number;
  hotkey_toggle_lock: string;
  hotkey_release_cursor: string;
  hotkey_quick_switch: string;
  device_alias: string | null;
}

export type NavTab =
  | "topology"
  | "discovery"
  | "security"
  | "clipboard"
  | "hotkeys"
  | "telemetry"
  | "settings";
