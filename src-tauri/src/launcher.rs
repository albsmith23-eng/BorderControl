use crate::settings::AppSettings;
use std::path::Path;
use std::process::Command;

#[cfg(windows)]
use std::os::windows::process::CommandExt;

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

/// Launches the appropriate external application (RDP, Web Browser, PuTTY SSH/Telnet, VNC, SMB) for a target host.
pub fn launch_action(
    action: &str,
    ip: &str,
    port: Option<u16>,
    username: Option<&str>,
    settings: &AppSettings,
) -> Result<String, String> {
    let target_ip = ip.trim();
    if target_ip.is_empty() {
        return Err("Target IP address is empty".to_string());
    }

    match action.to_lowercase().as_str() {
        "rdp" => {
            if cfg!(target_os = "windows") && settings.rdp_shadow_enabled {
                launch_rdp_shadow(
                    target_ip,
                    port.unwrap_or(3389),
                    settings.rdp_shadow_control,
                    settings.rdp_shadow_no_consent,
                )
            } else {
                launch_rdp(target_ip, port.unwrap_or(3389))
            }
        }
        "rdp_shadow" => launch_rdp_shadow(
            target_ip,
            port.unwrap_or(3389),
            true,
            settings.rdp_shadow_no_consent,
        ),
        "rdp_view" => launch_rdp_shadow(
            target_ip,
            port.unwrap_or(3389),
            false,
            settings.rdp_shadow_no_consent,
        ),
        "rdp_standard" => launch_rdp(target_ip, port.unwrap_or(3389)),
        "http" => launch_web(&format_web_url("http", target_ip, port.unwrap_or(80))),
        "https" | "web" => {
            let p = port.unwrap_or(443);
            let scheme = if matches!(p, 80 | 8080 | 631) {
                "http"
            } else {
                "https"
            };
            launch_web(&format_web_url(scheme, target_ip, p))
        }
        "ssh" => launch_putty_or_ssh(target_ip, port.unwrap_or(22), username, settings, false),
        "telnet" => launch_putty_or_ssh(target_ip, port.unwrap_or(23), username, settings, true),
        "vnc" => launch_web(&format!("vnc://{target_ip}:{}", port.unwrap_or(5900))),
        "smb" => launch_smb(target_ip),
        other => Err(format!("Unsupported launch action: '{other}'")),
    }
}

fn format_web_url(scheme: &str, ip: &str, port: u16) -> String {
    if (scheme == "http" && port == 80) || (scheme == "https" && port == 443) {
        format!("{scheme}://{ip}")
    } else {
        format!("{scheme}://{ip}:{port}")
    }
}

fn launch_rdp(ip: &str, port: u16) -> Result<String, String> {
    let target = if port == 3389 {
        ip.to_string()
    } else {
        format!("{ip}:{port}")
    };

    #[cfg(target_os = "windows")]
    {
        Command::new("mstsc.exe")
            .arg(format!("/v:{target}"))
            .spawn()
            .map_err(|e| format!("Failed to launch Windows Remote Desktop (mstsc.exe): {e}"))?;
        log::info!("launched RDP session to {target}");
        Ok(format!("Launched Remote Desktop (mstsc) → {target}"))
    }

    #[cfg(target_os = "macos")]
    {
        let uri = format!("rdp://full%20address=s:{target}");
        Command::new("open")
            .arg(&uri)
            .spawn()
            .map_err(|e| format!("Failed to open RDP client on macOS: {e}"))?;
        Ok(format!("Opened RDP session → {target}"))
    }

    #[cfg(all(unix, not(target_os = "macos")))]
    {
        for (bin, args) in [
            ("remmina", vec!["-c".to_string(), format!("rdp://{target}")]),
            ("xfreerdp3", vec![format!("/v:{target}")]),
            ("xfreerdp", vec![format!("/v:{target}")]),
        ] {
            if Command::new(bin).args(&args).spawn().is_ok() {
                return Ok(format!("Launched {bin} RDP → {target}"));
            }
        }
        Err(format!(
            "No RDP client found on Linux. Install remmina or freerdp to connect to {target}."
        ))
    }
}

/// Parses `qwinsta /server:<host>` output and returns the active Windows session ID,
/// preferring the active local `console` session so RDP Shadow attaches to the logged-in user.
pub fn parse_qwinsta_active_session_id(output: &str) -> Option<u32> {
    let mut fallback_active: Option<u32> = None;

    for raw_line in output.lines() {
        let line = raw_line.trim().trim_start_matches('>');
        if line.is_empty() || line.starts_with("SESSIONNAME") {
            continue;
        }
        let tokens: Vec<&str> = line.split_whitespace().collect();
        if tokens.len() < 3 {
            continue;
        }
        // Locate the "Active" state token; session ID is always the numeric token right before it.
        if let Some(active_idx) = tokens
            .iter()
            .position(|t| t.eq_ignore_ascii_case("Active"))
        {
            if active_idx > 0 {
                if let Ok(session_id) = tokens[active_idx - 1].parse::<u32>() {
                    if tokens[0].eq_ignore_ascii_case("console") {
                        return Some(session_id);
                    }
                    if fallback_active.is_none() {
                        fallback_active = Some(session_id);
                    }
                }
            }
        }
    }

    fallback_active
}

