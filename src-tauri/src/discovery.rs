use crate::daemon_bridge::detect_local_ipv4s;
use chrono::Utc;
use parking_lot::RwLock;
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, VecDeque};
use std::net::{IpAddr, Ipv4Addr, SocketAddr};
use std::sync::Arc;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter};
use tokio::net::UdpSocket;
use tokio::sync::mpsc;
use tokio_util::sync::CancellationToken;

const PEER_TTL: Duration = Duration::from_secs(16);
const ANNOUNCE_INTERVAL: Duration = Duration::from_secs(2);
const PING_INTERVAL: Duration = Duration::from_secs(3);
const MAX_RTT_SAMPLES: usize = 20;
const MULTICAST_GROUP: Ipv4Addr = Ipv4Addr::new(239, 255, 42, 43);

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DiscoveredPeer {
    pub fingerprint: String,
    pub hostname: String,
    pub os: String,
    pub ip: String,
    pub kvm_port: u16,
    pub clipboard_port: u16,
    pub version: String,
    pub latency_ms: Option<f64>,
    pub latency_history: Vec<f64>,
    pub last_seen_iso: String,
}

#[derive(Debug, Clone)]
struct PeerRecord {
    peer: DiscoveredPeer,
    last_seen: Instant,
    rtt_samples: VecDeque<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
enum WirePacket {
    Announce {
        version: String,
        hostname: String,
        os: String,
        kvm_port: u16,
        clipboard_port: u16,
        fingerprint: String,
    },
    /// Unicast discovery probe: asks recipient to reply directly with Announce
    Query {
        version: String,
        hostname: String,
        os: String,
        kvm_port: u16,
        clipboard_port: u16,
        fingerprint: String,
    },
    Ping {
        nonce: u64,
        fingerprint: String,
    },
    Pong {
        nonce: u64,
        fingerprint: String,
    },
}

#[derive(Debug, Clone)]
pub struct LocalNodeInfo {
    pub hostname: String,
    pub os: String,
    pub kvm_port: u16,
    pub clipboard_port: u16,
    pub fingerprint: String,
    pub enabled: bool,
}

pub struct DiscoveryService {
    peers: Arc<RwLock<HashMap<String, PeerRecord>>>,
    local_info: Arc<RwLock<LocalNodeInfo>>,
    ping_targets: Arc<RwLock<Vec<IpAddr>>>,
    scan_notify: Arc<tokio::sync::Notify>,
    probe_tx: mpsc::UnboundedSender<IpAddr>,
    probe_rx_slot: parking_lot::Mutex<Option<mpsc::UnboundedReceiver<IpAddr>>>,
}

impl DiscoveryService {
    pub fn new(initial_info: LocalNodeInfo) -> Arc<Self> {
        let (probe_tx, probe_rx) = mpsc::unbounded_channel();
        Arc::new(Self {
            peers: Arc::new(RwLock::new(HashMap::new())),
            local_info: Arc::new(RwLock::new(initial_info)),
            ping_targets: Arc::new(RwLock::new(Vec::new())),
            scan_notify: Arc::new(tokio::sync::Notify::new()),
            probe_tx,
            probe_rx_slot: parking_lot::Mutex::new(Some(probe_rx)),
        })
    }

    pub fn update_local_info<F>(&self, update: F)
    where
        F: FnOnce(&mut LocalNodeInfo),
    {
        let mut guard = self.local_info.write();
        update(&mut guard);
    }

    pub fn set_extra_ping_targets(&self, ips: Vec<IpAddr>) {
        *self.ping_targets.write() = ips;
    }

    pub fn trigger_scan(&self) {
        self.scan_notify.notify_one();
    }

    pub fn probe_ip(&self, ip: IpAddr) -> Result<(), String> {
        self.probe_tx
            .send(ip)
            .map_err(|_| "Discovery service not running".to_string())
    }

