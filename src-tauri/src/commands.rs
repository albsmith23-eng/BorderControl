use crate::clipboard_sync::{ClipboardEntry, ClipboardSyncService};
use crate::daemon_bridge::{AppSnapshot, DaemonBridge, detect_local_hostname, effective_hostname, parse_position};
use crate::discovery::{DiscoveredPeer, DiscoveryService};
use crate::launcher;
use crate::log_buffer::{self, LogEntry};
use crate::network_scanner::{
    DeviceCategory, NetworkDevice, NetworkInventory, NetworkTopologyState,
    is_private_or_local_ipv4, ipv4_subnet_label, make_device_id, scan_host_ports,
};
use crate::platform_setup;
use crate::settings::AppSettings;
use crate::unifi::{self, UnifiConnectConfig};
use lan_mouse_ipc::{ClientHandle, FrontendRequest};
use parking_lot::RwLock;
use serde::{Deserialize, Serialize};
use std::net::{IpAddr, Ipv4Addr};
use std::sync::Arc;
use std::time::Duration;
use tauri::{AppHandle, State};
use tauri_plugin_autostart::ManagerExt;
use tokio_util::sync::CancellationToken;

pub struct AppState {
    pub daemon: Arc<DaemonBridge>,
    pub discovery: Arc<DiscoveryService>,
    pub clipboard: Arc<ClipboardSyncService>,
    pub settings: Arc<RwLock<AppSettings>>,
    pub inventory: Arc<NetworkInventory>,
    pub shutdown: CancellationToken,
}

#[derive(Debug, Deserialize)]
pub struct UpdateClientPayload {
    pub handle: ClientHandle,
    pub hostname: Option<String>,
    pub fix_ips: Vec<String>,
    pub port: u16,
    pub pos: String,
    pub enter_hook: Option<String>,
    pub leave_hook: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct PairPeerPayload {
    pub fingerprint: String,
    pub hostname: String,
    pub ip: String,
    pub port: u16,
    pub pos: String,
}

#[tauri::command]
pub fn get_snapshot(state: State<'_, AppState>) -> AppSnapshot {
    state.daemon.snapshot()
}

#[tauri::command]
pub fn add_client(
    state: State<'_, AppState>,
    hostname: Option<String>,
    ip: Option<String>,
    port: Option<u16>,
    pos: Option<String>,
) -> Result<(), String> {
    let existing_handles: Vec<ClientHandle> = state
        .daemon
        .snapshot()
        .clients
        .iter()
        .map(|c| c.handle)
        .collect();
    state.daemon.send(FrontendRequest::Create)?;

    // If initial properties were supplied, wait briefly for the Created event and patch the new client
    if hostname.is_some() || ip.is_some() || port.is_some() || pos.is_some() {
        let daemon = Arc::clone(&state.daemon);
        tauri::async_runtime::spawn(async move {
            for _ in 0..25 {
                tokio::time::sleep(std::time::Duration::from_millis(40)).await;
                let snap = daemon.snapshot();
                if let Some(new_client) = snap
                    .clients
                    .iter()
                    .find(|c| !existing_handles.contains(&c.handle))
                {
                    let h = new_client.handle;
                    if let Some(host) = hostname.as_deref().map(str::trim).filter(|s| !s.is_empty())
                    {
                        let _ = daemon.send(FrontendRequest::UpdateHostname(
                            h,
                            Some(host.to_string()),
                        ));
                    }
                    if let Some(ip_str) = ip.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
                        if let Ok(parsed_ip) = ip_str.parse::<IpAddr>() {
                            let _ = daemon.send(FrontendRequest::UpdateFixIps(h, vec![parsed_ip]));
                        }
                    }
                    if let Some(p) = port {
                        let _ = daemon.send(FrontendRequest::UpdatePort(h, p));
                    }
                    if let Some(pos_str) = pos.as_deref() {
                        if let Ok(parsed_pos) = parse_position(pos_str) {
                            let _ = daemon.send(FrontendRequest::UpdatePosition(h, parsed_pos));
                        }
                    }
                    break;
                }
            }
        });
    }
    Ok(())
}

