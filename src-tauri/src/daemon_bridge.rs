use crate::clipboard_sync::ClipboardSyncService;
use crate::discovery::DiscoveryService;
use crate::settings::AppSettings;
use bordercontrol_core::config::Config;
use bordercontrol_core::service::Service;
use futures::StreamExt;
use lan_mouse_ipc::{
    ClientConfig, ClientHandle, ClientState, DEFAULT_PORT, FrontendEvent, FrontendRequest,
    Position, Status, connect_async, is_service_running,
};
use parking_lot::RwLock;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::net::{IpAddr, SocketAddr};
use std::sync::Arc;
use std::time::Duration;
use tauri::{AppHandle, Emitter};
use tokio::sync::mpsc;
use tokio::task::LocalSet;
use tokio_util::sync::CancellationToken;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ClientView {
    pub handle: ClientHandle,
    pub hostname: Option<String>,
    pub fix_ips: Vec<String>,
    pub dns_ips: Vec<String>,
    pub ips: Vec<String>,
    pub port: u16,
    pub pos: String,
    pub active: bool,
    pub alive: bool,
    pub resolving: bool,
    pub has_pressed_keys: bool,
    pub active_addr: Option<String>,
    pub enter_hook: Option<String>,
    pub leave_hook: Option<String>,
    pub peer_commit: Option<String>,
}