    pub fn list_peers(&self) -> Vec<DiscoveredPeer> {
        let now = Instant::now();
        let mut list: Vec<DiscoveredPeer> = self
            .peers
            .read()
            .values()
            .filter(|rec| now.duration_since(rec.last_seen) <= PEER_TTL)
            .map(|rec| rec.peer.clone())
            .collect();
        list.sort_by(|a, b| a.hostname.to_lowercase().cmp(&b.hostname.to_lowercase()));
        list
    }

    pub fn spawn(
        self: Arc<Self>,
        app: AppHandle,
        discovery_port: u16,
        shutdown: CancellationToken,
    ) {
        let mut probe_rx = self
            .probe_rx_slot
            .lock()
            .take()
            .expect("DiscoveryService::spawn called twice");

        tauri::async_runtime::spawn(async move {
            let bind_addr = SocketAddr::new(IpAddr::V4(Ipv4Addr::UNSPECIFIED), discovery_port);
            let socket = match UdpSocket::bind(bind_addr).await {
                Ok(sock) => sock,
                Err(e) => {
                    log::warn!(
                        "LAN discovery failed to bind UDP :{discovery_port} ({e}); falling back to ephemeral port"
                    );
                    match UdpSocket::bind("0.0.0.0:0").await {
                        Ok(sock) => sock,
                        Err(e2) => {
                            log::error!("LAN discovery unavailable: {e2}");
                            return;
                        }
                    }
                }
            };
            if let Err(e) = socket.set_broadcast(true) {
                log::warn!("failed to enable UDP broadcast for discovery: {e}");
            }
            // Join LAN multicast group on each usable IPv4 interface + wildcard
            let _ = socket.join_multicast_v4(MULTICAST_GROUP, Ipv4Addr::UNSPECIFIED);
            for local_v4 in detect_local_ipv4s() {
                let _ = socket.join_multicast_v4(MULTICAST_GROUP, local_v4);
            }
            log::info!("LAN auto-discovery listening on UDP :{discovery_port} (multi-NIC broadcast + multicast)");

            let mut announce_tick = tokio::time::interval(ANNOUNCE_INTERVAL);
            let mut ping_tick = tokio::time::interval(PING_INTERVAL);
            let mut buf = vec![0u8; 4096];
            let mut inflight_pings: HashMap<u64, (Instant, IpAddr)> = HashMap::new();
            let mut next_nonce: u64 = 1;

            loop {
                tokio::select! {
                    _ = shutdown.cancelled() => {
                        log::info!("LAN auto-discovery stopped");
                        break;
                    }
                    _ = self.scan_notify.notified() => {
                        self.send_announce_all_interfaces(&socket, discovery_port).await;
                    }
                    maybe_ip = probe_rx.recv() => {
                        if let Some(target_ip) = maybe_ip {
                            self.send_unicast_query(&socket, target_ip, discovery_port).await;
                            log::info!("sent direct discovery probe to {target_ip}:{discovery_port}");
                        }
                    }
                    _ = announce_tick.tick() => {
                        self.prune_stale(&app);
                        self.send_announce_all_interfaces(&socket, discovery_port).await;
                    }
                    _ = ping_tick.tick() => {
                        let info = self.local_info.read().clone();
                        if !info.enabled || info.fingerprint.is_empty() {
                            continue;
                        }
                        let now = Instant::now();
                        inflight_pings.retain(|_, (sent, _)| now.duration_since(*sent) < Duration::from_secs(5));

                        let mut targets: Vec<IpAddr> = self
                            .peers
                            .read()
                            .values()
                            .filter_map(|r| r.peer.ip.parse::<IpAddr>().ok())
                            .collect();
                        for extra in self.ping_targets.read().iter() {
                            if !targets.contains(extra) {
                                targets.push(*extra);
                            }
                        }

                        for ip in targets {
                            let nonce = next_nonce;
                            next_nonce = next_nonce.wrapping_add(1);
                            let packet = WirePacket::Ping {
                                nonce,
                                fingerprint: info.fingerprint.clone(),
                            };
                            if let Ok(bytes) = serde_json::to_vec(&packet) {
                                inflight_pings.insert(nonce, (Instant::now(), ip));
                                let _ = socket.send_to(&bytes, SocketAddr::new(ip, discovery_port)).await;
                            }
                        }
                    }
                    recv = socket.recv_from(&mut buf) => {
                        let Ok((len, src)) = recv else { continue; };
                        let Ok(packet) = serde_json::from_slice::<WirePacket>(&buf[..len]) else {
                            continue;
                        };
                        let local_fp = self.local_info.read().fingerprint.clone();
                        match packet {
                            WirePacket::Announce {
                                version,
                                hostname,
                                os,
                                kvm_port,
                                clipboard_port,
                                fingerprint,
                            } => {
                                if fingerprint.is_empty() || fingerprint == local_fp {
                                    continue;
                                }
                                self.upsert_peer(&app, src.ip(), version, hostname, os, kvm_port, clipboard_port, fingerprint);
                            }
                            WirePacket::Query {
                                version,
                                hostname,
                                os,
                                kvm_port,
                                clipboard_port,
                                fingerprint,
                            } => {
                                if !fingerprint.is_empty() && fingerprint != local_fp {
                                    self.upsert_peer(&app, src.ip(), version, hostname, os, kvm_port, clipboard_port, fingerprint);
                                    // Reply directly with our own Announce over unicast
                                    self.send_unicast_announce(&socket, src).await;
                                }
                            }
                            WirePacket::Ping { nonce, fingerprint } => {
                                if fingerprint == local_fp {
                                    continue;
                                }
                                let pong = WirePacket::Pong {
                                    nonce,
                                    fingerprint: local_fp,
                                };
                                if let Ok(bytes) = serde_json::to_vec(&pong) {
                                    let _ = socket.send_to(&bytes, src).await;
                                }
                            }
                            WirePacket::Pong { nonce, fingerprint } => {
                                if let Some((sent_at, _ip)) = inflight_pings.remove(&nonce) {
                                    let rtt_ms = (sent_at.elapsed().as_secs_f64() * 1000.0 * 100.0).round() / 100.0;
                                    let mut updated = false;
                                    {
                                        let mut peers = self.peers.write();
                                        if let Some(rec) = peers.get_mut(&fingerprint) {
                                            if rec.rtt_samples.len() >= MAX_RTT_SAMPLES {
                                                rec.rtt_samples.pop_front();
                                            }
                                            rec.rtt_samples.push_back(rtt_ms);
                                            rec.peer.latency_ms = Some(rtt_ms);
                                            rec.peer.latency_history = rec.rtt_samples.iter().copied().collect();
                                            rec.last_seen = Instant::now();
                                            updated = true;
                                        }
                                    }
                                    if updated {
                                        let _ = app.emit("bordercontrol://discovery", self.list_peers());
                                    }
                                }
                            }
                        }
                    }
                }
            }
        });
    }