#[cfg(target_os = "windows")]
fn query_windows_active_session_id(ip: &str) -> Option<u32> {
    let mut cmd = Command::new("qwinsta");
    cmd.arg(format!("/server:{ip}"))
        .creation_flags(CREATE_NO_WINDOW);
    let out = cmd.output().ok()?;
    if !out.status.success() {
        return None;
    }
    let stdout = String::from_utf8_lossy(&out.stdout);
    parse_qwinsta_active_session_id(&stdout)
}

/// Launches Windows RDP Session Shadowing (`mstsc /v:<target> /shadow:<id>`) so the active
/// local user on the remote Windows machine is NOT booted out of their desktop session.
fn launch_rdp_shadow(
    ip: &str,
    port: u16,
    control: bool,
    no_consent: bool,
) -> Result<String, String> {
    let target = if port == 3389 {
        ip.to_string()
    } else {
        format!("{ip}:{port}")
    };

    #[cfg(target_os = "windows")]
    {
        let detected = query_windows_active_session_id(ip);
        let (session_id, was_detected) = match detected {
            Some(id) => (id, true),
            None => (1, false),
        };

        let mut args = vec![
            format!("/v:{target}"),
            format!("/shadow:{session_id}"),
        ];
        if control {
            args.push("/control".to_string());
        }
        if no_consent {
            args.push("/noConsentPrompt".to_string());
        }

        Command::new("mstsc.exe")
            .args(&args)
            .spawn()
            .map_err(|e| format!("Failed to launch Windows RDP Shadow (mstsc.exe): {e}"))?;

        let mode_label = if control { "Control" } else { "View-Only" };
        log::info!(
            "launched RDP Shadow ({mode_label}, session #{session_id}, detected={was_detected}, no_consent={no_consent}) → {target}"
        );

        if was_detected {
            Ok(format!(
                "Launched RDP Shadow ({mode_label}, session #{session_id}) → {target} — active user stays signed in"
            ))
        } else {
            Ok(format!(
                "Launched RDP Shadow ({mode_label}, session #1) → {target} — ensure RDP Session Shadowing is enabled on the remote PC"
            ))
        }
    }

    #[cfg(not(target_os = "windows"))]
    {
        let _ = (control, no_consent);
        let msg = launch_rdp(ip, port)?;
        Ok(format!(
            "{msg} (RDP Shadowing is native to Windows mstsc; opened standard RDP client)"
        ))
    }
}

fn launch_web(url: &str) -> Result<String, String> {
    #[cfg(target_os = "windows")]
    {
        Command::new("cmd")
            .args(["/C", "start", "", url])
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()
            .map_err(|e| format!("Failed to open browser for {url}: {e}"))?;
    }

    #[cfg(target_os = "macos")]
    {
        Command::new("open")
            .arg(url)
            .spawn()
            .map_err(|e| format!("Failed to open {url}: {e}"))?;
    }

    #[cfg(all(unix, not(target_os = "macos")))]
    {
        Command::new("xdg-open")
            .arg(url)
            .spawn()
            .map_err(|e| format!("Failed to open {url}: {e}"))?;
    }

    log::info!("opened web access → {url}");
    Ok(format!("Opened {url}"))
}

fn find_putty_binary(settings: &AppSettings) -> Option<String> {
    if let Some(custom) = settings
        .putty_path
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        if Path::new(custom).exists() {
            return Some(custom.to_string());
        }
    }

    #[cfg(target_os = "windows")]
    {
        for candidate in [
            r"C:\Program Files\PuTTY\putty.exe",
            r"C:\Program Files (x86)\PuTTY\putty.exe",
        ] {
            if Path::new(candidate).exists() {
                return Some(candidate.to_string());
            }
        }
        // Check PATH via `where putty`
        let mut cmd = Command::new("where");
        cmd.arg("putty").creation_flags(CREATE_NO_WINDOW);
        if let Ok(out) = cmd.output() {
            if out.status.success() {
                if let Some(first) = String::from_utf8_lossy(&out.stdout).lines().next() {
                    let trimmed = first.trim();
                    if !trimmed.is_empty() {
                        return Some(trimmed.to_string());
                    }
                }
            }
        }
        None
    }

    #[cfg(not(target_os = "windows"))]
    {
        if let Ok(out) = Command::new("which").arg("putty").output() {
            if out.status.success() {
                let p = String::from_utf8_lossy(&out.stdout).trim().to_string();
                if !p.is_empty() {
                    return Some(p);
                }
            }
        }
        None
    }
}