#[tauri::command]
pub fn update_client(
    state: State<'_, AppState>,
    payload: UpdateClientPayload,
) -> Result<(), String> {
    let pos = parse_position(&payload.pos)?;
    let parsed_ips: Vec<IpAddr> = payload
        .fix_ips
        .iter()
        .filter_map(|s| s.trim().parse::<IpAddr>().ok())
        .collect();
    let hostname = payload
        .hostname
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    let enter_hook = payload
        .enter_hook
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    let leave_hook = payload
        .leave_hook
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());

    state
        .daemon
        .send(FrontendRequest::UpdateHostname(payload.handle, hostname))?;
    state
        .daemon
        .send(FrontendRequest::UpdateFixIps(payload.handle, parsed_ips))?;
    state
        .daemon
        .send(FrontendRequest::UpdatePort(payload.handle, payload.port))?;
    state
        .daemon
        .send(FrontendRequest::UpdatePosition(payload.handle, pos))?;
    state.daemon.send(FrontendRequest::UpdateEnterHook(
        payload.handle,
        enter_hook,
    ))?;
    state.daemon.send(FrontendRequest::UpdateLeaveHook(
        payload.handle,
        leave_hook,
    ))?;
    Ok(())
}

#[tauri::command]
pub fn delete_client(state: State<'_, AppState>, handle: ClientHandle) -> Result<(), String> {
    state.daemon.send(FrontendRequest::Delete(handle))
}

#[tauri::command]
pub fn activate_client(
    state: State<'_, AppState>,
    handle: ClientHandle,
    active: bool,
) -> Result<(), String> {
    state.daemon.send(FrontendRequest::Activate(handle, active))
}

#[tauri::command]
pub fn set_client_position(
    state: State<'_, AppState>,
    handle: ClientHandle,
    pos: String,
) -> Result<(), String> {
    let parsed = parse_position(&pos)?;
    state
        .daemon
        .send(FrontendRequest::UpdatePosition(handle, parsed))
}

#[tauri::command]
pub fn resolve_client_dns(state: State<'_, AppState>, handle: ClientHandle) -> Result<(), String> {
    state.daemon.send(FrontendRequest::ResolveDns(handle))
}

#[tauri::command]
pub fn pair_discovered_peer(
    state: State<'_, AppState>,
    payload: PairPeerPayload,
) -> Result<(), String> {
    let pos = parse_position(&payload.pos)?;
    // 1) Authorize the peer's DTLS fingerprint immediately
    if !payload.fingerprint.trim().is_empty() {
        state.daemon.send(FrontendRequest::AuthorizeKey(
            payload.hostname.clone(),
            payload.fingerprint.clone(),
        ))?;
    }

    // 2) Reuse existing client with matching IP or hostname, or create a new one
    let snap = state.daemon.snapshot();
    if let Some(existing) = snap.clients.iter().find(|c| {
        c.fix_ips.iter().any(|ip| ip == &payload.ip)
            || c.hostname
                .as_deref()
                .is_some_and(|h| h.eq_ignore_ascii_case(&payload.hostname))
    }) {
        let h = existing.handle;
        state
            .daemon
            .send(FrontendRequest::UpdatePosition(h, pos))?;
        state
            .daemon
            .send(FrontendRequest::UpdatePort(h, payload.port))?;
        if let Ok(ip) = payload.ip.parse::<IpAddr>() {
            state
                .daemon
                .send(FrontendRequest::UpdateFixIps(h, vec![ip]))?;
        }
        state.daemon.send(FrontendRequest::Activate(h, true))?;
        return Ok(());
    }

    let existing_handles: Vec<ClientHandle> = snap.clients.iter().map(|c| c.handle).collect();
    state.daemon.send(FrontendRequest::Create)?;

    let daemon = Arc::clone(&state.daemon);
    tauri::async_runtime::spawn(async move {
        for _ in 0..25 {
            tokio::time::sleep(std::time::Duration::from_millis(40)).await;
            let current = daemon.snapshot();
            if let Some(created) = current
                .clients
                .iter()
                .find(|c| !existing_handles.contains(&c.handle))
            {
                let h = created.handle;
                let _ = daemon.send(FrontendRequest::UpdateHostname(
                    h,
                    Some(payload.hostname.clone()),
                ));
                if let Ok(ip) = payload.ip.parse::<IpAddr>() {
                    let _ = daemon.send(FrontendRequest::UpdateFixIps(h, vec![ip]));
                }
                let _ = daemon.send(FrontendRequest::UpdatePort(h, payload.port));
                let _ = daemon.send(FrontendRequest::UpdatePosition(h, pos));
                let _ = daemon.send(FrontendRequest::Activate(h, true));
                break;
            }
        }
    });

    Ok(())
}

