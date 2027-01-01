mod clipboard_sync;
mod commands;
mod daemon_bridge;
mod discovery;
mod launcher;
mod log_buffer;
mod network_scanner;
mod platform_setup;
mod settings;
mod unifi;

use crate::clipboard_sync::ClipboardSyncService;
use crate::commands::AppState;
use crate::daemon_bridge::{
    DaemonBridge, current_os_label, detect_local_hostname, detect_local_ips, effective_hostname,
};
use crate::discovery::{DiscoveryService, LocalNodeInfo};
use crate::network_scanner::NetworkInventory;
use crate::settings::AppSettings;
use lan_mouse_ipc::{DEFAULT_PORT, FrontendRequest};
use parking_lot::RwLock;
use std::sync::Arc;
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Manager, WindowEvent};
use tauri_plugin_autostart::MacosLauncher;
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};
use tokio_util::sync::CancellationToken;

pub fn register_hotkeys(app: &AppHandle, settings: &AppSettings) {
    let gs = app.global_shortcut();
    let _ = gs.unregister_all();

    let lock_combo = settings.hotkey_toggle_lock.trim().to_string();
    if !lock_combo.is_empty() {
        let app_handle = app.clone();
        if let Err(e) = gs.on_shortcut(lock_combo.as_str(), move |_app, _shortcut, event| {
            if event.state == ShortcutState::Pressed {
                let state = app_handle.state::<AppState>();
                let currently_locked = state.daemon.snapshot().capture_locked;
                let _ = state
                    .daemon
                    .send(FrontendRequest::SetCaptureLocked(!currently_locked));
            }
        }) {
            log::warn!("failed to register toggle-lock hotkey '{lock_combo}': {e}");
        } else {
            log::info!("registered global hotkey [Toggle Cursor Lock]: {lock_combo}");
        }
    }

    let release_combo = settings.hotkey_release_cursor.trim().to_string();
    if !release_combo.is_empty() && release_combo != lock_combo {
        let app_handle = app.clone();
        if let Err(e) = gs.on_shortcut(release_combo.as_str(), move |_app, _shortcut, event| {
            if event.state == ShortcutState::Pressed {
                let state = app_handle.state::<AppState>();
                let _ = state.daemon.send(FrontendRequest::ReleaseCapture);
            }
        }) {
            log::warn!("failed to register release-cursor hotkey '{release_combo}': {e}");
        } else {
            log::info!("registered global hotkey [Emergency Release]: {release_combo}");
        }
    }

    let switch_combo = settings.hotkey_quick_switch.trim().to_string();
    if !switch_combo.is_empty()
        && switch_combo != lock_combo
        && switch_combo != release_combo
    {
        let app_handle = app.clone();
        if let Err(e) = gs.on_shortcut(switch_combo.as_str(), move |_app, _shortcut, event| {
            if event.state == ShortcutState::Pressed {
                // Bring BorderControl window forward for quick device switch or release cursor
                if let Some(window) = app_handle.get_webview_window("main") {
                    let _ = window.show();
                    let _ = window.unminimize();
                    let _ = window.set_focus();
                }
            }
        }) {
            log::warn!("failed to register quick-switch hotkey '{switch_combo}': {e}");
        } else {
            log::info!("registered global hotkey [Quick Switch Focus]: {switch_combo}");
        }
    }
}