fn launch_putty_or_ssh(
    ip: &str,
    port: u16,
    username: Option<&str>,
    settings: &AppSettings,
    is_telnet: bool,
) -> Result<String, String> {
    let proto_label = if is_telnet { "Telnet" } else { "SSH" };
    let target = match username.map(str::trim).filter(|s| !s.is_empty()) {
        Some(u) if !is_telnet => format!("{u}@{ip}"),
        _ => ip.to_string(),
    };

    // Prefer PuTTY when available (primary choice for Windows SSH/Telnet)
    if let Some(putty) = find_putty_binary(settings) {
        let mut cmd = Command::new(&putty);
        if is_telnet {
            cmd.args(["-telnet", ip, "-P", &port.to_string()]);
        } else {
            cmd.args(["-ssh", &target, "-P", &port.to_string()]);
        }
        cmd.spawn()
            .map_err(|e| format!("Failed to start PuTTY ({putty}): {e}"))?;
        log::info!("launched PuTTY ({proto_label}) → {target}:{port}");
        return Ok(format!("Launched PuTTY ({proto_label}) → {target}:{port}"));
    }

    // Platform native terminal fallback when PuTTY isn't installed
    #[cfg(target_os = "windows")]
    {
        if is_telnet {
            Command::new("cmd")
                .args(["/C", "start", "telnet", ip, &port.to_string()])
                .creation_flags(CREATE_NO_WINDOW)
                .spawn()
                .map_err(|_| {
                    "PuTTY was not found. Install PuTTY (or set its path in Settings) for Telnet."
                        .to_string()
                })?;
            return Ok(format!(
                "PuTTY not found — opened Windows Telnet → {ip}:{port}"
            ));
        }
        // Try Windows Terminal, then cmd start ssh
        if Command::new("wt.exe")
            .args(["ssh", &target, "-p", &port.to_string()])
            .spawn()
            .is_ok()
        {
            return Ok(format!(
                "PuTTY not found — launched Windows Terminal SSH → {target}:{port}"
            ));
        }
        Command::new("cmd")
            .args(["/C", "start", "ssh", &target, "-p", &port.to_string()])
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()
            .map_err(|e| format!("Neither PuTTY nor ssh.exe could be launched: {e}"))?;
        Ok(format!(
            "PuTTY not found — launched OpenSSH → {target}:{port}"
        ))
    }

    #[cfg(target_os = "macos")]
    {
        let script = if is_telnet {
            format!("tell application \"Terminal\" to do script \"telnet {ip} {port}\"")
        } else {
            format!("tell application \"Terminal\" to do script \"ssh {target} -p {port}\"")
        };
        Command::new("osascript")
            .args(["-e", &script])
            .spawn()
            .map_err(|e| format!("Failed to open macOS Terminal: {e}"))?;
        Ok(format!("Opened Terminal ({proto_label}) → {target}:{port}"))
    }

    #[cfg(all(unix, not(target_os = "macos")))]
    {
        let shell_cmd = if is_telnet {
            format!("telnet {ip} {port}")
        } else {
            format!("ssh {target} -p {port}")
        };
        for (term, flag) in [
            ("x-terminal-emulator", "-e"),
            ("gnome-terminal", "--"),
            ("konsole", "-e"),
            ("alacritty", "-e"),
        ] {
            if Command::new(term).args([flag, "sh", "-c", &shell_cmd]).spawn().is_ok() {
                return Ok(format!("Launched {term} ({proto_label}) → {target}:{port}"));
            }
        }
        Err(format!(
            "No terminal or PuTTY found. Run manually: {shell_cmd}"
        ))
    }
}

fn launch_smb(ip: &str) -> Result<String, String> {
    #[cfg(target_os = "windows")]
    {
        Command::new("explorer.exe")
            .arg(format!(r"\\{ip}"))
            .spawn()
            .map_err(|e| format!("Failed to open SMB share \\\\{ip}: {e}"))?;
        Ok(format!(r"Opened Windows Explorer → \\{ip}"))
    }
    #[cfg(not(target_os = "windows"))]
    {
        launch_web(&format!("smb://{ip}"))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_qwinsta_console_and_rdp_sessions() {
        let sample = "\
 SESSIONNAME       USERNAME                 ID  STATE   TYPE        DEVICE
 services                                    0  Disc
>console           Tech                      1  Active
 rdp-tcp#4         Admin                     2  Active
                   rdp-tcp               65536  Listen
";
        assert_eq!(parse_qwinsta_active_session_id(sample), Some(1));

        let rdp_only = "\
 SESSIONNAME       USERNAME                 ID  STATE   TYPE        DEVICE
 services                                    0  Disc
 rdp-tcp#7         WorkUser                  3  Active
";
        assert_eq!(parse_qwinsta_active_session_id(rdp_only), Some(3));
        assert_eq!(parse_qwinsta_active_session_id("no active sessions"), None);
    }
}