#[tauri::command]
pub fn authorize_fingerprint(
    state: State<'_, AppState>,
    description: String,
    fingerprint: String,
) -> Result<(), String> {
    let fp = fingerprint.trim().to_string();
    if fp.is_empty() {
        return Err("Fingerprint cannot be empty".to_string());
    }
    let desc = if description.trim().is_empty() {
        "Trusted Device".to_string()
    } else {
        description.trim().to_string()
    };
    state
        .daemon
        .send(FrontendRequest::AuthorizeKey(desc, fp))
}

#[tauri::command]
pub fn remove_authorized_fingerprint(
    state: State<'_, AppState>,
    fingerprint: String,
) -> Result<(), String> {
    state
        .daemon
        .send(FrontendRequest::RemoveAuthorizedKey(fingerprint))
}

#[tauri::command]
pub fn dismiss_connection_attempt(
    app: AppHandle,
    state: State<'_, AppState>,
    fingerprint: String,
) {
    state.daemon.dismiss_attempt(&app, &fingerprint);
}

#[tauri::command]
pub fn set_listen_port(state: State<'_, AppState>, port: u16) -> Result<(), String> {
    if port == 0 {
        return Err("Port must be between 1 and 65535".to_string());
    }
    state.daemon.send(FrontendRequest::ChangePort(port))
}

#[tauri::command]
pub fn enable_capture(state: State<'_, AppState>) -> Result<(), String> {
    state.daemon.send(FrontendRequest::EnableCapture)
}

#[tauri::command]
pub fn enable_emulation(state: State<'_, AppState>) -> Result<(), String> {
    state.daemon.send(FrontendRequest::EnableEmulation)
}

#[tauri::command]
pub fn set_capture_locked(state: State<'_, AppState>, locked: bool) -> Result<(), String> {
    state.daemon.send(FrontendRequest::SetCaptureLocked(locked))
}

#[tauri::command]
pub fn release_cursor(state: State<'_, AppState>) -> Result<(), String> {
    state.daemon.send(FrontendRequest::ReleaseCapture)
}

#[tauri::command]
pub fn update_release_bind(state: State<'_, AppState>, keys: Vec<String>) -> Result<(), String> {
    if keys.is_empty() {
        return Err("Select at least one key for the release chord".to_string());
    }
    state.daemon.send(FrontendRequest::UpdateReleaseBind(keys))
}

#[tauri::command]
pub fn get_settings(state: State<'_, AppState>) -> AppSettings {
    state.settings.read().clone()
}

#[tauri::command]
pub fn update_settings(
    app: AppHandle,
    state: State<'_, AppState>,
    new_settings: AppSettings,
) -> Result<AppSettings, String> {
    new_settings.save()?;
    *state.settings.write() = new_settings.clone();

    // Propagate live toggles to background services
    state
        .clipboard
        .set_enabled(new_settings.clipboard_sync_enabled);
    state
        .clipboard
        .set_max_bytes(new_settings.clipboard_max_bytes);
    let host = effective_hostname(&new_settings, &detect_local_hostname());
    state.discovery.update_local_info(|info| {
        info.enabled = new_settings.discovery_enabled;
        info.hostname = host.clone();
    });
    state.daemon.update_local_hostname(&app, host);

    // Re-register global shortcuts dynamically
    crate::register_hotkeys(&app, &new_settings);

    Ok(new_settings)
}

