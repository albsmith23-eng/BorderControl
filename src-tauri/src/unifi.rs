use crate::network_scanner::{
    DeviceCategory, NetworkDevice, OpenPort, is_private_or_local_ipv4, ipv4_subnet_label,
    lookup_oui_vendor, make_device_id, normalize_mac,
};
use chrono::Utc;
use reqwest::Client;
use serde::Deserialize;
use serde_json::Value;
use std::time::Duration;

#[derive(Debug, Clone, Deserialize)]
pub struct UnifiConnectConfig {
    pub url: String,
    pub site: String,
    pub api_key: Option<String>,
    pub username: Option<String>,
    pub password: Option<String>,
    pub ignore_tls: bool,
}

#[derive(Debug, Clone)]
pub struct UnifiSyncResult {
    pub controller_name: String,
    pub devices: Vec<NetworkDevice>,
    pub device_count: usize,
    pub client_count: usize,
}

pub async fn sync_unifi_topology(cfg: &UnifiConnectConfig) -> Result<UnifiSyncResult, String> {
    let base = cfg.url.trim().trim_end_matches('/').to_string();
    if base.is_empty() {
        return Err("UniFi OS Server URL is required (e.g. https://192.168.1.1)".to_string());
    }
    let base = if base.starts_with("http://") || base.starts_with("https://") {
        base
    } else {
        format!("https://{base}")
    };
    let site = if cfg.site.trim().is_empty() {
        "default"
    } else {
        cfg.site.trim()
    };

    let client = Client::builder()
        .cookie_store(true)
        .danger_accept_invalid_certs(cfg.ignore_tls)
        .timeout(Duration::from_secs(12))
        .build()
        .map_err(|e| format!("Failed to initialize HTTPS client: {e}"))?;

    let api_key = cfg
        .api_key
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty());

    // 1) Authenticate (either API Key header OR UniFi OS / Legacy session login)
    let mut is_unifi_os = true;
    if api_key.is_none() {
        let user = cfg
            .username
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .ok_or_else(|| "Provide either a UniFi API Key or Local Username + Password".to_string())?;
        let pass = cfg.password.as_deref().unwrap_or("");

        // Try UniFi OS login first (/api/auth/login), then legacy controller (/api/login)
        let os_login = client
            .post(format!("{base}/api/auth/login"))
            .json(&serde_json::json!({ "username": user, "password": pass, "rememberMe": false }))
            .send()
            .await;

        let ok_os = matches!(&os_login, Ok(resp) if resp.status().is_success());
        if !ok_os {
            let legacy_login = client
                .post(format!("{base}/api/login"))
                .json(&serde_json::json!({ "username": user, "password": pass }))
                .send()
                .await
                .map_err(|e| format!("Cannot reach UniFi server at {base}: {e}"))?;
            if !legacy_login.status().is_success() {
                return Err(format!(
                    "UniFi login rejected (HTTP {}). Verify local credentials or use a UniFi Network API Key.",
                    legacy_login.status().as_u16()
                ));
            }
            is_unifi_os = false;
        }
    }

    // 2) Fetch devices & active clients from UniFi OS proxy (or legacy endpoint)
    let (raw_devices, raw_clients) = if is_unifi_os {
        match fetch_classic_pair(&client, &format!("{base}/proxy/network/api/s/{site}"), api_key).await {
            Ok(pair) => pair,
            Err(first_err) => {
                // Fallback to legacy path (e.g. self-hosted UniFi Network Server on :8443)
                fetch_classic_pair(&client, &format!("{base}/api/s/{site}"), api_key)
                    .await
                    .map_err(|_| first_err)?
            }
        }
    } else {
        fetch_classic_pair(&client, &format!("{base}/api/s/{site}"), api_key).await?
    };

    let now = Utc::now().to_rfc3339();
    let mut devices = Vec::new();
    let mut dev_count = 0usize;
    let mut client_count = 0usize;

    // Parse UniFi infrastructure devices (Gateways, Switches, Access Points)
    for item in raw_devices {
        let ip = item.get("ip").and_then(Value::as_str).unwrap_or("").to_string();
        let mac = item
            .get("mac")
            .and_then(Value::as_str)
            .and_then(normalize_mac);
        if ip.is_empty() && mac.is_none() {
            continue;
        }
        let dev_type = item.get("type").and_then(Value::as_str).unwrap_or("");
        let model = item
            .get("model")
            .and_then(Value::as_str)
            .map(String::from);
        let name = item
            .get("name")
            .and_then(Value::as_str)
            .filter(|s| !s.trim().is_empty())
            .or_else(|| item.get("model").and_then(Value::as_str))
            .unwrap_or(&ip)
            .to_string();

        let state_num = item.get("state").and_then(Value::as_i64).unwrap_or(1);
        let status = if state_num == 1 { "online" } else { "offline" }.to_string();

        let category = match dev_type {
            "ugw" | "udm" | "uxg" | "ucg" => DeviceCategory::Router,
            "usw" => DeviceCategory::Switch,
            "uap" => DeviceCategory::AccessPoint,
            _ => DeviceCategory::Switch,
        };

        let uplink_mac = item
            .get("uplink")
            .and_then(|u| u.get("uplink_mac"))
            .and_then(Value::as_str)
            .and_then(normalize_mac);
        let uplink_remote_port = item
            .get("uplink")
            .and_then(|u| u.get("uplink_remote_port"))
            .and_then(Value::as_u64);
        let speed = item
            .get("uplink")
            .and_then(|u| u.get("speed"))
            .and_then(Value::as_u64);

        let parent_id = if category == DeviceCategory::Router {
            None
        } else {
            uplink_mac.as_deref().map(|m| format!("mac:{m}"))
        };

        let uplink_port = match (uplink_remote_port, speed) {
            (Some(p), Some(s)) if s >= 1000 => Some(format!("Port {p} · {}GbE", s / 1000)),
            (Some(p), Some(s)) => Some(format!("Port {p} · {s}Mbps")),
            (Some(p), None) => Some(format!("Port {p}")),
            _ => None,
        };

        let mut default_ports = vec![OpenPort {
            port: 22,
            protocol: "tcp".to_string(),
            service: "SSH".to_string(),
        }];
        if category == DeviceCategory::Router {
            default_ports.push(OpenPort {
                port: 443,
                protocol: "tcp".to_string(),
                service: "UniFi OS Web".to_string(),
            });
        }

        let id = make_device_id(mac.as_deref(), &ip);
        let parsed_v4 = ip.parse::<std::net::Ipv4Addr>().ok();
        let is_wan = parsed_v4.is_some_and(|v4| !is_private_or_local_ipv4(v4));
        let subnet = parsed_v4.map(|v4| {
            if is_wan {
                "WAN / Public".to_string()
            } else {
                ipv4_subnet_label(v4)
            }
        });
        devices.push(NetworkDevice {
            id,
            ip,
            mac,
            hostname: name,
            vendor: Some("Ubiquiti (UniFi)".to_string()),
            category,
            status,
            latency_ms: None,
            open_ports: default_ports,
            parent_id,
            uplink_port,
            source: "unifi".to_string(),
            model,
            notes: item
                .get("version")
                .and_then(Value::as_str)
                .map(|v| format!("UniFi Firmware {v}")),
            is_unifi_managed: true,
            is_local_host: false,
            has_kvm: false,
            subnet,
            is_wan,
            last_seen_iso: now.clone(),
        });
        dev_count += 1;
    }

    // Parse active UniFi wired & wireless clients
    for sta in raw_clients {
        let ip = sta.get("ip").and_then(Value::as_str).unwrap_or("").to_string();
        let mac = sta
            .get("mac")
            .and_then(Value::as_str)
            .and_then(normalize_mac);
        if ip.is_empty() {
            continue;
        }
        let name = sta
            .get("name")
            .and_then(Value::as_str)
            .filter(|s| !s.trim().is_empty())
            .or_else(|| sta.get("hostname").and_then(Value::as_str).filter(|s| !s.trim().is_empty()))
            .unwrap_or(&ip)
            .to_string();

        let is_wired = sta.get("is_wired").and_then(Value::as_bool).unwrap_or(false);
        let sw_mac = sta
            .get("sw_mac")
            .and_then(Value::as_str)
            .and_then(normalize_mac);
        let sw_port = sta.get("sw_port").and_then(Value::as_u64);
        let ap_mac = sta
            .get("ap_mac")
            .and_then(Value::as_str)
            .and_then(normalize_mac);
        let essid = sta.get("essid").and_then(Value::as_str);

        let parent_id = if is_wired {
            sw_mac.as_deref().map(|m| format!("mac:{m}"))
        } else {
            ap_mac
                .as_deref()
                .or(sw_mac.as_deref())
                .map(|m| format!("mac:{m}"))
        };

        let uplink_port = if is_wired {
            sw_port.map(|p| format!("Switch Port {p}"))
        } else {
            Some(match essid {
                Some(ssid) => format!("Wi-Fi · {ssid}"),
                None => "Wi-Fi".to_string(),
            })
        };

        let vendor = sta
            .get("oui")
            .and_then(Value::as_str)
            .map(String::from)
            .or_else(|| mac.as_deref().and_then(lookup_oui_vendor).map(String::from));

        let id = make_device_id(mac.as_deref(), &ip);
        let parsed_v4 = ip.parse::<std::net::Ipv4Addr>().ok();
        let is_wan = parsed_v4.is_some_and(|v4| !is_private_or_local_ipv4(v4));
        let subnet = parsed_v4.map(|v4| {
            if is_wan {
                "WAN / Public".to_string()
            } else {
                ipv4_subnet_label(v4)
            }
        });
        devices.push(NetworkDevice {
            id,
            ip,
            mac,
            hostname: name,
            vendor,
            category: DeviceCategory::Pc,
            status: "online".to_string(),
            latency_ms: None,
            open_ports: Vec::new(),
            parent_id,
            uplink_port,
            source: "unifi".to_string(),
            model: None,
            notes: None,
            is_unifi_managed: true,
            is_local_host: false,
            has_kvm: false,
            subnet,
            is_wan,
            last_seen_iso: now.clone(),
        });
        client_count += 1;
    }

    let controller_name = devices
        .iter()
        .find(|d| d.category == DeviceCategory::Router)
        .map(|d| d.hostname.clone())
        .unwrap_or_else(|| base.clone());

    Ok(UnifiSyncResult {
        controller_name,
        devices,
        device_count: dev_count,
        client_count,
    })
}

