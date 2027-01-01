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
  capture_backend: string | null;
  emulation_status: "enabled" | "disabled" | string;
  emulation_backend: string | null;
  macos_accessibility_trusted: boolean | null;
  macos_needs_relaunch: boolean;
  is_elevated: boolean;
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
  putty_path: string | null;
  default_scan_cidr: string | null;
  unifi_url: string | null;
  unifi_site: string;
  unifi_username: string | null;
  unifi_api_key: string | null;
  unifi_ignore_tls: boolean;
  rdp_shadow_enabled: boolean;
  rdp_shadow_control: boolean;
  rdp_shadow_no_consent: boolean;
  scan_subnets: string[];
  wan_scan_timeout_ms: number;
}

export interface RdpShadowStatus {
  supported: boolean;
  rdp_enabled: boolean;
  remote_rpc_enabled: boolean;
  shadow_mode: number | null;
  summary: string;
}

export type DeviceCategory =
  | "router"
  | "switch"
  | "access_point"
  | "vm_host"
  | "vm"
  | "server"
  | "pc"
  | "printer"
  | "projector"
  | "nas"
  | "peripheral"
  | "unknown";

export interface OpenPort {
  port: number;
  protocol: string;
  service: string;
}

export interface NetworkDevice {
  id: string;
  ip: string;
  mac: string | null;
  hostname: string;
  vendor: string | null;
  category: DeviceCategory;
  status: "online" | "offline" | string;
  latency_ms: number | null;
  open_ports: OpenPort[];
  parent_id: string | null;
  uplink_port: string | null;
  source: "scan" | "unifi" | "manual" | "kvm" | string;
  model: string | null;
  notes: string | null;
  is_unifi_managed: boolean;
  is_local_host: boolean;
  has_kvm: boolean;
  subnet: string | null;
  is_wan: boolean;
  last_seen_iso: string;
}

export interface ScanProgress {
  running: boolean;
  cidr: string;
  scanned: number;
  total: number;
  found: number;
  phase: string;
}

export interface NetworkTopologyState {
  devices: NetworkDevice[];
  scan: ScanProgress;
  gateway_ip: string | null;
  local_subnets: string[];
  unifi_connected: boolean;
  unifi_controller_name: string | null;
  unifi_last_sync: string | null;
  unifi_error: string | null;
}

export interface SaveNetworkDevicePayload {
  id?: string | null;
  ip: string;
  mac?: string | null;
  hostname: string;
  vendor?: string | null;
  category: DeviceCategory;
  parent_id?: string | null;
  uplink_port?: string | null;
  model?: string | null;
  notes?: string | null;
  scan_ports_now?: boolean;
}

export interface UnifiConnectConfig {
  url: string;
  site: string;
  api_key?: string | null;
  username?: string | null;
  password?: string | null;
  ignore_tls: boolean;
}

export type NavTab =
  | "overview"
  | "topology"
  | "network"
  | "scanner"
  | "discovery"
  | "security"
  | "clipboard"
  | "hotkeys"
  | "telemetry"
  | "settings";