impl ClientView {
    fn from_ipc(handle: ClientHandle, config: ClientConfig, state: ClientState) -> Self {
        let mut ips: Vec<String> = state.ips.iter().map(|ip| ip.to_string()).collect();
        ips.sort();
        Self {
            handle,
            hostname: config.hostname,
            fix_ips: config.fix_ips.iter().map(|ip| ip.to_string()).collect(),
            dns_ips: state.dns_ips.iter().map(|ip| ip.to_string()).collect(),
            ips,
            port: config.port,
            pos: config.pos.to_string(),
            active: state.active,
            alive: state.alive,
            resolving: state.resolving,
            has_pressed_keys: state.has_pressed_keys,
            active_addr: state.active_addr.map(|a| a.to_string()),
            enter_hook: config.cmd,
            leave_hook: config.leave_cmd,
            peer_commit: state
                .peer_commit
                .map(|b| String::from_utf8_lossy(&b).to_string()),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct IncomingDevice {
    pub addr: String,
    pub fingerprint: String,
    pub pos: Option<String>,
    pub entered: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppSnapshot {
    pub version: String,
    pub daemon_connected: bool,
    pub daemon_error: Option<String>,
    pub local_hostname: String,
    pub local_ips: Vec<String>,
    pub os_name: String,
    pub config_dir: String,
    pub listen_port: u16,
    pub port_error: Option<String>,
    pub fingerprint: String,
    pub capture_status: String,
    pub capture_backend: Option<String>,
    pub emulation_status: String,
    pub emulation_backend: Option<String>,
    pub macos_accessibility_trusted: Option<bool>,
    pub macos_needs_relaunch: bool,
    pub is_elevated: bool,
    pub capture_locked: bool,
    pub active_client: Option<ClientHandle>,
    pub release_bind: Vec<String>,
    pub clients: Vec<ClientView>,
    pub authorized_keys: HashMap<String, String>,
    pub incoming_devices: Vec<IncomingDevice>,
    pub pending_attempts: Vec<String>,
    pub last_error: Option<String>,
}

impl AppSnapshot {
    pub fn initial(hostname: String, local_ips: Vec<String>) -> Self {
        let config_dir = bordercontrol_core::config::default_path()
            .map(|p| p.display().to_string())
            .unwrap_or_default();
        Self {
            version: env!("CARGO_PKG_VERSION").to_string(),
            daemon_connected: false,
            daemon_error: None,
            local_hostname: hostname,
            local_ips,
            os_name: current_os_label(),
            config_dir,
            listen_port: DEFAULT_PORT,
            port_error: None,
            fingerprint: String::new(),
            capture_status: "disabled".to_string(),
            capture_backend: None,
            emulation_status: "disabled".to_string(),
            emulation_backend: None,
            macos_accessibility_trusted: crate::platform_setup::macos_accessibility_trusted(),
            macos_needs_relaunch: false,
            is_elevated: crate::platform_setup::is_process_elevated(),
            capture_locked: false,
            active_client: None,
            release_bind: vec![
                "KeyLeftCtrl".into(),
                "KeyLeftShift".into(),
                "KeyLeftMeta".into(),
                "KeyLeftAlt".into(),
            ],
            clients: Vec::new(),
            authorized_keys: HashMap::new(),
            incoming_devices: Vec::new(),
            pending_attempts: Vec::new(),
            last_error: None,
        }
    }
}

pub struct DaemonBridge {
    snapshot: Arc<RwLock<AppSnapshot>>,
    req_tx: mpsc::UnboundedSender<FrontendRequest>,
    req_rx_slot: parking_lot::Mutex<Option<mpsc::UnboundedReceiver<FrontendRequest>>>,
    shutdown: CancellationToken,
    discovery: Arc<DiscoveryService>,
    clipboard: Arc<ClipboardSyncService>,
    settings: Arc<RwLock<AppSettings>>,
}

impl DaemonBridge {
    pub fn new(
        hostname: String,
        local_ips: Vec<String>,
        discovery: Arc<DiscoveryService>,
        clipboard: Arc<ClipboardSyncService>,
        settings: Arc<RwLock<AppSettings>>,
        shutdown: CancellationToken,
    ) -> Arc<Self> {
        let (req_tx, req_rx) = mpsc::unbounded_channel();
        Arc::new(Self {
            snapshot: Arc::new(RwLock::new(AppSnapshot::initial(hostname, local_ips))),
            req_tx,
            req_rx_slot: parking_lot::Mutex::new(Some(req_rx)),
            shutdown,
            discovery,
            clipboard,
            settings,
        })
    }

    pub fn snapshot(&self) -> AppSnapshot {
        self.snapshot.read().clone()
    }

    pub fn send(&self, req: FrontendRequest) -> Result<(), String> {
        self.req_tx
            .send(req)
            .map_err(|_| "Daemon IPC channel is not connected".to_string())
    }

    pub fn dismiss_attempt(&self, app: &AppHandle, fingerprint: &str) {
        let fp_lower = fingerprint.to_lowercase();
        self.snapshot
            .write()
            .pending_attempts
            .retain(|f| f.to_lowercase() != fp_lower);
        self.emit_state(app);
    }

    pub fn update_local_hostname(&self, app: &AppHandle, hostname: String) {
        self.snapshot.write().local_hostname = hostname.clone();
        self.discovery.update_local_info(|info| {
            info.hostname = hostname.clone();
        });
        let fp = self.snapshot.read().fingerprint.clone();
        self.clipboard.set_local_identity(fp, hostname);
        self.emit_state(app);
    }

    pub fn start(self: Arc<Self>, app: AppHandle) {
        // 1) Spawn embedded bordercontrol-core service unless a daemon is already running
        if is_service_running() {
            log::info!("existing LanMouse/BorderControl daemon detected; attaching over IPC");
        } else {
            let daemon_shutdown = self.shutdown.clone();
            let snap_err = Arc::clone(&self.snapshot);
            let app_err = app.clone();
            std::thread::Builder::new()
                .name("bordercontrol-daemon".to_string())
                .spawn(move || {
                    let rt = match tokio::runtime::Builder::new_current_thread()
                        .enable_io()
                        .enable_time()
                        .build()
                    {
                        Ok(rt) => rt,
                        Err(e) => {
                            log::error!("failed to build daemon Tokio runtime: {e}");
                            snap_err.write().daemon_error = Some(e.to_string());
                            let _ = app_err.emit("bordercontrol://state", snap_err.read().clone());
                            return;
                        }
                    };
                    let local = LocalSet::new();
                    let res = rt.block_on(local.run_until(async move {
                        let config = Config::new_headless().map_err(|e| e.to_string())?;
                        let mut service = Service::new(config).await.map_err(|e| e.to_string())?;
                        log::info!("embedded BorderControl KVM daemon started");
                        service
                            .run_with_shutdown(daemon_shutdown)
                            .await
                            .map_err(|e| e.to_string())
                    }));
                    if let Err(e) = res {
                        log::error!("embedded KVM daemon exited with error: {e}");
                        snap_err.write().daemon_error = Some(e);
                        let _ = app_err.emit("bordercontrol://state", snap_err.read().clone());
                    }
                })
                .expect("failed to spawn daemon thread");
        }

        // 2) Async IPC bridge loop (auto-reconnects if daemon restarts)
        let mut req_rx = self
            .req_rx_slot
            .lock()
            .take()
            .expect("DaemonBridge::start called twice");

        tauri::async_runtime::spawn(async move {
            loop {
                if self.shutdown.is_cancelled() {
                    break;
                }
                match connect_async(Some(Duration::from_millis(800))).await {
                    Ok((mut rx, mut tx)) => {
                        log::info!("connected to BorderControl KVM daemon IPC");
                        {
                            let mut snap = self.snapshot.write();
                            snap.daemon_connected = true;
                            snap.daemon_error = None;
                        }
                        self.emit_state(&app);

                        // Inform daemon there is no Wayland/X11 portal parent window handle yet, then sync
                        let _ = tx.request(FrontendRequest::WindowIdentifier(None)).await;
                        let _ = tx.request(FrontendRequest::Sync).await;

                        loop {
                            tokio::select! {
                                _ = self.shutdown.cancelled() => {
                                    return;
                                }
                                maybe_req = req_rx.recv() => {
                                    let Some(req) = maybe_req else { return; };
                                    if let Err(e) = tx.request(req).await {
                                        log::warn!("failed to send IPC request: {e}");
                                        break;
                                    }
                                }
                                maybe_ev = rx.next() => {
                                    match maybe_ev {
                                        Some(Ok(ev)) => {
                                            self.apply_event(&app, ev);
                                        }
                                        Some(Err(e)) => {
                                            log::warn!("IPC event stream error: {e}");
                                            break;
                                        }
                                        None => {
                                            log::warn!("daemon IPC connection closed");
                                            break;
                                        }
                                    }
                                }
                            }
                        }

                        self.snapshot.write().daemon_connected = false;
                        self.emit_state(&app);
                    }
                    Err(_) => {
                        tokio::select! {
                            _ = self.shutdown.cancelled() => break,
                            _ = tokio::time::sleep(Duration::from_millis(350)) => {}
                        }
                    }
                }
            }
        });
    }

    fn apply_event(&self, app: &AppHandle, event: FrontendEvent) {
        let mut sync_peers = false;
        {
            let mut snap = self.snapshot.write();
            match event {
                FrontendEvent::Enumerate(list) => {
                    snap.clients = list
                        .into_iter()
                        .map(|(h, c, s)| ClientView::from_ipc(h, c, s))
                        .collect();
                    snap.clients.sort_by_key(|c| c.handle);
                    sync_peers = true;
                }
                FrontendEvent::Created(handle, cfg, state) => {
                    let view = ClientView::from_ipc(handle, cfg, state);
                    if let Some(existing) = snap.clients.iter_mut().find(|c| c.handle == handle) {
                        *existing = view;
                    } else {
                        snap.clients.push(view);
                        snap.clients.sort_by_key(|c| c.handle);
                    }
                    sync_peers = true;
                }
                FrontendEvent::State(handle, cfg, state) => {
                    let view = ClientView::from_ipc(handle, cfg, state);
                    if let Some(existing) = snap.clients.iter_mut().find(|c| c.handle == handle) {
                        *existing = view;
                    } else {
                        snap.clients.push(view);
                        snap.clients.sort_by_key(|c| c.handle);
                    }
                    sync_peers = true;
                }
                FrontendEvent::Deleted(handle) | FrontendEvent::NoSuchClient(handle) => {
                    snap.clients.retain(|c| c.handle != handle);
                    if snap.active_client == Some(handle) {
                        snap.active_client = None;
                    }
                    sync_peers = true;
                }
                FrontendEvent::PortChanged(port, err) => {
                    snap.listen_port = port;
                    snap.port_error = err;
                    self.discovery.update_local_info(|info| {
                        info.kvm_port = port;
                    });
                }
                FrontendEvent::Error(msg) => {
                    log::error!("daemon error: {msg}");
                    snap.last_error = Some(msg);
                }
                FrontendEvent::CaptureStatus(status) => {
                    snap.capture_status = status_label(status).to_string();
                }
                FrontendEvent::EmulationStatus(status) => {
                    snap.emulation_status = status_label(status).to_string();
                }
                FrontendEvent::AuthorizedUpdated(keys) => {
                    snap.authorized_keys = keys.clone();
                    // Remove any pending attempts that are now authorized
                    snap.pending_attempts
                        .retain(|fp| !keys.contains_key(&fp.to_lowercase()));
                    self.clipboard.set_authorized_keys(keys);
                }
                FrontendEvent::PublicKeyFingerprint(fp) => {
                    snap.fingerprint = fp.clone();
                    let host = effective_hostname(&self.settings.read(), &snap.local_hostname);
                    self.discovery.update_local_info(|info| {
                        info.fingerprint = fp.clone();
                        info.hostname = host.clone();
                    });
                    self.clipboard.set_local_identity(fp, host);
                }
                FrontendEvent::DeviceConnected { addr, fingerprint } => {
                    let addr_s = addr.to_string();
                    if let Some(dev) = snap.incoming_devices.iter_mut().find(|d| d.addr == addr_s) {
                        dev.fingerprint = fingerprint;
                    } else {
                        snap.incoming_devices.push(IncomingDevice {
                            addr: addr_s,
                            fingerprint,
                            pos: None,
                            entered: false,
                        });
                    }
                }
                FrontendEvent::DeviceEntered {
                    fingerprint,
                    addr,
                    pos,
                } => {
                    let addr_s = addr.to_string();
                    if let Some(dev) = snap.incoming_devices.iter_mut().find(|d| d.addr == addr_s) {
                        dev.fingerprint = fingerprint;
                        dev.pos = Some(pos.to_string());
                        dev.entered = true;
                    } else {
                        snap.incoming_devices.push(IncomingDevice {
                            addr: addr_s,
                            fingerprint,
                            pos: Some(pos.to_string()),
                            entered: true,
                        });
                    }
                }
                FrontendEvent::IncomingDisconnected(addr) => {
                    let addr_s = addr.to_string();
                    snap.incoming_devices.retain(|d| d.addr != addr_s);
                }
                FrontendEvent::ConnectionAttempt { fingerprint } => {
                    let fp_lower = fingerprint.to_lowercase();
                    if !snap.authorized_keys.contains_key(&fp_lower)
                        && !snap
                            .pending_attempts
                            .iter()
                            .any(|f| f.to_lowercase() == fp_lower)
                    {
                        snap.pending_attempts.push(fingerprint);
                    }
                }
                FrontendEvent::ActiveClientChanged(active) => {
                    snap.active_client = active;
                }
                FrontendEvent::CaptureLocked(locked) => {
                    snap.capture_locked = locked;
                }
                FrontendEvent::ReleaseBindChanged(keys) => {
                    snap.release_bind = keys;
                }
                FrontendEvent::CaptureBackend(backend) => {
                    snap.capture_backend = backend;
                }
                FrontendEvent::EmulationBackend(backend) => {
                    snap.emulation_backend = backend;
                }
            }
        }

        if sync_peers {
            self.sync_peer_targets();
        }
        self.emit_state(app);
    }

    pub fn update_macos_accessibility(
        &self,
        app: &AppHandle,
        trusted: bool,
        needs_relaunch: bool,
    ) {
        let changed = {
            let mut snap = self.snapshot.write();
            let prev_t = snap.macos_accessibility_trusted;
            let prev_r = snap.macos_needs_relaunch;
            snap.macos_accessibility_trusted = Some(trusted);
            snap.macos_needs_relaunch = needs_relaunch;
            prev_t != Some(trusted) || prev_r != needs_relaunch
        };
        if changed {
            self.emit_state(app);
        }
    }

    fn sync_peer_targets(&self) {
        let snap = self.snapshot.read();
        let mut target_ips: Vec<IpAddr> = Vec::new();
        for client in &snap.clients {
            if let Some(addr_str) = &client.active_addr {
                if let Ok(sock) = addr_str.parse::<SocketAddr>() {
                    if !target_ips.contains(&sock.ip()) {
                        target_ips.push(sock.ip());
                    }
                }
            }
            for ip_str in client.fix_ips.iter().chain(client.ips.iter()) {
                if let Ok(ip) = ip_str.parse::<IpAddr>() {
                    if !target_ips.contains(&ip) {
                        target_ips.push(ip);
                    }
                }
            }
        }
        self.discovery.set_extra_ping_targets(target_ips.clone());
        self.clipboard.set_target_ips(target_ips);
    }

    pub fn refresh_local_ips(&self, app: &AppHandle) -> Vec<String> {
        let fresh = detect_local_ips();
        let changed = {
            let mut snap = self.snapshot.write();
            if snap.local_ips != fresh {
                snap.local_ips = fresh.clone();
                true
            } else {
                false
            }
        };
        if changed {
            log::info!("detected local LAN IPs: {fresh:?}");
            self.emit_state(app);
        }
        fresh
    }

    fn emit_state(&self, app: &AppHandle) {
        let _ = app.emit("bordercontrol://state", self.snapshot.read().clone());
    }
}

pub fn parse_position(pos: &str) -> Result<Position, String> {
    pos.to_lowercase()
        .parse::<Position>()
        .map_err(|e| e.to_string())
}

fn status_label(status: Status) -> &'static str {
    match status {
        Status::Enabled => "enabled",
        Status::Disabled => "disabled",
    }
}

pub fn current_os_label() -> String {
    #[cfg(target_os = "windows")]
    {
        "Windows".to_string()
    }
    #[cfg(target_os = "macos")]
    {
        "macOS".to_string()
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        "Linux".to_string()
    }
}

pub fn detect_local_hostname() -> String {
    hostname::get()
        .ok()
        .and_then(|s| s.into_string().ok())
        .unwrap_or_else(|| "BorderControl-Node".to_string())
}

/// Probe the OS routing table via non-sending UDP connect to find the primary active LAN IPv4.
fn probe_primary_ipv4() -> Option<std::net::Ipv4Addr> {
    for target in ["1.1.1.1:80", "8.8.8.8:80", "192.168.1.1:80", "10.0.0.1:80"] {
        if let Ok(sock) = std::net::UdpSocket::bind("0.0.0.0:0") {
            if sock.connect(target).is_ok() {
                if let Ok(SocketAddr::V4(v4)) = sock.local_addr() {
                    let ip = *v4.ip();
                    if is_usable_lan_ipv4(ip) {
                        return Some(ip);
                    }
                }
            }
        }
    }
    None
}

pub fn is_usable_lan_ipv4(ip: std::net::Ipv4Addr) -> bool {
    !ip.is_loopback()
        && !ip.is_link_local() // filters out Windows APIPA 169.254.x.x
        && !ip.is_unspecified()
        && !ip.is_broadcast()
        && !ip.is_multicast()
}

fn lan_ip_priority(ip: std::net::Ipv4Addr, primary: Option<std::net::Ipv4Addr>) -> u8 {
    if Some(ip) == primary {
        return 0;
    }
    let octets = ip.octets();
    // Standard home/office LAN ranges (192.168.x.x and 10.x.x.x) ahead of Docker/WSL 172.16-31.x.x
    if octets[0] == 192 && octets[1] == 168 {
        1
    } else if octets[0] == 10 {
        2
    } else if octets[0] == 172 && (16..=31).contains(&octets[1]) {
        3
    } else if octets[0] == 100 && (64..=127).contains(&octets[1]) {
        // CGNAT / Tailscale
        4
    } else {
        5
    }
}

pub fn detect_local_ipv4s() -> Vec<std::net::Ipv4Addr> {
    let primary = probe_primary_ipv4();
    let mut found: Vec<std::net::Ipv4Addr> = Vec::new();

    if let Some(p) = primary {
        found.push(p);
    }

    if let Ok(ifaces) = local_ip_address::list_afinet_netifas() {
        for (_name, ip) in ifaces {
            if let IpAddr::V4(v4) = ip {
                if is_usable_lan_ipv4(v4) && !found.contains(&v4) {
                    found.push(v4);
                }
            }
        }
    }

    if found.is_empty() {
        if let Ok(IpAddr::V4(v4)) = local_ip_address::local_ip() {
            if is_usable_lan_ipv4(v4) {
                found.push(v4);
            }
        }
    }

    found.sort_by_key(|ip| (lan_ip_priority(*ip, primary), ip.octets()));
    found
}

pub fn detect_local_ips() -> Vec<String> {
    detect_local_ipv4s()
        .into_iter()
        .map(|ip| ip.to_string())
        .collect()
}

pub fn effective_hostname(settings: &AppSettings, detected: &str) -> String {
    settings
        .device_alias
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(detected)
        .to_string()
}
