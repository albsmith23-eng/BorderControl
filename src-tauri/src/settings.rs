use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;

pub const DEFAULT_DISCOVERY_PORT: u16 = 4243;
pub const DEFAULT_CLIPBOARD_PORT: u16 = 4244;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct AppSettings {
    pub minimize_to_tray: bool,
    pub start_minimized: bool,
    pub clipboard_sync_enabled: bool,
    pub clipboard_max_bytes: usize,
    pub discovery_enabled: bool,
    pub discovery_port: u16,
    pub clipboard_port: u16,
    pub hotkey_toggle_lock: String,
    pub hotkey_release_cursor: String,
    pub hotkey_quick_switch: String,
    pub device_alias: Option<String>,
    // v2.0 Network Topology, LAN Scanner & Launchers
    pub putty_path: Option<String>,
    pub default_scan_cidr: Option<String>,
    pub unifi_url: Option<String>,
    pub unifi_site: String,
    pub unifi_username: Option<String>,
    pub unifi_api_key: Option<String>,
    pub unifi_ignore_tls: bool,
    // v2.1 RDP Session Shadowing & Multi-Subnet / WAN Scanning
    pub rdp_shadow_enabled: bool,
    pub rdp_shadow_control: bool,
    pub rdp_shadow_no_consent: bool,
    pub scan_subnets: Vec<String>,
    pub wan_scan_timeout_ms: u64,
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            minimize_to_tray: true,
            start_minimized: false,
            clipboard_sync_enabled: true,
            clipboard_max_bytes: 262_144,
            discovery_enabled: true,
            discovery_port: DEFAULT_DISCOVERY_PORT,
            clipboard_port: DEFAULT_CLIPBOARD_PORT,
            hotkey_toggle_lock: "CommandOrControl+Shift+L".to_string(),
            hotkey_release_cursor: "CommandOrControl+Shift+R".to_string(),
            hotkey_quick_switch: "CommandOrControl+Shift+S".to_string(),
            device_alias: None,
            putty_path: None,
            default_scan_cidr: None,
            unifi_url: None,
            unifi_site: "default".to_string(),
            unifi_username: None,
            unifi_api_key: None,
            unifi_ignore_tls: true,
            rdp_shadow_enabled: true,
            rdp_shadow_control: true,
            rdp_shadow_no_consent: false,
            scan_subnets: Vec::new(),
            wan_scan_timeout_ms: 650,
        }
    }
}

impl AppSettings {
    pub fn settings_path() -> PathBuf {
        bordercontrol_core::config::default_path()
            .unwrap_or_else(|_| PathBuf::from("."))
            .join("settings.json")
    }

    pub fn load() -> Self {
        let path = Self::settings_path();
        match fs::read_to_string(&path) {
            Ok(raw) => serde_json::from_str(&raw).unwrap_or_else(|e| {
                log::warn!("failed to parse settings.json ({e}), using defaults");
                Self::default()
            }),
            Err(_) => {
                let defaults = Self::default();
                let _ = defaults.save();
                defaults
            }
        }
    }

    pub fn save(&self) -> Result<(), String> {
        let path = Self::settings_path();
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
        let body = serde_json::to_string_pretty(self).map_err(|e| e.to_string())?;
        fs::write(&path, body).map_err(|e| e.to_string())
    }
}
