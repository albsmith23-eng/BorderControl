use crate::daemon_bridge::detect_local_ipv4s;
use chrono::Utc;
use parking_lot::RwLock;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::net::{IpAddr, Ipv4Addr, SocketAddr};
use std::path::PathBuf;
use std::sync::Arc;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter};
use tokio::net::TcpStream;
use tokio::sync::Semaphore;
use tokio_util::sync::CancellationToken;

#[cfg(windows)]
use std::os::windows::process::CommandExt;

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

/// Core ports inspected on every discovered or added network device.
pub const SCAN_PORTS: &[(u16, &str, &str)] = &[
    (22, "tcp", "SSH"),
    (23, "tcp", "Telnet"),
    (80, "tcp", "HTTP"),
    (443, "tcp", "HTTPS"),
    (445, "tcp", "SMB"),
    (515, "tcp", "LPD Print"),
    (631, "tcp", "IPP Print"),
    (3389, "tcp", "RDP"),
    (3629, "tcp", "Epson Projector"),
    (4242, "udp/tcp", "LanMouse KVM"),
    (4243, "tcp", "BorderControl"),
    (4352, "tcp", "PJLink Projector"),
    (5900, "tcp", "VNC"),
    (7000, "tcp", "AirPlay / Display"),
    (8006, "tcp", "Proxmox VE"),
    (8008, "tcp", "Cast / Display"),
    (8080, "tcp", "HTTP-Alt"),
    (8443, "tcp", "HTTPS-Admin"),
    (9090, "tcp", "Web Admin"),
    (9100, "tcp", "JetDirect Print"),
    (41794, "tcp", "Crestron AV"),
];

/// Fast discovery ports probed first to detect whether an IP is alive before full port scan.
const DISCOVERY_FAST_PORTS: &[u16] = &[
    80, 443, 22, 3389, 445, 8006, 9100, 23, 8443, 8080, 5900, 631, 4352, 3629, 8008, 7000, 41794,
];

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum DeviceCategory {
    Router,
    Switch,
    AccessPoint,
    VmHost,
    Vm,
    Server,
    Pc,
    Printer,
    Projector,
    Nas,
    Peripheral,
    Unknown,
}

