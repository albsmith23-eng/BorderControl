use chrono::Utc;
use parking_lot::RwLock;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::{HashMap, VecDeque};
use std::net::{IpAddr, Ipv4Addr, SocketAddr};
use std::sync::Arc;
use std::time::Duration;
use tauri::{AppHandle, Emitter};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};
use tokio_util::sync::CancellationToken;

const MAX_HISTORY: usize = 30;
const POLL_INTERVAL: Duration = Duration::from_millis(500);

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ClipboardEntry {
    pub id: u64,
    pub timestamp: String,
    pub direction: String, // "sent" | "received"
    pub peer_name: String,
    pub preview: String,
    pub full_text: String,
    pub byte_len: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct ClipboardWireMessage {
    fingerprint: String,
    hostname: String,
    sha256: String,
    text: String,
}

pub struct ClipboardSyncService {
    enabled: Arc<RwLock<bool>>,
    max_bytes: Arc<RwLock<usize>>,
    clipboard_port: Arc<RwLock<u16>>,
    local_fingerprint: Arc<RwLock<String>>,
    local_hostname: Arc<RwLock<String>>,
    authorized_keys: Arc<RwLock<HashMap<String, String>>>,
    target_ips: Arc<RwLock<Vec<IpAddr>>>,
    last_hash: Arc<RwLock<String>>,
    history: Arc<RwLock<VecDeque<ClipboardEntry>>>,
    next_id: Arc<RwLock<u64>>,
}

impl ClipboardSyncService {
    pub fn new(
        enabled: bool,
        max_bytes: usize,
        clipboard_port: u16,
        local_hostname: String,
    ) -> Arc<Self> {
        Arc::new(Self {
            enabled: Arc::new(RwLock::new(enabled)),
            max_bytes: Arc::new(RwLock::new(max_bytes)),
            clipboard_port: Arc::new(RwLock::new(clipboard_port)),
            local_fingerprint: Arc::new(RwLock::new(String::new())),
            local_hostname: Arc::new(RwLock::new(local_hostname)),
            authorized_keys: Arc::new(RwLock::new(HashMap::new())),
            target_ips: Arc::new(RwLock::new(Vec::new())),
            last_hash: Arc::new(RwLock::new(String::new())),
            history: Arc::new(RwLock::new(VecDeque::with_capacity(MAX_HISTORY))),
            next_id: Arc::new(RwLock::new(1)),
        })
    }

    pub fn set_enabled(&self, enabled: bool) {
        *self.enabled.write() = enabled;
    }

    pub fn set_max_bytes(&self, max_bytes: usize) {
        *self.max_bytes.write() = max_bytes;
    }

    pub fn set_local_identity(&self, fingerprint: String, hostname: String) {
        *self.local_fingerprint.write() = fingerprint;
        *self.local_hostname.write() = hostname;
    }

    pub fn set_authorized_keys(&self, keys: HashMap<String, String>) {
        *self.authorized_keys.write() = keys;
    }

    pub fn set_target_ips(&self, ips: Vec<IpAddr>) {
        *self.target_ips.write() = ips;
    }

    pub fn history(&self) -> Vec<ClipboardEntry> {
        self.history.read().iter().cloned().collect()
    }

    pub fn copy_to_local_clipboard(&self, text: &str) -> Result<(), String> {
        let hash = sha256_hex(text);
        *self.last_hash.write() = hash;
        let mut cb = arboard::Clipboard::new().map_err(|e| e.to_string())?;
        cb.set_text(text.to_string()).map_err(|e| e.to_string())
    }

    pub async fn push_current_now(&self, app: &AppHandle) -> Result<usize, String> {
        let text = {
            let mut cb = arboard::Clipboard::new().map_err(|e| e.to_string())?;
            cb.get_text().map_err(|e| e.to_string())?
        };
        if text.is_empty() {
            return Ok(0);
        }
        let max = *self.max_bytes.read();
        if text.len() > max {
            return Err(format!(
                "Clipboard text exceeds limit ({} > {} bytes)",
                text.len(),
                max
            ));
        }
        let hash = sha256_hex(&text);
        *self.last_hash.write() = hash.clone();
        let count = self.broadcast_text(&text, &hash).await;
        self.record_history(app, "sent", format!("{count} peer(s)"), text);
        Ok(count)
    }

    pub fn spawn(self: Arc<Self>, app: AppHandle, shutdown: CancellationToken) {
        // 1) TCP listener for incoming clipboard updates from authorized peers
        let listener_svc = Arc::clone(&self);
        let listener_app = app.clone();
        let listener_shutdown = shutdown.clone();
        tauri::async_runtime::spawn(async move {
            let port = *listener_svc.clipboard_port.read();
            let addr = SocketAddr::new(IpAddr::V4(Ipv4Addr::UNSPECIFIED), port);
            let listener = match TcpListener::bind(addr).await {
                Ok(l) => l,
                Err(e) => {
                    log::warn!("clipboard sync failed to bind TCP :{port}: {e}");
                    return;
                }
            };
            log::info!("shared clipboard receiver listening on TCP :{port}");

            loop {
                tokio::select! {
                    _ = listener_shutdown.cancelled() => {
                        log::info!("shared clipboard receiver stopped");
                        break;
                    }
                    accepted = listener.accept() => {
                        let Ok((stream, peer_addr)) = accepted else { continue; };
                        let svc = Arc::clone(&listener_svc);
                        let app_handle = listener_app.clone();
                        tauri::async_runtime::spawn(async move {
                            if !*svc.enabled.read() {
                                return;
                            }
                            let max_bytes = *svc.max_bytes.read();
                            let mut buf = Vec::new();
                            let limit = (max_bytes + 4096) as u64;
                            if stream.take(limit).read_to_end(&mut buf).await.is_err() {
                                return;
                            }
                            let Ok(msg) = serde_json::from_slice::<ClipboardWireMessage>(&buf) else {
                                return;
                            };
                            if msg.text.len() > max_bytes {
                                return;
                            }
                            let fp_lower = msg.fingerprint.to_lowercase();
                            let local_fp = svc.local_fingerprint.read().to_lowercase();
                            if fp_lower.is_empty() || fp_lower == local_fp {
                                return;
                            }
                            let peer_label = {
                                let keys = svc.authorized_keys.read();
                                match keys.get(&fp_lower) {
                                    Some(desc) if !desc.is_empty() => desc.clone(),
                                    Some(_) => msg.hostname.clone(),
                                    None => {
                                        log::warn!(
                                            "rejected clipboard sync from unauthorized fingerprint {} ({})",
                                            fp_lower,
                                            peer_addr.ip()
                                        );
                                        return;
                                    }
                                }
                            };
                            let computed_hash = sha256_hex(&msg.text);
                            if computed_hash != msg.sha256 {
                                return;
                            }
                            if *svc.last_hash.read() == computed_hash {
                                return;
                            }
                            *svc.last_hash.write() = computed_hash;
                            let text_clone = msg.text.clone();
                            let write_res = tokio::task::spawn_blocking(move || {
                                let mut cb = arboard::Clipboard::new()?;
                                cb.set_text(text_clone)
                            })
                            .await;
                            match write_res {
                                Ok(Ok(())) => {
                                    log::info!(
                                        "clipboard synced ({} bytes) from {}",
                                        msg.text.len(),
                                        peer_label
                                    );
                                    svc.record_history(&app_handle, "received", peer_label, msg.text);
                                }
                                Ok(Err(e)) => log::debug!("clipboard write skipped: {e}"),
                                Err(e) => log::debug!("clipboard worker error: {e}"),
                            }
                        });
                    }
                }
            }
        });

        // 2) Local clipboard watcher loop
        let watcher_svc = Arc::clone(&self);
        tauri::async_runtime::spawn(async move {
            let mut interval = tokio::time::interval(POLL_INTERVAL);
            let mut clipboard_unavailable_logged = false;

            loop {
                tokio::select! {
                    _ = shutdown.cancelled() => break,
                    _ = interval.tick() => {
                        if !*watcher_svc.enabled.read() {
                            continue;
                        }
                        if watcher_svc.target_ips.read().is_empty() {
                            continue;
                        }
                        let read_res = tokio::task::spawn_blocking(|| {
                            let mut cb = arboard::Clipboard::new()?;
                            cb.get_text()
                        })
                        .await;
                        let text = match read_res {
                            Ok(Ok(t)) => {
                                clipboard_unavailable_logged = false;
                                t
                            }
                            Ok(Err(_)) | Err(_) => {
                                if !clipboard_unavailable_logged {
                                    log::debug!("system clipboard unavailable in current session");
                                    clipboard_unavailable_logged = true;
                                }
                                continue;
                            }
                        };
                        let max_bytes = *watcher_svc.max_bytes.read();
                        if text.is_empty() || text.len() > max_bytes {
                            continue;
                        }
                        let hash = sha256_hex(&text);
                        {
                            let mut last = watcher_svc.last_hash.write();
                            if last.is_empty() {
                                // Seed initial clipboard state on startup without broadcasting
                                *last = hash;
                                continue;
                            }
                            if *last == hash {
                                continue;
                            }
                            *last = hash.clone();
                        }
                        let sent_count = watcher_svc.broadcast_text(&text, &hash).await;
                        if sent_count > 0 {
                            watcher_svc.record_history(
                                &app,
                                "sent",
                                format!("{sent_count} peer(s)"),
                                text,
                            );
                        }
                    }
                }
            }
        });
    }

    async fn broadcast_text(&self, text: &str, hash: &str) -> usize {
        let targets = self.target_ips.read().clone();
        if targets.is_empty() {
            return 0;
        }
        let fingerprint = self.local_fingerprint.read().clone();
        if fingerprint.is_empty() {
            return 0;
        }
        let hostname = self.local_hostname.read().clone();
        let port = *self.clipboard_port.read();
        let msg = ClipboardWireMessage {
            fingerprint,
            hostname,
            sha256: hash.to_string(),
            text: text.to_string(),
        };
        let Ok(payload) = serde_json::to_vec(&msg) else {
            return 0;
        };

        let mut delivered = 0usize;
        for ip in targets {
            let addr = SocketAddr::new(ip, port);
            if let Ok(Ok(mut stream)) =
                tokio::time::timeout(Duration::from_millis(800), TcpStream::connect(addr)).await
            {
                if stream.write_all(&payload).await.is_ok() {
                    let _ = stream.shutdown().await;
                    delivered += 1;
                }
            }
        }
        delivered
    }

    fn record_history(&self, app: &AppHandle, direction: &str, peer_name: String, text: String) {
        let preview = if text.chars().count() > 140 {
            let s: String = text.chars().take(140).collect();
            format!("{s}…")
        } else {
            text.clone()
        };
        let entry = {
            let mut id_guard = self.next_id.write();
            let id = *id_guard;
            *id_guard += 1;
            ClipboardEntry {
                id,
                timestamp: Utc::now().format("%H:%M:%S").to_string(),
                direction: direction.to_string(),
                peer_name,
                preview,
                byte_len: text.len(),
                full_text: text,
            }
        };
        {
            let mut hist = self.history.write();
            if hist.len() >= MAX_HISTORY {
                hist.pop_back();
            }
            hist.push_front(entry);
        }
        let _ = app.emit("bordercontrol://clipboard", self.history());
    }
}

fn sha256_hex(text: &str) -> String {
    let mut hasher = Sha256::new();
    hasher.update(text.as_bytes());
    let digest = hasher.finalize();
    digest.iter().map(|b| format!("{b:02x}")).collect()
}
