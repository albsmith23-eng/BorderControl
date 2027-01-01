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
        "rdp" => launch_rdp(target_ip, port.unwrap_or(3389)),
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