    #[allow(clippy::too_many_arguments)]
    fn upsert_peer(
        &self,
        app: &AppHandle,
        ip_addr: IpAddr,
        version: String,
        hostname: String,
        os: String,
        kvm_port: u16,
        clipboard_port: u16,
        fingerprint: String,
    ) {
        let ip = ip_addr.to_string();
        let now_iso = Utc::now().to_rfc3339();
        {
            let mut peers = self.peers.write();
            let entry = peers.entry(fingerprint.clone()).or_insert_with(|| PeerRecord {
                peer: DiscoveredPeer {
                    fingerprint: fingerprint.clone(),
                    hostname: hostname.clone(),
                    os: os.clone(),
                    ip: ip.clone(),
                    kvm_port,
                    clipboard_port,
                    version: version.clone(),
                    latency_ms: None,
                    latency_history: Vec::new(),
                    last_seen_iso: now_iso.clone(),
                },
                last_seen: Instant::now(),
                rtt_samples: VecDeque::with_capacity(MAX_RTT_SAMPLES),
            });
            entry.peer.hostname = hostname;
            entry.peer.os = os;
            entry.peer.ip = ip;
            entry.peer.kvm_port = kvm_port;
            entry.peer.clipboard_port = clipboard_port;
            entry.peer.version = version;
            entry.peer.last_seen_iso = now_iso;
            entry.last_seen = Instant::now();
        }
        let _ = app.emit("bordercontrol://discovery", self.list_peers());
    }