async fn fetch_classic_pair(
    client: &Client,
    site_base: &str,
    api_key: Option<&str>,
) -> Result<(Vec<Value>, Vec<Value>), String> {
    let mut req_dev = client.get(format!("{site_base}/stat/device"));
    let mut req_sta = client.get(format!("{site_base}/stat/sta"));
    if let Some(key) = api_key {
        req_dev = req_dev.header("X-API-KEY", key);
        req_sta = req_sta.header("X-API-KEY", key);
    }

    let dev_resp = req_dev
        .send()
        .await
        .map_err(|e| format!("Failed querying UniFi devices: {e}"))?;
    if !dev_resp.status().is_success() {
        return Err(format!(
            "UniFi API returned HTTP {} on /stat/device",
            dev_resp.status().as_u16()
        ));
    }
    let dev_json: Value = dev_resp
        .json()
        .await
        .map_err(|e| format!("Invalid JSON from UniFi /stat/device: {e}"))?;
    let raw_devices = dev_json
        .get("data")
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default();

    let raw_clients = match req_sta.send().await {
        Ok(r) if r.status().is_success() => r
            .json::<Value>()
            .await
            .ok()
            .and_then(|v| v.get("data").and_then(Value::as_array).cloned())
            .unwrap_or_default(),
        _ => Vec::new(),
    };

    Ok((raw_devices, raw_clients))
}
