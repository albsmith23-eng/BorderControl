use crate::clipboard_sync::{ClipboardEntry, ClipboardSyncService};
use crate::daemon_bridge::{AppSnapshot, DaemonBridge, detect_local_hostname, effective_hostname, parse_position};
use crate::discovery::{DiscoveredPeer, DiscoveryService};
use crate::log_buffer::{self, LogEntry};
use crate::settings::AppSettings;
use lan_mouse_ipc::{ClientHandle, FrontendRequest};
use parking_lot::RwLock;
use serde::Deserialize;
use std::net::IpAddr;
use std::sync::Arc;
use tauri::{AppHandle, State};
use tauri_plugin_autostart::ManagerExt;

pub struct AppState {
    pub daemon: Arc<DaemonBridge>,
    pub discovery: Arc<DiscoveryService>,
    pub clipboard: Arc<ClipboardSyncService>,
    pub settings: Arc<RwLock<AppSettings>>,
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