fn setup_tray(app: &AppHandle, shutdown: CancellationToken) -> tauri::Result<()> {
    let show_item = MenuItem::with_id(app, "show", "Open BorderControl", true, None::<&str>)?;
    let toggle_lock_item = MenuItem::with_id(
        app,
        "toggle_lock",
        "Lock / Unlock Cursor to This Screen",
        true,
        None::<&str>,
    )?;
    let release_item = MenuItem::with_id(
        app,
        "release",
        "Emergency Release Cursor",
        true,
        None::<&str>,
    )?;
    let sep = PredefinedMenuItem::separator(app)?;
    let quit_item = MenuItem::with_id(app, "quit", "Quit BorderControl", true, None::<&str>)?;

    let menu = Menu::with_items(
        app,
        &[
            &show_item,
            &toggle_lock_item,
            &release_item,
            &sep,
            &quit_item,
        ],
    )?;

    let mut builder = TrayIconBuilder::with_id("bordercontrol-tray")
        .menu(&menu)
        .tooltip("BorderControl — Software KVM")
        .on_menu_event(move |app, event| match event.id.as_ref() {
            "show" => {
                if let Some(win) = app.get_webview_window("main") {
                    let _ = win.show();
                    let _ = win.unminimize();
                    let _ = win.set_focus();
                }
            }
            "toggle_lock" => {
                let state = app.state::<AppState>();
                let locked = state.daemon.snapshot().capture_locked;
                let _ = state
                    .daemon
                    .send(FrontendRequest::SetCaptureLocked(!locked));
            }
            "release" => {
                let state = app.state::<AppState>();
                let _ = state.daemon.send(FrontendRequest::ReleaseCapture);
            }
            "quit" => {
                shutdown.cancel();
                app.exit(0);
            }
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                let app = tray.app_handle();
                if let Some(win) = app.get_webview_window("main") {
                    if win.is_visible().unwrap_or(false) {
                        let _ = win.set_focus();
                    } else {
                        let _ = win.show();
                        let _ = win.unminimize();
                        let _ = win.set_focus();
                    }
                }
            }
        });

    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    }

    let _tray = builder.build(app)?;
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    platform_setup::wait_if_relaunching();
    log_buffer::init_logger();
    log::info!("starting BorderControl v{}", env!("CARGO_PKG_VERSION"));

    let settings = AppSettings::load();
    let detected_host = detect_local_hostname();
    let local_host = effective_hostname(&settings, &detected_host);
    let local_ips = detect_local_ips();
    let shutdown = CancellationToken::new();

    let discovery = DiscoveryService::new(LocalNodeInfo {
        hostname: local_host.clone(),
        os: current_os_label(),
        kvm_port: DEFAULT_PORT,
        clipboard_port: settings.clipboard_port,
        fingerprint: String::new(),
        enabled: settings.discovery_enabled,
    });
    let clipboard = ClipboardSyncService::new(
        settings.clipboard_sync_enabled,
        settings.clipboard_max_bytes,
        settings.clipboard_port,
        local_host.clone(),
    );
    let settings_arc = Arc::new(RwLock::new(settings.clone()));
    let inventory = NetworkInventory::new();
    let daemon = DaemonBridge::new(
        local_host,
        local_ips,
        Arc::clone(&discovery),
        Arc::clone(&clipboard),
        Arc::clone(&settings_arc),
        shutdown.clone(),
    );

    let setup_shutdown = shutdown.clone();
    let exit_shutdown = shutdown.clone();

    let app = tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            log::info!("second BorderControl launch detected — focusing existing window");
            if let Some(win) = app.get_webview_window("main") {
                let _ = win.show();
                let _ = win.unminimize();
                let _ = win.set_focus();
            }
        }))
        .plugin(tauri_plugin_autostart::init(
            MacosLauncher::LaunchAgent,
            Some(vec!["--minimized"]),
        ))
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .manage(AppState {
            daemon: Arc::clone(&daemon),
            discovery: Arc::clone(&discovery),
            clipboard: Arc::clone(&clipboard),
            settings: Arc::clone(&settings_arc),
            inventory: Arc::clone(&inventory),
            shutdown: shutdown.clone(),
        })
        .invoke_handler(tauri::generate_handler![
            commands::get_snapshot,
            commands::add_client,
            commands::update_client,
            commands::delete_client,
            commands::activate_client,
            commands::set_client_position,
            commands::resolve_client_dns,
            commands::pair_discovered_peer,
            commands::authorize_fingerprint,
            commands::remove_authorized_fingerprint,
            commands::dismiss_connection_attempt,
            commands::set_listen_port,
            commands::enable_capture,
            commands::enable_emulation,
            commands::set_capture_locked,
            commands::release_cursor,
            commands::update_release_bind,
            commands::get_settings,
            commands::update_settings,
            commands::get_autostart,
            commands::set_autostart,
            commands::get_discovered_peers,
            commands::trigger_discovery_scan,
            commands::refresh_local_ips,
            commands::probe_peer_ip,
            commands::configure_windows_firewall,
            commands::get_windows_rdp_shadow_status,
            commands::configure_windows_rdp_shadowing,
            commands::open_macos_accessibility_settings,
            commands::prompt_macos_accessibility,
            commands::relaunch_app,
            commands::relaunch_as_admin,
            commands::get_clipboard_history,
            commands::push_clipboard_now,
            commands::copy_history_item,
            commands::get_logs,
            commands::clear_logs,
            commands::get_network_topology,
            commands::start_lan_scan,
            commands::cancel_lan_scan,
            commands::rescan_network_device,
            commands::save_network_device,
            commands::delete_network_device,
            commands::clear_scanned_devices,
            commands::sync_unifi_os,
            commands::launch_device_action,
        ])
        .setup(move |app| {
            let handle = app.handle().clone();
            log_buffer::attach_app(handle.clone());

            // Prompt macOS TCC Accessibility/Input Monitoring permissions on first launch or post-upgrade
            platform_setup::fire_macos_initial_prompts();

            // Setup native system tray
            if let Err(e) = setup_tray(&handle, setup_shutdown.clone()) {
                log::warn!("system tray unavailable in this desktop session: {e}");
            }

            // Register global hotkeys
            let current_settings = settings_arc.read().clone();
            register_hotkeys(&handle, &current_settings);

            // Start embedded LanMouse KVM daemon + IPC bridge
            Arc::clone(&daemon).start(handle.clone());

            // On macOS, poll AXIsProcessTrusted() to detect live grant/revocation changes
            #[cfg(target_os = "macos")]
            {
                let ax_daemon = Arc::clone(&daemon);
                let ax_handle = handle.clone();
                let ax_shutdown = setup_shutdown.clone();
                tauri::async_runtime::spawn(async move {
                    let initial = platform_setup::macos_accessibility_trusted().unwrap_or(false);
                    let mut last = initial;
                    let mut needs_relaunch = false;
                    let mut tick = tokio::time::interval(std::time::Duration::from_millis(1500));
                    loop {
                        tokio::select! {
                            _ = ax_shutdown.cancelled() => break,
                            _ = tick.tick() => {
                                let current = platform_setup::macos_accessibility_trusted().unwrap_or(false);
                                if current != last {
                                    log::info!("macOS Accessibility permission changed: {last} -> {current}");
                                    if current {
                                        // Granted while running: try re-enabling backends and invite clean relaunch
                                        needs_relaunch = !initial;
                                        let _ = ax_daemon.send(FrontendRequest::EnableEmulation);
                                        let _ = ax_daemon.send(FrontendRequest::EnableCapture);
                                    } else {
                                        log::warn!("macOS Accessibility permission was revoked while running!");
                                    }
                                    ax_daemon.update_macos_accessibility(&ax_handle, current, needs_relaunch);
                                    last = current;
                                }
                            }
                        }
                    }
                });
            }

            // Periodically refresh local LAN IPv4 addresses (handles Wi-Fi/Ethernet changes cleanly)
            let ip_daemon = Arc::clone(&daemon);
            let ip_handle = handle.clone();
            let ip_shutdown = setup_shutdown.clone();
            tauri::async_runtime::spawn(async move {
                let mut tick = tokio::time::interval(std::time::Duration::from_secs(10));
                loop {
                    tokio::select! {
                        _ = ip_shutdown.cancelled() => break,
                        _ = tick.tick() => {
                            ip_daemon.refresh_local_ips(&ip_handle);
                        }
                    }
                }
            });

            // Start LAN auto-discovery + RTT ping/pong
            Arc::clone(&discovery).spawn(
                handle.clone(),
                current_settings.discovery_port,
                setup_shutdown.clone(),
            );

            // Start cross-platform shared clipboard sync
            Arc::clone(&clipboard).spawn(handle.clone(), setup_shutdown.clone());

            // Respect start-minimized preference or --minimized launch flag
            let launched_minimized = std::env::args().any(|a| a == "--minimized");
            if current_settings.start_minimized || launched_minimized {
                if let Some(win) = app.get_webview_window("main") {
                    let _ = win.hide();
                }
            }

            Ok(())
        })
        .on_window_event(move |window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                let state = window.app_handle().state::<AppState>();
                if state.settings.read().minimize_to_tray {
                    api.prevent_close();
                    let _ = window.hide();
                    log::info!("window minimized to system tray");
                } else {
                    exit_shutdown.cancel();
                }
            }
        })
        .build(tauri::generate_context!())
        .expect("error while building BorderControl application");

    app.run(move |_app_handle, event| {
        if let tauri::RunEvent::ExitRequested { .. } | tauri::RunEvent::Exit = event {
            shutdown.cancel();
        }
    });
}