    fn build_announce_bytes(&self) -> Option<Vec<u8>> {
        let info = self.local_info.read().clone();
        if !info.enabled || info.fingerprint.is_empty() {
            return None;
        }
        let packet = WirePacket::Announce {
            version: env!("CARGO_PKG_VERSION").to_string(),
            hostname: info.hostname,
            os: info.os,
            kvm_port: info.kvm_port,
            clipboard_port: info.clipboard_port,
            fingerprint: info.fingerprint,
        };
        serde_json::to_vec(&packet).ok()
    }

    async fn send_unicast_announce(&self, socket: &UdpSocket, dst: SocketAddr) {
        if let Some(bytes) = self.build_announce_bytes() {
            let _ = socket.send_to(&bytes, dst).await;
        }
    }

    async fn send_unicast_query(&self, socket: &UdpSocket, target_ip: IpAddr, discovery_port: u16) {
        let info = self.local_info.read().clone();
        if info.fingerprint.is_empty() {
            return;
        }
        let packet = WirePacket::Query {
            version: env!("CARGO_PKG_VERSION").to_string(),
            hostname: info.hostname,
            os: info.os,
            kvm_port: info.kvm_port,
            clipboard_port: info.clipboard_port,
            fingerprint: info.fingerprint,
        };
        if let Ok(bytes) = serde_json::to_vec(&packet) {
            let _ = socket
                .send_to(&bytes, SocketAddr::new(target_ip, discovery_port))
                .await;
        }
    }

    /// Broadcasts Announce across every active LAN IPv4 adapter (Windows/macOS/Linux multi-NIC safe).
    async fn send_announce_all_interfaces(&self, main_socket: &UdpSocket, discovery_port: u16) {
        let Some(bytes) = self.build_announce_bytes() else {
            return;
        };

        // 1) Multicast + wildcard limited broadcast on main socket
        let mcast = SocketAddr::new(IpAddr::V4(MULTICAST_GROUP), discovery_port);
        let bcast = SocketAddr::new(IpAddr::V4(Ipv4Addr::BROADCAST), discovery_port);
        let _ = main_socket.send_to(&bytes, mcast).await;
        let _ = main_socket.send_to(&bytes, bcast).await;

        // 2) Per-interface directed /24 subnet broadcast + limited broadcast
        // Essential on Windows when virtual adapters (WSL/Hyper-V/APIPA) exist alongside Wi-Fi/Ethernet
        for local_v4 in detect_local_ipv4s() {
            let octets = local_v4.octets();
            let subnet_bcast = Ipv4Addr::new(octets[0], octets[1], octets[2], 255);
            if let Ok(nic_sock) = UdpSocket::bind(SocketAddr::new(IpAddr::V4(local_v4), 0)).await {
                let _ = nic_sock.set_broadcast(true);
                let _ = nic_sock
                    .send_to(&bytes, SocketAddr::new(IpAddr::V4(subnet_bcast), discovery_port))
                    .await;
                let _ = nic_sock.send_to(&bytes, bcast).await;
                let _ = nic_sock.send_to(&bytes, mcast).await;
            }
        }
    }

    fn prune_stale(&self, app: &AppHandle) {
        let now = Instant::now();
        let before = self.peers.read().len();
        self.peers
            .write()
            .retain(|_, rec| now.duration_since(rec.last_seen) <= PEER_TTL);
        let after = self.peers.read().len();
        if before != after {
            let _ = app.emit("bordercontrol://discovery", self.list_peers());
        }
    }
}