#[tauri::command]
pub fn get_autostart(app: AppHandle) -> Result<bool, String> {
    app.autolaunch().is_enabled().map_err(|e| e.to_string())
}

#[tauri::command]
pub fn set_autostart(app: AppHandle, enabled: bool) -> Result<bool, String> {
    let mgr = app.autolaunch();
    if enabled {
        mgr.enable().map_err(|e| e.to_string())?;
    } else {
        mgr.disable().map_err(|e| e.to_string())?;
    }
    mgr.is_enabled().map_err(|e| e.to_string())
}

#[tauri::command]
pub fn get_discovered_peers(state: State<'_, AppState>) -> Vec<DiscoveredPeer> {
    state.discovery.list_peers()
}

#[tauri::command]
pub fn trigger_discovery_scan(app: AppHandle, state: State<'_, AppState>) {
    state.daemon.refresh_local_ips(&app);
    state.discovery.trigger_scan();
}

#[tauri::command]
pub fn refresh_local_ips(app: AppHandle, state: State<'_, AppState>) -> Vec<String> {
    state.daemon.refresh_local_ips(&app)
}

#[tauri::command]
pub fn probe_peer_ip(state: State<'_, AppState>, ip: String) -> Result<(), String> {
    let parsed: IpAddr = ip
        .trim()
        .parse()
        .map_err(|_| format!("Invalid IP address: '{}'", ip.trim()))?;
    state.discovery.probe_ip(parsed)
}