impl Default for DeviceCategory {
    fn default() -> Self {
        Self::Unknown
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OpenPort {
    pub port: u16,
    pub protocol: String,
    pub service: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct NetworkDevice {
    pub id: String,
    pub ip: String,
    pub mac: Option<String>,
    pub hostname: String,
    pub vendor: Option<String>,
    pub category: DeviceCategory,
    pub status: String, // "online" | "offline"
    pub latency_ms: Option<f64>,
    pub open_ports: Vec<OpenPort>,
    pub parent_id: Option<String>,
    pub uplink_port: Option<String>,
    pub source: String, // "scan" | "unifi" | "manual" | "kvm"
    pub model: Option<String>,
    pub notes: Option<String>,
    pub is_unifi_managed: bool,
    pub is_local_host: bool,
    pub has_kvm: bool,
    pub subnet: Option<String>,
    pub is_wan: bool,
    pub last_seen_iso: String,
}

impl Default for NetworkDevice {
    fn default() -> Self {
        Self {
            id: String::new(),
            ip: String::new(),
            mac: None,
            hostname: String::new(),
            vendor: None,
            category: DeviceCategory::Unknown,
            status: "online".to_string(),
            latency_ms: None,
            open_ports: Vec::new(),
            parent_id: None,
            uplink_port: None,
            source: "manual".to_string(),
            model: None,
            notes: None,
            is_unifi_managed: false,
            is_local_host: false,
            has_kvm: false,
            subnet: None,
            is_wan: false,
            last_seen_iso: Utc::now().to_rfc3339(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ScanProgress {
    pub running: bool,
    pub cidr: String,
    pub scanned: usize,
    pub total: usize,
    pub found: usize,
    pub phase: String,
}

impl Default for ScanProgress {
    fn default() -> Self {
        Self {
            running: false,
            cidr: default_local_cidr(),
            scanned: 0,
            total: 0,
            found: 0,
            phase: "idle".to_string(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NetworkTopologyState {
    pub devices: Vec<NetworkDevice>,
    pub scan: ScanProgress,
    pub gateway_ip: Option<String>,
    pub local_subnets: Vec<String>,
    pub unifi_connected: bool,
    pub unifi_controller_name: Option<String>,
    pub unifi_last_sync: Option<String>,
    pub unifi_error: Option<String>,
}

pub struct NetworkInventory {
    devices: Arc<RwLock<HashMap<String, NetworkDevice>>>,
    scan_progress: Arc<RwLock<ScanProgress>>,
    scan_cancel: Arc<RwLock<Option<CancellationToken>>>,
    gateway_ip: Arc<RwLock<Option<String>>>,
    unifi_status: Arc<RwLock<(bool, Option<String>, Option<String>, Option<String>)>>,
}

impl NetworkInventory {
    pub fn new() -> Arc<Self> {
        let loaded = load_persisted_devices();
        let gw = detect_default_gateway();
        let mut map = HashMap::new();
        for dev in loaded {
            map.insert(dev.id.clone(), dev);
        }

        let inv = Arc::new(Self {
            devices: Arc::new(RwLock::new(map)),
            scan_progress: Arc::new(RwLock::new(ScanProgress::default())),
            scan_cancel: Arc::new(RwLock::new(None)),
            gateway_ip: Arc::new(RwLock::new(gw)),
            unifi_status: Arc::new(RwLock::new((false, None, None, None))),
        });

        inv.ensure_local_host_present();
        inv
    }

    pub fn state(&self) -> NetworkTopologyState {
        let mut list: Vec<NetworkDevice> = self.devices.read().values().cloned().collect();
        list.sort_by(|a, b| {
            let rank = |c: DeviceCategory| match c {
                DeviceCategory::Router => 0,
                DeviceCategory::Switch => 1,
                DeviceCategory::AccessPoint => 2,
                DeviceCategory::VmHost => 3,
                DeviceCategory::Server => 4,
                DeviceCategory::Nas => 5,
                DeviceCategory::Vm => 6,
                DeviceCategory::Pc => 7,
                DeviceCategory::Printer => 8,
                DeviceCategory::Projector => 9,
                DeviceCategory::Peripheral => 10,
                DeviceCategory::Unknown => 11,
            };
            rank(a.category)
                .cmp(&rank(b.category))
                .then_with(|| ip_sort_key(&a.ip).cmp(&ip_sort_key(&b.ip)))
        });
        let (unifi_connected, unifi_controller_name, unifi_last_sync, unifi_error) =
            self.unifi_status.read().clone();
        NetworkTopologyState {
            devices: list,
            scan: self.scan_progress.read().clone(),
            gateway_ip: self.gateway_ip.read().clone(),
            local_subnets: detect_local_cidrs(),
            unifi_connected,
            unifi_controller_name,
            unifi_last_sync,
            unifi_error,
        }
    }

    pub fn emit(&self, app: &AppHandle) {
        let _ = app.emit("bordercontrol://topology", self.state());
    }

    pub fn set_unifi_status(
        &self,
        connected: bool,
        name: Option<String>,
        last_sync: Option<String>,
        error: Option<String>,
    ) {
        *self.unifi_status.write() = (connected, name, last_sync, error);
    }

    pub fn ensure_local_host_present(&self) {
        let local_ips = detect_local_ipv4s();
        let Some(primary_ip) = local_ips.first().copied() else {
            return;
        };
        let ip_str = primary_ip.to_string();
        let host = hostname::get()
            .ok()
            .and_then(|s| s.into_string().ok())
            .unwrap_or_else(|| "This-PC".to_string());

        let mut map = self.devices.write();
        if let Some(existing) = map.values_mut().find(|d| d.ip == ip_str) {
            existing.is_local_host = true;
            existing.has_kvm = true;
            existing.status = "online".to_string();
            if existing.hostname.is_empty() || existing.hostname == existing.ip {
                existing.hostname = host;
            }
        } else {
            let id = format!("ip:{ip_str}");
            map.insert(
                id.clone(),
                NetworkDevice {
                    id,
                    ip: ip_str,
                    mac: None,
                    hostname: host,
                    vendor: Some("Local BorderControl Host".to_string()),
                    category: DeviceCategory::Pc,
                    status: "online".to_string(),
                    latency_ms: Some(0.1),
                    open_ports: vec![OpenPort {
                        port: 4242,
                        protocol: "udp".to_string(),
                        service: "BorderControl KVM".to_string(),
                    }],
                    parent_id: None,
                    uplink_port: None,
                    source: "kvm".to_string(),
                    model: Some(crate::daemon_bridge::current_os_label()),
                    notes: Some("This machine".to_string()),
                    is_unifi_managed: false,
                    is_local_host: true,
                    has_kvm: true,
                    subnet: Some(ipv4_subnet_label(primary_ip)),
                    is_wan: false,
                    last_seen_iso: Utc::now().to_rfc3339(),
                },
            );
        }
    }

    pub fn upsert_device(&self, app: &AppHandle, mut dev: NetworkDevice) -> NetworkDevice {
        if dev.id.trim().is_empty() {
            dev.id = make_device_id(dev.mac.as_deref(), &dev.ip);
        }
        if dev.hostname.trim().is_empty() {
            dev.hostname = dev.ip.clone();
        }
        dev.last_seen_iso = Utc::now().to_rfc3339();

        {
            let mut map = self.devices.write();
            // Deduplicate if an existing record has the same IP or MAC under a different key
            let existing_key = map
                .iter()
                .find(|(k, v)| {
                    *k == &dev.id
                        || (!dev.ip.is_empty() && v.ip == dev.ip)
                        || (dev.mac.is_some() && v.mac == dev.mac)
                })
                .map(|(k, _)| k.clone());

            if let Some(old_key) = existing_key {
                if old_key != dev.id {
                    if let Some(old) = map.remove(&old_key) {
                        // Preserve manual notes or scanned ports if incoming record omits them
                        if dev.open_ports.is_empty() {
                            dev.open_ports = old.open_ports;
                        }
                        if dev.notes.is_none() {
                            dev.notes = old.notes;
                        }
                        if dev.mac.is_none() {
                            dev.mac = old.mac;
                        }
                        if dev.vendor.is_none() {
                            dev.vendor = old.vendor;
                        }
                    }
                } else if let Some(old) = map.get(&old_key) {
                    if dev.open_ports.is_empty() && !old.open_ports.is_empty() {
                        dev.open_ports = old.open_ports.clone();
                    }
                    if dev.notes.is_none() {
                        dev.notes = old.notes.clone();
                    }
                    if dev.mac.is_none() {
                        dev.mac = old.mac.clone();
                    }
                    if dev.vendor.is_none() {
                        dev.vendor = old.vendor.clone();
                    }
                }
            }
            map.insert(dev.id.clone(), dev.clone());
        }

        self.infer_topology_links();
        self.persist();
        self.emit(app);
        dev
    }

    pub fn merge_unifi_devices(&self, app: &AppHandle, incoming: Vec<NetworkDevice>) {
        {
            let mut map = self.devices.write();
            for mut dev in incoming {
                let existing_key = map
                    .iter()
                    .find(|(k, v)| {
                        *k == &dev.id
                            || (dev.mac.is_some() && v.mac == dev.mac)
                            || (!dev.ip.is_empty() && v.ip == dev.ip)
                    })
                    .map(|(k, _)| k.clone());

                if let Some(old_key) = existing_key {
                    if let Some(old) = map.remove(&old_key) {
                        if dev.open_ports.is_empty() {
                            dev.open_ports = old.open_ports;
                        }
                        if dev.latency_ms.is_none() {
                            dev.latency_ms = old.latency_ms;
                        }
                        if dev.notes.is_none() {
                            dev.notes = old.notes;
                        }
                        if old.is_local_host {
                            dev.is_local_host = true;
                            dev.has_kvm = true;
                        }
                        if old.has_kvm {
                            dev.has_kvm = true;
                        }
                        // Preserve explicit VM Host / VM / Printer classification if UniFi only saw generic client
                        if dev.category == DeviceCategory::Pc
                            && matches!(
                                old.category,
                                DeviceCategory::VmHost
                                    | DeviceCategory::Vm
                                    | DeviceCategory::Server
                                    | DeviceCategory::Printer
                                    | DeviceCategory::Projector
                                    | DeviceCategory::Nas
                            )
                        {
                            dev.category = old.category;
                        }
                    }
                }
                map.insert(dev.id.clone(), dev);
            }
        }
        self.infer_topology_links();
        self.persist();
        self.emit(app);
    }

    pub fn remove_device(&self, app: &AppHandle, id: &str) {
        self.devices.write().remove(id);
        self.persist();
        self.emit(app);
    }

    pub fn clear_scanned_devices(&self, app: &AppHandle) {
        self.devices
            .write()
            .retain(|_, d| d.source == "manual" || d.is_local_host);
        self.persist();
        self.emit(app);
    }

    pub fn cancel_scan(&self, app: &AppHandle) {
        if let Some(token) = self.scan_cancel.write().take() {
            token.cancel();
        }
        {
            let mut p = self.scan_progress.write();
            p.running = false;
            p.phase = "cancelled".to_string();
        }
        self.emit(app);
    }

    pub async fn rescan_single_device(
        self: &Arc<Self>,
        app: &AppHandle,
        id: &str,
    ) -> Result<NetworkDevice, String> {
        let existing = self
            .devices
            .read()
            .get(id)
            .cloned()
            .ok_or_else(|| "Device not found".to_string())?;

        let ip: Ipv4Addr = existing
            .ip
            .parse()
            .map_err(|_| format!("Invalid IPv4 address '{}'", existing.ip))?;

        let is_wan = !is_private_or_local_ipv4(ip);
        let timeout = if is_wan {
            Duration::from_millis(800)
        } else {
            Duration::from_millis(450)
        };
        let (ports, rtt) = scan_host_ports(ip, timeout).await;
        let arp_table = if is_wan {
            HashMap::new()
        } else {
            read_os_arp_table()
        };
        let mac = existing
            .mac
            .clone()
            .or_else(|| arp_table.get(&existing.ip).cloned());
        let vendor = existing
            .vendor
            .clone()
            .or_else(|| mac.as_deref().and_then(lookup_oui_vendor).map(String::from));

        let mut updated = existing.clone();
        updated.open_ports = ports;
        updated.mac = mac;
        updated.vendor = vendor;
        updated.latency_ms = rtt;
        updated.is_wan = is_wan;
        if updated.subnet.is_none() {
            updated.subnet = Some(if is_wan {
                "WAN / Public".to_string()
            } else {
                ipv4_subnet_label(ip)
            });
        }
        updated.status = if !updated.open_ports.is_empty() || rtt.is_some() {
            "online".to_string()
        } else {
            "offline".to_string()
        };
        if updated.category == DeviceCategory::Unknown {
            let gw = self.gateway_ip.read().clone();
            updated.category = classify_device(
                &updated.ip,
                &updated.hostname,
                updated.vendor.as_deref(),
                &updated.open_ports,
                gw.as_deref(),
            );
        }
        updated.last_seen_iso = Utc::now().to_rfc3339();

        Ok(self.upsert_device(app, updated))
    }

    pub fn start_lan_scan(
        self: Arc<Self>,
        app: AppHandle,
        target_range: String,
        wan_timeout_ms: u64,
    ) -> Result<(), String> {
        let trimmed = target_range.trim().to_string();
        if trimmed.is_empty() {
            return Err("Scan range cannot be empty".to_string());
        }

        // Validate immediately if purely IP/CIDR/ranges; DNS hostnames resolve asynchronously below
        let has_hostname_token = split_target_tokens(&trimmed)
            .iter()
            .any(|tok| parse_single_ip_token(tok).is_err() && looks_like_hostname(tok));
        let pre_parsed_ips = if has_hostname_token {
            None
        } else {
            let ips = parse_ip_range(&trimmed)?;
            if ips.is_empty() {
                return Err("No valid IPv4 addresses in scan range".to_string());
            }
            Some(ips)
        };

        // Cancel any previous scan cleanly
        if let Some(prev) = self.scan_cancel.write().take() {
            prev.cancel();
        }

        let cancel = CancellationToken::new();
        *self.scan_cancel.write() = Some(cancel.clone());

        let gw = detect_default_gateway();
        *self.gateway_ip.write() = gw.clone();

        let local_prefixes: std::collections::HashSet<[u8; 3]> = detect_local_ipv4s()
            .into_iter()
            .map(|ip| {
                let o = ip.octets();
                [o[0], o[1], o[2]]
            })
            .collect();
        let wan_fast_timeout = Duration::from_millis(wan_timeout_ms.clamp(350, 3000));
        let wan_port_timeout = Duration::from_millis((wan_timeout_ms + 250).clamp(500, 3500));

        {
            let mut p = self.scan_progress.write();
            p.running = true;
            p.cidr = trimmed.clone();
            p.scanned = 0;
            p.total = pre_parsed_ips.as_ref().map_or(0, Vec::len);
            p.found = 0;
            p.phase = if pre_parsed_ips.is_some() {
                "scanning".to_string()
            } else {
                "resolving".to_string()
            };
        }
        self.emit(&app);

        let inv = Arc::clone(&self);
        tauri::async_runtime::spawn(async move {
            let (ips, resolved_labels) = match pre_parsed_ips {
                Some(list) => (list, HashMap::new()),
                None => match resolve_scan_targets(&trimmed).await {
                    Ok(res) => res,
                    Err(err) => {
                        log::warn!("scan target resolution failed for '{trimmed}': {err}");
                        let mut p = inv.scan_progress.write();
                        p.running = false;
                        p.phase = "error".to_string();
                        drop(p);
                        inv.emit(&app);
                        return;
                    }
                },
            };

            if ips.is_empty() || cancel.is_cancelled() {
                let mut p = inv.scan_progress.write();
                p.running = false;
                p.phase = if cancel.is_cancelled() {
                    "cancelled".to_string()
                } else {
                    "complete".to_string()
                };
                drop(p);
                inv.emit(&app);
                return;
            }

            {
                let mut p = inv.scan_progress.write();
                p.total = ips.len();
                p.phase = "scanning".to_string();
            }
            inv.emit(&app);

            log::info!(
                "starting network scan across {} ({} target host(s), WAN timeout {}ms)",
                trimmed,
                ips.len(),
                wan_fast_timeout.as_millis()
            );

            // Seed with existing ARP table before & after sweep
            let initial_arp = tokio::task::spawn_blocking(read_os_arp_table)
                .await
                .unwrap_or_default();

            let semaphore = Arc::new(Semaphore::new(96));
            let scanned_counter = Arc::new(std::sync::atomic::AtomicUsize::new(0));
            let found_counter = Arc::new(std::sync::atomic::AtomicUsize::new(0));
            let total = ips.len();
            let local_prefixes_arc = Arc::new(local_prefixes);
            let labels_arc = Arc::new(resolved_labels);

            let mut handles = Vec::with_capacity(total);
            for ip in ips {
                let permit_sem = Arc::clone(&semaphore);
                let token = cancel.clone();
                let inv_ref = Arc::clone(&inv);
                let app_ref = app.clone();
                let scanned_ref = Arc::clone(&scanned_counter);
                let found_ref = Arc::clone(&found_counter);
                let arp_mac = initial_arp.get(&ip.to_string()).cloned();
                let gw_clone = gw.clone();
                let prefixes_ref = Arc::clone(&local_prefixes_arc);
                let labels_ref = Arc::clone(&labels_arc);

                let h = tauri::async_runtime::spawn(async move {
                    let _permit = tokio::select! {
                        _ = token.cancelled() => return,
                        p = permit_sem.acquire_owned() => match p {
                            Ok(p) => p,
                            Err(_) => return,
                        }
                    };
                    if token.is_cancelled() {
                        return;
                    }

                    let ip_str = ip.to_string();
                    let o = ip.octets();
                    let is_direct_lan = prefixes_ref.contains(&[o[0], o[1], o[2]]);
                    let is_wan = !is_private_or_local_ipv4(ip);
                    let is_gw = gw_clone.as_deref() == Some(ip_str.as_str());
                    let alive_from_arp = is_direct_lan && arp_mac.is_some();

                    let fast_timeout = if is_direct_lan {
                        Duration::from_millis(240)
                    } else {
                        wan_fast_timeout
                    };
                    let port_timeout = if is_direct_lan {
                        Duration::from_millis(320)
                    } else {
                        wan_port_timeout
                    };

                    // Quick discovery probe on common ports first
                    let fast_hit = probe_any_fast_port(ip, fast_timeout).await;
                    let is_alive = fast_hit.is_some() || alive_from_arp || is_gw;

                    if is_alive && !token.is_cancelled() {
                        let (open_ports, rtt) = scan_host_ports(ip, port_timeout).await;
                        let rtt = rtt.or(fast_hit);

                        if !open_ports.is_empty() || alive_from_arp || is_gw {
                            let effective_mac = if is_direct_lan { arp_mac } else { None };
                            let vendor = effective_mac
                                .as_deref()
                                .and_then(lookup_oui_vendor)
                                .map(String::from);

                            let hostname = labels_ref
                                .get(&ip)
                                .cloned()
                                .or_else(|| {
                                    if is_gw {
                                        Some("Gateway Router".to_string())
                                    } else {
                                        None
                                    }
                                })
                                .unwrap_or_else(|| ip_str.clone());

                            let category = classify_device(
                                &ip_str,
                                &hostname,
                                vendor.as_deref(),
                                &open_ports,
                                gw_clone.as_deref(),
                            );
                            let has_kvm = open_ports.iter().any(|p| p.port == 4242 || p.port == 4243);
                            let id = make_device_id(effective_mac.as_deref(), &ip_str);
                            let subnet = Some(if is_wan {
                                "WAN / Public".to_string()
                            } else {
                                ipv4_subnet_label(ip)
                            });

                            let dev = NetworkDevice {
                                id,
                                ip: ip_str,
                                mac: effective_mac,
                                hostname,
                                vendor,
                                category,
                                status: "online".to_string(),
                                latency_ms: rtt,
                                open_ports,
                                parent_id: None,
                                uplink_port: if !is_direct_lan {
                                    Some(if is_wan {
                                        "WAN".to_string()
                                    } else {
                                        format!("Routed · {}", ipv4_subnet_label(ip))
                                    })
                                } else {
                                    None
                                },
                                source: "scan".to_string(),
                                model: None,
                                notes: None,
                                is_unifi_managed: false,
                                is_local_host: false,
                                has_kvm,
                                subnet,
                                is_wan,
                                last_seen_iso: Utc::now().to_rfc3339(),
                            };

                            inv_ref.merge_scanned_device(dev);
                            let found = found_ref.fetch_add(1, std::sync::atomic::Ordering::Relaxed) + 1;
                            inv_ref.scan_progress.write().found = found;
                        }
                    }

                    let done = scanned_ref.fetch_add(1, std::sync::atomic::Ordering::Relaxed) + 1;
                    if done % 8 == 0 || done == total {
                        inv_ref.scan_progress.write().scanned = done;
                        inv_ref.emit(&app_ref);
                    }
                });
                handles.push(h);
            }

            for h in handles {
                let _ = h.await;
            }

            // Re-read OS ARP table after TCP sweep (the sweep itself populates Windows/Linux/macOS ARP caches!)
            if !cancel.is_cancelled() {
                let post_arp = tokio::task::spawn_blocking(read_os_arp_table)
                    .await
                    .unwrap_or_default();
                inv.enrich_from_arp(&post_arp);
                inv.ensure_local_host_present();
                inv.infer_topology_links();
                inv.persist();
            }

            {
                let mut p = inv.scan_progress.write();
                p.running = false;
                p.scanned = total;
                p.phase = if cancel.is_cancelled() {
                    "cancelled".to_string()
                } else {
                    "complete".to_string()
                };
            }
            log::info!(
                "network scan finished: {} device(s) in inventory",
                inv.devices.read().len()
            );
            inv.emit(&app);
        });

        Ok(())
    }

    fn merge_scanned_device(&self, mut dev: NetworkDevice) {
        let mut map = self.devices.write();
        let existing_key = map
            .iter()
            .find(|(k, v)| {
                *k == &dev.id
                    || v.ip == dev.ip
                    || (dev.mac.is_some() && v.mac == dev.mac)
            })
            .map(|(k, _)| k.clone());

        if let Some(old_key) = existing_key {
            if let Some(old) = map.remove(&old_key) {
                // Keep UniFi parent links, manual names/categories, and notes
                if old.source == "manual" || old.is_unifi_managed {
                    dev.hostname = old.hostname;
                    dev.category = old.category;
                    dev.parent_id = old.parent_id;
                    dev.uplink_port = old.uplink_port;
                    dev.is_unifi_managed = old.is_unifi_managed;
                    dev.model = old.model;
                    dev.source = old.source;
                }
                if dev.mac.is_none() {
                    dev.mac = old.mac;
                }
                if dev.vendor.is_none() {
                    dev.vendor = old.vendor;
                }
                if dev.notes.is_none() {
                    dev.notes = old.notes;
                }
                if old.is_local_host {
                    dev.is_local_host = true;
                    dev.has_kvm = true;
                }
            }
        }
        map.insert(dev.id.clone(), dev);
    }

    fn enrich_from_arp(&self, arp: &HashMap<String, String>) {
        let mut map = self.devices.write();
        for dev in map.values_mut() {
            if dev.mac.is_none() {
                if let Some(mac) = arp.get(&dev.ip) {
                    dev.mac = Some(mac.clone());
                    if dev.vendor.is_none() {
                        dev.vendor = lookup_oui_vendor(mac).map(String::from);
                    }
                    if dev.category == DeviceCategory::Unknown {
                        let gw = self.gateway_ip.read().clone();
                        dev.category = classify_device(
                            &dev.ip,
                            &dev.hostname,
                            dev.vendor.as_deref(),
                            &dev.open_ports,
                            gw.as_deref(),
                        );
                    }
                }
            }
        }
    }

    /// Ensures every non-router device has a clean parent_id so the UniFi-style tree renders coherently.
    fn infer_topology_links(&self) {
        let mut map = self.devices.write();
        let router_id = map
            .values()
            .find(|d| d.category == DeviceCategory::Router)
            .map(|d| d.id.clone());
        let switch_id = map
            .values()
            .find(|d| d.category == DeviceCategory::Switch)
            .map(|d| d.id.clone());
        let vm_host_id = map
            .values()
            .find(|d| d.category == DeviceCategory::VmHost)
            .map(|d| d.id.clone());

        let valid_ids: std::collections::HashSet<String> = map.keys().cloned().collect();

        for dev in map.values_mut() {
            if dev.category == DeviceCategory::Router {
                dev.parent_id = None;
                continue;
            }
            // Keep existing parent_id if it still points to a valid other device
            if let Some(ref pid) = dev.parent_id {
                if pid != &dev.id && valid_ids.contains(pid) {
                    continue;
                }
            }
            dev.parent_id = match dev.category {
                DeviceCategory::Switch | DeviceCategory::AccessPoint => router_id.clone(),
                DeviceCategory::Vm => vm_host_id
                    .clone()
                    .or_else(|| switch_id.clone())
                    .or_else(|| router_id.clone()),
                _ => switch_id.clone().or_else(|| router_id.clone()),
            };
        }
    }

    fn persist(&self) {
        let list: Vec<NetworkDevice> = self.devices.read().values().cloned().collect();
        let path = inventory_path();
        if let Some(parent) = path.parent() {
            let _ = fs::create_dir_all(parent);
        }
        if let Ok(json) = serde_json::to_string_pretty(&list) {
            let _ = fs::write(path, json);
        }
    }
}

fn inventory_path() -> PathBuf {
    bordercontrol_core::config::default_path()
        .unwrap_or_else(|_| PathBuf::from("."))
        .join("inventory.json")
}

fn load_persisted_devices() -> Vec<NetworkDevice> {
    let path = inventory_path();
    fs::read_to_string(path)
        .ok()
        .and_then(|raw| serde_json::from_str::<Vec<NetworkDevice>>(&raw).ok())
        .unwrap_or_default()
}

pub fn make_device_id(mac: Option<&str>, ip: &str) -> String {
    if let Some(m) = mac.map(str::trim).filter(|s| !s.is_empty()) {
        format!("mac:{}", m.to_lowercase())
    } else {
        format!("ip:{}", ip.trim())
    }
}

pub fn default_local_cidr() -> String {
    detect_local_cidrs()
        .into_iter()
        .next()
        .unwrap_or_else(|| "192.168.1.0/24".to_string())
}

/// Detects all active non-link-local IPv4 `/24` subnets across every local network adapter
/// (including Ethernet, Wi-Fi, VLANs, Tailscale/WireGuard, and VPN tunnels).
pub fn detect_local_cidrs() -> Vec<String> {
    let mut cidrs = Vec::new();
    let mut seen = std::collections::HashSet::new();
    for v4 in detect_local_ipv4s() {
        let label = ipv4_subnet_label(v4);
        if seen.insert(label.clone()) {
            cidrs.push(label);
        }
    }
    if cidrs.is_empty() {
        cidrs.push("192.168.1.0/24".to_string());
    }
    cidrs
}

pub fn ipv4_subnet_label(ip: Ipv4Addr) -> String {
    let o = ip.octets();
    format!("{}.{}.{}.0/24", o[0], o[1], o[2])
}

/// Returns true for RFC1918 private LANs, CGNAT (100.64.0.0/10, e.g. Tailscale/VPN), loopback, and link-local.
pub fn is_private_or_local_ipv4(ip: Ipv4Addr) -> bool {
    let o = ip.octets();
    ip.is_private()
        || ip.is_loopback()
        || ip.is_link_local()
        || (o[0] == 100 && (64..=127).contains(&o[1]))
}

const MAX_MULTI_SCAN_HOSTS: usize = 4096;

fn split_target_tokens(input: &str) -> Vec<String> {
    input
        .split(|c: char| c == ',' || c == ';' || c == '\n' || c == '\r')
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(String::from)
        .collect()
}

fn looks_like_hostname(token: &str) -> bool {
    !token.is_empty()
        && !token.contains('/')
        && token.chars().any(|c| c.is_ascii_alphabetic())
        && token
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '-')
}

/// Parses one CIDR (`192.168.1.0/24`), dash range (`192.168.1.1-254` or `10.0.1.10-10.0.1.80`), or single IPv4.
fn parse_single_ip_token(s: &str) -> Result<Vec<Ipv4Addr>, String> {
    let s = s.trim();
    if s.is_empty() {
        return Err("Scan range cannot be empty".to_string());
    }

    // 1) CIDR format: a.b.c.d/prefix
    if let Some((ip_part, prefix_part)) = s.split_once('/') {
        let base: Ipv4Addr = ip_part
            .trim()
            .parse()
            .map_err(|_| format!("Invalid IPv4 base '{ip_part}'"))?;
        let prefix: u32 = prefix_part
            .trim()
            .parse()
            .map_err(|_| format!("Invalid CIDR prefix '/{prefix_part}'"))?;
        if !(20..=32).contains(&prefix) {
            return Err("Please use a CIDR prefix between /20 (4094 hosts) and /32".to_string());
        }
        if prefix == 32 {
            return Ok(vec![base]);
        }
        let mask: u32 = !0u32 << (32 - prefix);
        let network = u32::from(base) & mask;
        let broadcast = network | !mask;
        let mut out = Vec::new();
        for addr in (network + 1)..broadcast {
            out.push(Ipv4Addr::from(addr));
        }
        return Ok(out);
    }

    // 2) Dash range: 192.168.1.1-254 or 192.168.1.10-192.168.1.50
    if let Some((left, right)) = s.split_once('-') {
        let start: Ipv4Addr = left
            .trim()
            .parse()
            .map_err(|_| format!("Invalid start IP '{left}'"))?;
        let end: Ipv4Addr = if let Ok(full_end) = right.trim().parse::<Ipv4Addr>() {
            full_end
        } else if let Ok(last_octet) = right.trim().parse::<u8>() {
            let o = start.octets();
            Ipv4Addr::new(o[0], o[1], o[2], last_octet)
        } else {
            return Err(format!("Invalid end range '{right}'"));
        };
        let s_u = u32::from(start);
        let e_u = u32::from(end);
        if e_u < s_u {
            return Err("End IP must be >= start IP".to_string());
        }
        if (e_u - s_u) as usize >= MAX_MULTI_SCAN_HOSTS {
            return Err(format!(
                "Scan range is capped at {MAX_MULTI_SCAN_HOSTS} hosts per sweep"
            ));
        }
        return Ok((s_u..=e_u).map(Ipv4Addr::from).collect());
    }

    // 3) Single IP
    let single: Ipv4Addr = s
        .parse()
        .map_err(|_| format!("Invalid IP or CIDR range '{s}'"))?;
    Ok(vec![single])
}

/// Parses one or more comma/semicolon/newline-separated CIDRs, dash ranges, or IPv4 addresses
/// across multiple LAN subnets or WAN hosts (deduplicated, capped at 4096 hosts).
pub fn parse_ip_range(input: &str) -> Result<Vec<Ipv4Addr>, String> {
    let tokens = split_target_tokens(input);
    if tokens.is_empty() {
        return Err("Scan range cannot be empty".to_string());
    }
    let mut out = Vec::new();
    let mut seen = std::collections::HashSet::new();
    for tok in tokens {
        let parsed = parse_single_ip_token(&tok)?;
        for ip in parsed {
            if seen.insert(ip) {
                if out.len() >= MAX_MULTI_SCAN_HOSTS {
                    return Err(format!(
                        "Combined multi-subnet scan exceeds limit of {MAX_MULTI_SCAN_HOSTS} hosts"
                    ));
                }
                out.push(ip);
            }
        }
    }
    Ok(out)
}

/// Resolves multi-subnet CIDRs, dash ranges, public WAN IPv4s, and DNS hostnames/FQDNs.
async fn resolve_scan_targets(
    input: &str,
) -> Result<(Vec<Ipv4Addr>, HashMap<Ipv4Addr, String>), String> {
    let tokens = split_target_tokens(input);
    if tokens.is_empty() {
        return Err("Scan range cannot be empty".to_string());
    }
    let mut out = Vec::new();
    let mut seen = std::collections::HashSet::new();
    let mut labels = HashMap::new();

    for tok in tokens {
        if let Ok(parsed) = parse_single_ip_token(&tok) {
            for ip in parsed {
                if seen.insert(ip) {
                    if out.len() >= MAX_MULTI_SCAN_HOSTS {
                        return Err(format!(
                            "Combined multi-subnet scan exceeds limit of {MAX_MULTI_SCAN_HOSTS} hosts"
                        ));
                    }
                    out.push(ip);
                }
            }
        } else if looks_like_hostname(&tok) {
            match tokio::time::timeout(
                Duration::from_secs(3),
                tokio::net::lookup_host((tok.as_str(), 80)),
            )
            .await
            {
                Ok(Ok(addrs)) => {
                    let mut resolved_any = false;
                    for sa in addrs {
                        if let IpAddr::V4(v4) = sa.ip() {
                            resolved_any = true;
                            labels.entry(v4).or_insert_with(|| tok.clone());
                            if seen.insert(v4) && out.len() < MAX_MULTI_SCAN_HOSTS {
                                out.push(v4);
                            }
                        }
                    }
                    if !resolved_any {
                        log::warn!("hostname '{tok}' resolved with no IPv4 records");
                    }
                }
                _ => {
                    log::warn!("could not resolve WAN/LAN scan hostname '{tok}'");
                }
            }
        } else {
            return Err(format!("Invalid scan target '{tok}'"));
        }
    }

    if out.is_empty() {
        return Err("No valid or resolvable IPv4 targets found in scan range".to_string());
    }
    Ok((out, labels))
}

async fn probe_any_fast_port(ip: Ipv4Addr, timeout: Duration) -> Option<f64> {
    let mut futs = futures::stream::FuturesUnordered::new();
    for &port in DISCOVERY_FAST_PORTS {
        futs.push(async move {
            let start = Instant::now();
            let addr = SocketAddr::new(IpAddr::V4(ip), port);
            match tokio::time::timeout(timeout, TcpStream::connect(addr)).await {
                Ok(Ok(_stream)) => {
                    let ms = (start.elapsed().as_secs_f64() * 1000.0 * 100.0).round() / 100.0;
                    Some(ms)
                }
                _ => None,
            }
        });
    }
    use futures::StreamExt;
    while let Some(res) = futs.next().await {
        if res.is_some() {
            return res;
        }
    }
    None
}

pub async fn scan_host_ports(ip: Ipv4Addr, timeout: Duration) -> (Vec<OpenPort>, Option<f64>) {
    let mut futs = futures::stream::FuturesUnordered::new();
    for &(port, proto, service) in SCAN_PORTS {
        futs.push(async move {
            let start = Instant::now();
            let addr = SocketAddr::new(IpAddr::V4(ip), port);
            match tokio::time::timeout(timeout, TcpStream::connect(addr)).await {
                Ok(Ok(_)) => {
                    let ms = (start.elapsed().as_secs_f64() * 1000.0 * 100.0).round() / 100.0;
                    Some((
                        OpenPort {
                            port,
                            protocol: proto.to_string(),
                            service: service.to_string(),
                        },
                        ms,
                    ))
                }
                _ => None,
            }
        });
    }
    use futures::StreamExt;
    let mut open = Vec::new();
    let mut min_rtt: Option<f64> = None;
    while let Some(res) = futs.next().await {
        if let Some((op, ms)) = res {
            open.push(op);
            min_rtt = Some(match min_rtt {
                Some(cur) => cur.min(ms),
                None => ms,
            });
        }
    }
    open.sort_by_key(|p| p.port);
    (open, min_rtt)
}

pub fn classify_device(
    ip: &str,
    hostname: &str,
    vendor: Option<&str>,
    ports: &[OpenPort],
    gateway_ip: Option<&str>,
) -> DeviceCategory {
    let has_port = |p: u16| ports.iter().any(|op| op.port == p);
    let host_l = hostname.to_lowercase();
    let vendor_l = vendor.unwrap_or("").to_lowercase();

    if gateway_ip == Some(ip) || ip.ends_with(".1") && (has_port(80) || has_port(443) || has_port(22)) && !has_port(3389) {
        if host_l.contains("switch") || host_l.contains("usw") {
            return DeviceCategory::Switch;
        }
        return DeviceCategory::Router;
    }

    // Network Projector / AV Display detection (PJLink 4352, Epson ESC/VP.net 3629, Crestron 41794, Cast 8008, AirPlay 7000)
    if has_port(4352)
        || has_port(3629)
        || has_port(41794)
        || host_l.contains("projector")
        || host_l.contains("pjlink")
        || host_l.contains("epson-proj")
        || vendor_l.contains("benq")
        || vendor_l.contains("optoma")
        || vendor_l.contains("viewsonic")
        || vendor_l.contains("christie")
        || vendor_l.contains("barco")
        || vendor_l.contains("crestron")
        || ((has_port(8008) || has_port(7000)) && !has_port(3389) && !has_port(22) && !has_port(445))
    {
        return DeviceCategory::Projector;
    }

    // Printer detection (JetDirect 9100, IPP 631, LPD 515, or printer vendor)
    if has_port(9100)
        || has_port(515)
        || (has_port(631) && !has_port(3389) && !has_port(22))
        || vendor_l.contains("brother")
        || vendor_l.contains("epson")
        || vendor_l.contains("canon")
        || vendor_l.contains("xerox")
        || host_l.contains("printer")
        || host_l.contains("laserjet")
        || host_l.contains("deskjet")
    {
        return DeviceCategory::Printer;
    }

    // VM Host / Hypervisor detection (Proxmox 8006, ESXi, Hyper-V, XCP-ng)
    if has_port(8006)
        || host_l.contains("proxmox")
        || host_l.contains("pve")
        || host_l.contains("esxi")
        || host_l.contains("hyperv")
        || host_l.contains("xcp")
    {
        return DeviceCategory::VmHost;
    }

    // Virtual Machine detection (VMware / QEMU / Proxmox / Hyper-V OUI)
    if vendor_l.contains("vmware")
        || vendor_l.contains("qemu")
        || vendor_l.contains("proxmox")
        || vendor_l.contains("virtualbox")
        || host_l.contains("vm-")
        || host_l.ends_with("-vm")
    {
        return DeviceCategory::Vm;
    }

    // NAS / Storage
    if vendor_l.contains("synology")
        || vendor_l.contains("qnap")
        || host_l.contains("nas")
        || host_l.contains("truenas")
        || host_l.contains("unraid")
    {
        return DeviceCategory::Nas;
    }

    // Network Infrastructure (Switches, APs, Routers)
    if host_l.contains("usw") || host_l.contains("switch") || host_l.contains("sw-") {
        return DeviceCategory::Switch;
    }
    if host_l.contains("uap") || host_l.contains("u6-") || host_l.contains("u7-") || host_l.contains("ap-") {
        return DeviceCategory::AccessPoint;
    }
    if vendor_l.contains("ubiquiti")
        || vendor_l.contains("cisco")
        || vendor_l.contains("mikrotik")
        || vendor_l.contains("aruba")
        || vendor_l.contains("juniper")
        || vendor_l.contains("netgear")
        || vendor_l.contains("tp-link")
    {
        if has_port(8443) || host_l.contains("udm") || host_l.contains("ucg") || host_l.contains("router") {
            return DeviceCategory::Router;
        }
        return DeviceCategory::Switch;
    }

    // Windows / Servers / PCs
    if has_port(3389) {
        if host_l.contains("srv") || host_l.contains("server") || host_l.contains("dc") {
            return DeviceCategory::Server;
        }
        return DeviceCategory::Pc;
    }
    if has_port(22) && (has_port(80) || has_port(443) || has_port(9090)) {
        return DeviceCategory::Server;
    }
    if has_port(445) || has_port(5900) || has_port(4242) || has_port(4243) {
        return DeviceCategory::Pc;
    }
    if has_port(23) && !has_port(3389) {
        return DeviceCategory::Switch;
    }
    if has_port(80) || has_port(443) || has_port(8080) {
        return DeviceCategory::Peripheral;
    }

    DeviceCategory::Unknown
}

pub fn detect_default_gateway() -> Option<String> {
    #[cfg(target_os = "windows")]
    {
        let mut cmd = std::process::Command::new("route");
        cmd.args(["print", "0.0.0.0"]).creation_flags(CREATE_NO_WINDOW);
        if let Ok(out) = cmd.output() {
            let text = String::from_utf8_lossy(&out.stdout);
            for line in text.lines() {
                let parts: Vec<&str> = line.split_whitespace().collect();
                if parts.len() >= 3 && parts[0] == "0.0.0.0" && parts[1] == "0.0.0.0" {
                    if parts[2].parse::<Ipv4Addr>().is_ok() {
                        return Some(parts[2].to_string());
                    }
                }
            }
        }
        None
    }
    #[cfg(target_os = "macos")]
    {
        if let Ok(out) = std::process::Command::new("route")
            .args(["-n", "get", "default"])
            .output()
        {
            let text = String::from_utf8_lossy(&out.stdout);
            for line in text.lines() {
                let trimmed = line.trim();
                if let Some(rest) = trimmed.strip_prefix("gateway:") {
                    let ip = rest.trim();
                    if ip.parse::<Ipv4Addr>().is_ok() {
                        return Some(ip.to_string());
                    }
                }
            }
        }
        None
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        if let Ok(out) = std::process::Command::new("ip")
            .args(["route", "show", "default"])
            .output()
        {
            let text = String::from_utf8_lossy(&out.stdout);
            for line in text.lines() {
                let parts: Vec<&str> = line.split_whitespace().collect();
                if let Some(pos) = parts.iter().position(|&p| p == "via") {
                    if let Some(ip) = parts.get(pos + 1) {
                        if ip.parse::<Ipv4Addr>().is_ok() {
                            return Some((*ip).to_string());
                        }
                    }
                }
            }
        }
        None
    }
}

/// Parses `arp -a` across Windows, macOS, and Linux into IP -> normalized `aa:bb:cc:dd:ee:ff`.
pub fn read_os_arp_table() -> HashMap<String, String> {
    let mut map = HashMap::new();
    let mut cmd = std::process::Command::new("arp");
    cmd.arg("-a");
    #[cfg(windows)]
    cmd.creation_flags(CREATE_NO_WINDOW);

    let Ok(out) = cmd.output() else {
        return map;
    };
    let text = String::from_utf8_lossy(&out.stdout);
    for line in text.lines() {
        let mut found_ip: Option<String> = None;
        let mut found_mac: Option<String> = None;
        for token in line.split_whitespace() {
            let clean = token.trim_matches(|c| c == '(' || c == ')' || c == ',');
            if found_ip.is_none() && clean.parse::<Ipv4Addr>().is_ok() {
                found_ip = Some(clean.to_string());
                continue;
            }
            if found_mac.is_none() {
                if let Some(mac) = normalize_mac(clean) {
                    found_mac = Some(mac);
                }
            }
        }
        if let (Some(ip), Some(mac)) = (found_ip, found_mac) {
            if mac != "ff:ff:ff:ff:ff:ff" && mac != "00:00:00:00:00:00" {
                map.insert(ip, mac);
            }
        }
    }
    map
}

pub fn normalize_mac(raw: &str) -> Option<String> {
    let sep = if raw.contains(':') {
        ':'
    } else if raw.contains('-') {
        '-'
    } else {
        return None;
    };
    let parts: Vec<&str> = raw.split(sep).collect();
    if parts.len() != 6 {
        return None;
    }
    let mut normalized = Vec::with_capacity(6);
    for part in parts {
        if part.is_empty() || part.len() > 2 || !part.chars().all(|c| c.is_ascii_hexdigit()) {
            return None;
        }
        normalized.push(format!("{:02x}", u8::from_str_radix(part, 16).ok()?));
    }
    Some(normalized.join(":"))
}

pub fn lookup_oui_vendor(mac: &str) -> Option<&'static str> {
    let norm = normalize_mac(mac)?;
    let prefix = &norm[..8]; // "aa:bb:cc"
    match prefix {
        // Ubiquiti / UniFi
        "00:15:6d" | "00:27:22" | "04:18:d6" | "18:e8:29" | "24:5a:4c" | "24:a4:3c"
        | "44:d9:e7" | "60:22:32" | "68:72:51" | "68:d7:9a" | "70:a7:41" | "74:83:c2"
        | "74:ac:b9" | "78:45:58" | "78:8a:20" | "80:2a:a8" | "9c:05:d6" | "ac:8b:a9"
        | "b4:fb:e4" | "d0:21:f9" | "dc:9f:db" | "e0:63:da" | "e4:38:83" | "f0:9f:c2"
        | "f4:92:bf" | "fc:ec:da" => Some("Ubiquiti (UniFi)"),
        // Virtualization / Hypervisors
        "00:0c:29" | "00:50:56" | "00:05:69" | "00:1c:14" => Some("VMware"),
        "52:54:00" => Some("QEMU / KVM (Proxmox)"),
        "bc:24:11" => Some("Proxmox VE"),
        "00:15:5d" => Some("Microsoft Hyper-V"),
        "08:00:27" => Some("Oracle VirtualBox"),
        "00:16:3e" => Some("Xen / XCP-ng"),
        // Network gear
        "00:1b:d5" | "00:26:cb" | "00:1e:13" | "c4:71:fe" | "f4:cf:e2" => Some("Cisco"),
        "4c:5e:0c" | "6c:3b:6b" | "d4:ca:6d" | "cc:2d:e0" | "e4:8d:8c" => Some("MikroTik"),
        "28:80:23" | "94:b4:0f" | "b4:5d:50" | "d8:c7:c8" => Some("Aruba / HPE"),
        "00:14:6c" | "20:e5:2a" | "a0:40:a0" | "c4:04:15" => Some("NETGEAR"),
        "50:c7:bf" | "60:32:b1" | "98:da:c4" | "b0:be:76" | "c0:06:c3" => Some("TP-Link"),
        // NAS
        "00:11:32" | "90:09:d0" => Some("Synology"),
        "00:08:9b" | "24:5e:be" => Some("QNAP"),
        // Printers & Projectors / AV Displays
        "00:1b:a9" | "30:05:5c" | "3c:2a:f4" | "54:13:79" | "b4:22:00" => Some("Brother Printer"),
        "00:1e:8f" | "18:0c:ac" | "88:87:17" | "f4:81:39" => Some("Canon Printer"),
        "00:26:ab" | "44:d2:44" | "a4:ee:57" | "f8:d0:27" => Some("Epson"),
        "00:00:aa" | "9c:93:4e" => Some("Xerox Printer"),
        "3c:d9:2b" | "64:51:06" | "9c:b6:54" | "d4:c9:ef" => Some("HP Inc."),
        "00:04:13" | "00:12:fd" | "34:6f:92" => Some("BenQ Projector"),
        "00:e0:91" => Some("Optoma / AV"),
        "00:10:7a" | "00:1c:97" => Some("ViewSonic"),
        "00:10:7f" | "00:12:d1" => Some("Crestron AV"),
        "00:80:45" | "04:20:9a" | "70:5a:0f" => Some("Panasonic AV"),
        "00:1a:80" | "00:24:be" | "30:f9:ed" => Some("Sony AV"),
        // PCs & Servers
        "00:14:22" | "18:03:73" | "b0:83:fe" | "d4:be:d9" | "f8:bc:12" => Some("Dell"),
        "00:25:90" | "0c:c4:7a" | "3c:ec:ef" | "ac:1f:6b" => Some("Supermicro"),
        "28:d2:44" | "54:ee:75" | "c8:5b:76" => Some("Lenovo"),
        "00:1b:21" | "3c:fd:fe" | "a4:bf:01" | "dc:4a:3e" | "f4:52:14" => Some("Intel"),
        "00:e0:4c" | "52:54:ab" => Some("Realtek"),
        "b8:27:eb" | "dc:a6:32" | "e4:5f:01" | "2c:cf:67" => Some("Raspberry Pi"),
        "00:1c:b3" | "3c:22:fb" | "88:66:5a" | "a4:83:e7" | "f0:18:98" => Some("Apple"),
        _ => None,
    }
}

fn ip_sort_key(ip: &str) -> u32 {
    ip.parse::<Ipv4Addr>().map(u32::from).unwrap_or(u32::MAX)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_cidr_dash_and_multi_subnet_wan_ranges() {
        let cidr = parse_ip_range("192.168.1.0/30").unwrap();
        assert_eq!(
            cidr,
            vec![Ipv4Addr::new(192, 168, 1, 1), Ipv4Addr::new(192, 168, 1, 2)]
        );
        let dash = parse_ip_range("10.0.0.5-8").unwrap();
        assert_eq!(dash.len(), 4);
        assert_eq!(dash[0], Ipv4Addr::new(10, 0, 0, 5));
        assert_eq!(dash[3], Ipv4Addr::new(10, 0, 0, 8));

        let multi = parse_ip_range("192.168.1.0/30, 10.0.20.5-6, 1.1.1.1, 192.168.1.1").unwrap();
        assert_eq!(
            multi,
            vec![
                Ipv4Addr::new(192, 168, 1, 1),
                Ipv4Addr::new(192, 168, 1, 2),
                Ipv4Addr::new(10, 0, 20, 5),
                Ipv4Addr::new(10, 0, 20, 6),
                Ipv4Addr::new(1, 1, 1, 1),
            ]
        );
        assert!(is_private_or_local_ipv4(Ipv4Addr::new(192, 168, 1, 1)));
        assert!(is_private_or_local_ipv4(Ipv4Addr::new(100, 64, 0, 5)));
        assert!(!is_private_or_local_ipv4(Ipv4Addr::new(1, 1, 1, 1)));
    }

    #[test]
    fn classifies_proxmox_printer_and_windows_pc() {
        let pve = classify_device(
            "192.168.1.20",
            "pve-node1",
            Some("Supermicro"),
            &[
                OpenPort { port: 22, protocol: "tcp".into(), service: "SSH".into() },
                OpenPort { port: 8006, protocol: "tcp".into(), service: "Proxmox VE".into() },
            ],
            Some("192.168.1.1"),
        );
        assert_eq!(pve, DeviceCategory::VmHost);

        let printer = classify_device(
            "192.168.1.45",
            "Office-Printer",
            Some("Brother Printer"),
            &[
                OpenPort { port: 80, protocol: "tcp".into(), service: "HTTP".into() },
                OpenPort { port: 9100, protocol: "tcp".into(), service: "JetDirect Print".into() },
            ],
            Some("192.168.1.1"),
        );
        assert_eq!(printer, DeviceCategory::Printer);

        let pc = classify_device(
            "192.168.1.99",
            "WORKSTATION-01",
            Some("Dell"),
            &[OpenPort { port: 3389, protocol: "tcp".into(), service: "RDP".into() }],
            Some("192.168.1.1"),
        );
        assert_eq!(pc, DeviceCategory::Pc);

        let proj = classify_device(
            "192.168.1.60",
            "Conference-Room-Proj",
            Some("Epson"),
            &[
                OpenPort { port: 80, protocol: "tcp".into(), service: "HTTP".into() },
                OpenPort { port: 4352, protocol: "tcp".into(), service: "PJLink Projector".into() },
            ],
            Some("192.168.1.1"),
        );
        assert_eq!(proj, DeviceCategory::Projector);
    }

    #[test]
    fn normalizes_windows_and_unix_macs() {
        assert_eq!(
            normalize_mac("74-AC-B9-12-34-56").as_deref(),
            Some("74:ac:b9:12:34:56")
        );
        assert_eq!(
            lookup_oui_vendor("74-AC-B9-12-34-56"),
            Some("Ubiquiti (UniFi)")
        );
    }
}