#[tauri::command]
pub fn configure_windows_firewall(state: State<'_, AppState>) -> Result<String, String> {
    #[cfg(target_os = "windows")]
    {
        let kvm_port = state.daemon.snapshot().listen_port;
        let settings = state.settings.read().clone();
        let disc_port = settings.discovery_port;
        let cb_port = settings.clipboard_port;

        let ps_cmds = format!(
            "netsh advfirewall firewall delete rule name='BorderControl KVM' 2>$null; \
             netsh advfirewall firewall delete rule name='BorderControl Discovery' 2>$null; \
             netsh advfirewall firewall delete rule name='BorderControl Clipboard' 2>$null; \
             netsh advfirewall firewall add rule name='BorderControl KVM' dir=in action=allow protocol=UDP localport={kvm_port} profile=private,domain; \
             netsh advfirewall firewall add rule name='BorderControl Discovery' dir=in action=allow protocol=UDP localport={disc_port} profile=private,domain; \
             netsh advfirewall firewall add rule name='BorderControl Clipboard' dir=in action=allow protocol=TCP localport={cb_port} profile=private,domain"
        );

        let status = std::process::Command::new("powershell")
            .args([
                "-NoProfile",
                "-Command",
                &format!(
                    "Start-Process powershell -Verb RunAs -WindowStyle Hidden -Wait -ArgumentList '-NoProfile -Command \"{}\"'",
                    ps_cmds
                ),
            ])
            .status()
            .map_err(|e| format!("Failed to launch Windows Firewall elevation: {e}"))?;

        if status.success() {
            log::info!(
                "configured Windows Defender Firewall rules (UDP {kvm_port}, UDP {disc_port}, TCP {cb_port})"
            );
            Ok(format!(
                "Opened UDP {kvm_port}, UDP {disc_port}, and TCP {cb_port} in Windows Firewall"
            ))
        } else {
            Err("Firewall elevation was cancelled or failed".to_string())
        }
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = state;
        Err("Automatic Windows Firewall setup is only available on Windows".to_string())
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct RdpShadowStatus {
    pub supported: bool,
    pub rdp_enabled: bool,
    pub remote_rpc_enabled: bool,
    pub shadow_mode: Option<u8>,
    pub summary: String,
}

#[cfg(target_os = "windows")]
fn read_windows_reg_dword(key: &str, value_name: &str) -> Option<u32> {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;

    let out = std::process::Command::new("reg")
        .args(["query", key, "/v", value_name])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .ok()?;
    if !out.status.success() {
        return None;
    }
    let text = String::from_utf8_lossy(&out.stdout);
    for line in text.lines() {
        let trimmed = line.trim();
        if trimmed.to_lowercase().starts_with(&value_name.to_lowercase()) {
            let last = trimmed.split_whitespace().last()?;
            if let Some(hex) = last.strip_prefix("0x").or_else(|| last.strip_prefix("0X")) {
                return u32::from_str_radix(hex, 16).ok();
            }
            return last.parse::<u32>().ok();
        }
    }
    None
}

#[tauri::command]
pub fn get_windows_rdp_shadow_status() -> RdpShadowStatus {
    #[cfg(target_os = "windows")]
    {
        let deny = read_windows_reg_dword(
            r"HKLM\SYSTEM\CurrentControlSet\Control\Terminal Server",
            "fDenyTSConnections",
        );
        let rpc = read_windows_reg_dword(
            r"HKLM\SYSTEM\CurrentControlSet\Control\Terminal Server",
            "AllowRemoteRPC",
        );
        let shadow = read_windows_reg_dword(
            r"HKLM\SOFTWARE\Policies\Microsoft\Windows NT\Terminal Services",
            "Shadow",
        )
        .and_then(|v| u8::try_from(v).ok());

        let rdp_enabled = deny == Some(0);
        let remote_rpc_enabled = rpc == Some(1);
        let mode_text = match shadow {
            Some(1) => "Full Control (User Consent)",
            Some(2) => "Full Control (No Prompt)",
            Some(3) => "View-Only (User Consent)",
            Some(4) => "View-Only (No Prompt)",
            Some(0) => "Disabled",
            _ => "Not Configured",
        };
        let summary = if rdp_enabled && remote_rpc_enabled && matches!(shadow, Some(1..=4)) {
            format!("Ready · {mode_text}")
        } else if !rdp_enabled {
            format!("RDP Off · Shadow Policy: {mode_text}")
        } else {
            format!("Partial · Shadow Policy: {mode_text}")
        };

        RdpShadowStatus {
            supported: true,
            rdp_enabled,
            remote_rpc_enabled,
            shadow_mode: shadow,
            summary,
        }
    }
    #[cfg(not(target_os = "windows"))]
    {
        RdpShadowStatus {
            supported: false,
            rdp_enabled: false,
            remote_rpc_enabled: false,
            shadow_mode: None,
            summary: "Windows-only host setting".to_string(),
        }
    }
}

#[tauri::command]
pub fn configure_windows_rdp_shadowing(mode: u8) -> Result<String, String> {
    if !(1..=4).contains(&mode) {
        return Err("Invalid shadow mode (use 1=Control+Prompt, 2=Control No-Prompt, 3=View+Prompt, 4=View No-Prompt)".to_string());
    }

    #[cfg(target_os = "windows")]
    {
        let ps_cmds = format!(
            "Set-ItemProperty -Path 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Terminal Server' -Name fDenyTSConnections -Type DWord -Value 0; \
             Set-ItemProperty -Path 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Terminal Server' -Name AllowRemoteRPC -Type DWord -Value 1; \
             New-Item -Path 'HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows NT\\Terminal Services' -Force | Out-Null; \
             Set-ItemProperty -Path 'HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows NT\\Terminal Services' -Name Shadow -Type DWord -Value {mode}; \
             Set-Service -Name TermService -StartupType Automatic -ErrorAction SilentlyContinue; \
             Start-Service -Name TermService -ErrorAction SilentlyContinue; \
             Enable-NetFirewallRule -DisplayGroup 'Remote Desktop' -ErrorAction SilentlyContinue; \
             Enable-NetFirewallRule -DisplayGroup 'File and Printer Sharing' -ErrorAction SilentlyContinue"
        );

        let status = std::process::Command::new("powershell")
            .args([
                "-NoProfile",
                "-Command",
                &format!(
                    "Start-Process powershell -Verb RunAs -WindowStyle Hidden -Wait -ArgumentList '-NoProfile -Command \"{}\"'",
                    ps_cmds
                ),
            ])
            .status()
            .map_err(|e| format!("Failed to launch Windows RDP Shadow elevation: {e}"))?;

        if status.success() {
            let label = match mode {
                1 => "Full Control with User Consent",
                2 => "Full Control without Consent Prompt",
                3 => "View-Only with User Consent",
                _ => "View-Only without Consent Prompt",
            };
            log::info!("configured Windows RDP Session Shadowing (mode={mode}: {label})");
            Ok(format!(
                "Enabled Windows RDP Session Shadowing ({label}) + Remote RPC & Firewall rules"
            ))
        } else {
            Err("Windows RDP Shadowing elevation was cancelled or failed".to_string())
        }
    }
    #[cfg(not(target_os = "windows"))]
    {
        Err("Windows RDP Session Shadowing configuration is only available on Windows".to_string())
    }
}

#[tauri::command]
pub fn open_macos_accessibility_settings() -> Result<(), String> {
    platform_setup::open_macos_accessibility_settings()
}

#[tauri::command]
pub fn prompt_macos_accessibility(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<bool, String> {
    let trusted = platform_setup::prompt_macos_accessibility()?;
    let needs_relaunch = trusted && state.daemon.snapshot().emulation_status != "enabled";
    state
        .daemon
        .update_macos_accessibility(&app, trusted, needs_relaunch);
    if trusted {
        let _ = state.daemon.send(FrontendRequest::EnableEmulation);
        let _ = state.daemon.send(FrontendRequest::EnableCapture);
    }
    Ok(trusted)
}

#[tauri::command]
pub fn relaunch_app(app: AppHandle, state: State<'_, AppState>) -> Result<(), String> {
    log::info!("scheduling clean BorderControl relaunch");
    platform_setup::schedule_relaunch()?;
    state.shutdown.cancel();
    app.exit(0);
    Ok(())
}

#[tauri::command]
pub fn relaunch_as_admin(app: AppHandle, state: State<'_, AppState>) -> Result<(), String> {
    log::info!("requesting Windows UAC elevation to relaunch as Administrator");
    platform_setup::relaunch_as_administrator()?;
    state.shutdown.cancel();
    app.exit(0);
    Ok(())
}

#[tauri::command]
pub fn get_clipboard_history(state: State<'_, AppState>) -> Vec<ClipboardEntry> {
    state.clipboard.history()
}

#[tauri::command]
pub async fn push_clipboard_now(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<usize, String> {
    state.clipboard.push_current_now(&app).await
}

#[tauri::command]
pub fn copy_history_item(state: State<'_, AppState>, text: String) -> Result<(), String> {
    state.clipboard.copy_to_local_clipboard(&text)
}

#[tauri::command]
pub fn get_logs() -> Vec<LogEntry> {
    log_buffer::get_entries()
}

#[tauri::command]
pub fn clear_logs() {
    log_buffer::clear_entries();
}

// ---------------------------------------------------------------------------
// BorderControl v2.0 — UniFi OS Topology, Advanced LAN Scanner & Launchers
// ---------------------------------------------------------------------------

#[derive(Debug, Deserialize)]
pub struct SaveNetworkDevicePayload {
    pub id: Option<String>,
    pub ip: String,
    pub mac: Option<String>,
    pub hostname: String,
    pub vendor: Option<String>,
    pub category: DeviceCategory,
    pub parent_id: Option<String>,
    pub uplink_port: Option<String>,
    pub model: Option<String>,
    pub notes: Option<String>,
    pub scan_ports_now: Option<bool>,
}

#[tauri::command]
pub fn get_network_topology(state: State<'_, AppState>) -> NetworkTopologyState {
    state.inventory.state()
}

#[tauri::command]
pub fn start_lan_scan(
    app: AppHandle,
    state: State<'_, AppState>,
    cidr: String,
) -> Result<(), String> {
    let wan_timeout_ms = state.settings.read().wan_scan_timeout_ms;
    Arc::clone(&state.inventory).start_lan_scan(app, cidr, wan_timeout_ms)
}

#[tauri::command]
pub fn cancel_lan_scan(app: AppHandle, state: State<'_, AppState>) {
    state.inventory.cancel_scan(&app);
}

#[tauri::command]
pub async fn rescan_network_device(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
) -> Result<NetworkDevice, String> {
    state.inventory.rescan_single_device(&app, &id).await
}

#[tauri::command]
pub async fn save_network_device(
    app: AppHandle,
    state: State<'_, AppState>,
    payload: SaveNetworkDevicePayload,
) -> Result<NetworkDevice, String> {
    let ip_trimmed = payload.ip.trim().to_string();
    if ip_trimmed.is_empty() {
        return Err("IP address is required".to_string());
    }
    let parsed_ip: Ipv4Addr = ip_trimmed
        .parse()
        .map_err(|_| format!("Invalid IPv4 address '{ip_trimmed}'"))?;

    let is_wan = !is_private_or_local_ipv4(parsed_ip);
    let subnet_label = Some(if is_wan {
        "WAN / Public".to_string()
    } else {
        ipv4_subnet_label(parsed_ip)
    });
    let probe_timeout = if is_wan {
        Duration::from_millis(state.settings.read().wan_scan_timeout_ms.clamp(350, 3000))
    } else {
        Duration::from_millis(380)
    };

    let (open_ports, rtt) = if payload.scan_ports_now.unwrap_or(true) {
        scan_host_ports(parsed_ip, probe_timeout).await
    } else {
        (Vec::new(), None)
    };

    let mac = payload
        .mac
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| s.to_lowercase());
    let id = payload
        .id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(String::from)
        .unwrap_or_else(|| make_device_id(mac.as_deref(), &ip_trimmed));

    let dev = NetworkDevice {
        id,
        ip: ip_trimmed,
        mac,
        hostname: payload.hostname.trim().to_string(),
        vendor: payload
            .vendor
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty()),
        category: payload.category,
        status: if !open_ports.is_empty() || rtt.is_some() || !payload.scan_ports_now.unwrap_or(true)
        {
            "online".to_string()
        } else {
            "offline".to_string()
        },
        latency_ms: rtt,
        open_ports,
        parent_id: payload
            .parent_id
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty()),
        uplink_port: payload
            .uplink_port
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty()),
        source: "manual".to_string(),
        model: payload
            .model
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty()),
        notes: payload
            .notes
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty()),
        is_unifi_managed: false,
        is_local_host: false,
        has_kvm: false,
        subnet: subnet_label,
        is_wan,
        last_seen_iso: chrono::Utc::now().to_rfc3339(),
    };

    Ok(state.inventory.upsert_device(&app, dev))
}

#[tauri::command]
pub fn delete_network_device(app: AppHandle, state: State<'_, AppState>, id: String) {
    state.inventory.remove_device(&app, &id);
}

#[tauri::command]
pub fn clear_scanned_devices(app: AppHandle, state: State<'_, AppState>) {
    state.inventory.clear_scanned_devices(&app);
}

#[tauri::command]
pub async fn sync_unifi_os(
    app: AppHandle,
    state: State<'_, AppState>,
    config: UnifiConnectConfig,
) -> Result<String, String> {
    log::info!("syncing topology from UniFi OS Server at {}", config.url);
    match unifi::sync_unifi_topology(&config).await {
        Ok(res) => {
            let summary = format!(
                "Synced {} UniFi network device(s) & {} client(s) from {}",
                res.device_count, res.client_count, res.controller_name
            );
            state.inventory.set_unifi_status(
                true,
                Some(res.controller_name),
                Some(chrono::Utc::now().format("%H:%M:%S").to_string()),
                None,
            );
            state.inventory.merge_unifi_devices(&app, res.devices);
            log::info!("{summary}");
            Ok(summary)
        }
        Err(err) => {
            log::warn!("UniFi OS sync failed: {err}");
            state
                .inventory
                .set_unifi_status(false, None, None, Some(err.clone()));
            state.inventory.emit(&app);
            Err(err)
        }
    }
}

#[tauri::command]
pub fn launch_device_action(
    state: State<'_, AppState>,
    action: String,
    ip: String,
    port: Option<u16>,
    username: Option<String>,
) -> Result<String, String> {
    let settings = state.settings.read().clone();
    launcher::launch_action(&action, &ip, port, username.as_deref(), &settings)
}
