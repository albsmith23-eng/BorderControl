# BorderControl v2.0

**BorderControl v2.0** combines a modern, cross-platform **Software KVM** (powered by the Rust **LanMouse** DTLS engine) with a **UniFi OS-inspired Interactive Network Topology**, an **Advanced IP & Open-Port LAN Scanner**, and **1-Click Actionable Remote Access Launchers** (RDP, Web Browser, PuTTY SSH/Telnet, VNC, SMB) — packaged in a sleek **Tauri v2** desktop app with native installers for **Windows**, **macOS**, and **Linux**.

---

## Downloads (`v2.0.2`)

Download the installer for your OS from the [**v2.0.2 GitHub Release**](https://github.com/albsmith23-eng/BorderControl/releases/tag/v2.0.2):

| Platform | File | Type |
| :--- | :--- | :--- |
| **Windows 10 / 11 (x64)** | [`BorderControl_2.0.2_x64-setup.exe`](https://github.com/albsmith23-eng/BorderControl/releases/download/v2.0.2/BorderControl_2.0.2_x64-setup.exe) | NSIS Setup Installer *(Recommended — requests Admin for firewall rules & clean upgrade)* |
| **Windows 10 / 11 (x64)** | [`BorderControl_2.0.2_x64_en-US.msi`](https://github.com/albsmith23-eng/BorderControl/releases/download/v2.0.2/BorderControl_2.0.2_x64_en-US.msi) | Windows MSI Installer |
| **Windows 10 / 11 (x64)** | [`BorderControl-windows-x64-portable.exe`](https://github.com/albsmith23-eng/BorderControl/releases/download/v2.0.2/BorderControl-windows-x64-portable.exe) | Standalone Portable `.exe` |
| **macOS (Apple Silicon M1–M4)** | [`BorderControl_2.0.2_aarch64.dmg`](https://github.com/albsmith23-eng/BorderControl/releases/download/v2.0.2/BorderControl_2.0.2_aarch64.dmg) | macOS Disk Image (`.dmg`) |
| **macOS (Intel x64)** | [`BorderControl_2.0.2_x64.dmg`](https://github.com/albsmith23-eng/BorderControl/releases/download/v2.0.2/BorderControl_2.0.2_x64.dmg) | macOS Disk Image (`.dmg`) |
| **Linux (Ubuntu / Debian x64)** | [`BorderControl_2.0.2_amd64.deb`](https://github.com/albsmith23-eng/BorderControl/releases/download/v2.0.2/BorderControl_2.0.2_amd64.deb) | Debian Package (`.deb`) |
| **Linux (Universal x64)** | [`BorderControl_2.0.2_amd64.AppImage`](https://github.com/albsmith23-eng/BorderControl/releases/download/v2.0.2/BorderControl_2.0.2_amd64.AppImage) | Portable AppImage |

---

## What's New in v2.0.2 (Stability, Permissions & Pairing Hardening)
- **No Silent `dummy` Emulation Trap**: Removed automatic fallback to the no-op `dummy` emulation backend when OS permissions are missing or invalidated after a macOS upgrade, and exposed active Capture/Emulation backend names in KVM Layout & Telemetry.
- **Native macOS Permissions Prompt & Live Watcher**: Automatically triggers the macOS Accessibility prompt at launch, detects Accessibility grants/revocations live, provides 1-click **Open Accessibility Settings** & **Relaunch App**, and explains the post-upgrade remove (`−`) / re-add (`+`) flow clearly.
- **Elevated Windows Installer & Clean Upgrades**: NSIS setup now requests Administrator privileges (`perMachine`), cleanly stops any running `bordercontrol.exe` before upgrading, and configures deduplicated Windows Defender Firewall rules (UDP `4242`, UDP `4243`, TCP `4244`, and `bordercontrol.exe`).
- **Single-Instance Enforcement**: Launching BorderControl while it is already running (or hidden in the system tray) focuses the existing window instead of spawning duplicate processes.
- **1-Click "Trust Only (Receive Input)"**: Pair a secondary Mac or PC purely as a receiving client without binding an outgoing host edge or manually copying SHA-256 DTLS fingerprints.
- **Version Mismatch & DNS Diagnostics**: Highlights peer version mismatches in KVM Radar, deduplicates same-edge stale entries on pairing, and adds 1-click **Use IP Only** and **Relaunch as Administrator** (for clicking inside elevated Windows / UAC prompts).

---

## What's New in v2.0

### UniFi OS-Style Interactive Network Topology
- **Live Hierarchical SVG Topology Map**: Visualizes your entire network from **Gateway / Router → Switches & Access Points → VM Hosts / Servers / NAS → VMs, PCs & Printers** with curved wired/Wi-Fi uplink edges, switch port labels, online LEDs, latency badges, and zoom controls.
- **Direct UniFi OS Server Integration**: Connect directly to a local **UniFi OS Console (UDM Pro/SE, UCG, Cloud Key)** or self-hosted UniFi Network Server using an **API Key (`X-API-KEY`)** or local admin credentials (supports self-signed local TLS certificates) to pull real switch port mappings, AP clients, and device uplinks.
- **Works Standalone Too**: Even without a UniFi controller, BorderControl automatically detects your default gateway, runs fast concurrent LAN sweeps, and builds a clean, editable topology tree.

### Advanced IP & Open-Port LAN Scanner
- **Fast Concurrent Subnet Sweep**: Scans any CIDR (`192.168.1.0/24`), dash range (`192.168.1.1-254`), or single IP, enriching hosts with OS ARP table **MAC addresses** and built-in **OUI Manufacturer/Vendor** identification (Ubiquiti, Cisco, MikroTik, Dell, HP, Brother, VMware, Proxmox/QEMU, Synology, Apple, Intel, etc.).
- **Open Port Inspection**: Automatically probes `22` (SSH), `23` (Telnet), `80`/`443`/`8080`/`8443`/`9090` (Web Admin), `445` (SMB), `515`/`631`/`9100` (Printers), `3389` (RDP), `5900` (VNC), `8006` (Proxmox VE), and `4242`/`4243` (KVM).
- **Custom Inventory Management**: Manually add, categorize, reparent, or rescan **Switches, Routers, Access Points, VM Hosts, VMs, PCs, Servers, Printers, NAS, and Peripherals** (persisted automatically to `inventory.json`).

### Actionable 1-Click Remote Access Launchers
Every device in **Network Topology** and **LAN Scanner** surfaces smart context-aware connection buttons based on its open ports and role:
- **RDP (`:3389`)** for VMs, Servers, and PCs → launches Windows `mstsc.exe` (or macOS RDP / Linux Remmina & FreeRDP)
- **Web Access (`:80`, `:443`, `:8006`, `:8080`, `:8443`, `:9090`, `:631`)** for Printers, VM Hosts (Proxmox VE / ESXi), Routers, UniFi OS, and NAS → opens directly in your default browser
- **PuTTY SSH (`:22`) & PuTTY Telnet (`:23`)** for Switches, Routers, and Linux hosts → launches `putty.exe -ssh` / `putty.exe -telnet` (auto-detects PuTTY or uses your custom path in Settings, with automatic Windows Terminal / OpenSSH fallback)
- **VNC (`:5900`)** & **SMB File Shares (`:445`)** → opens directly in VNC viewer or Windows Explorer (`\\ip`)

---

## Core Software KVM Features
- **Visual Drag-and-Drop KVM Layout**: Bind remote Windows/macOS/Linux machines to Left, Right, Top, or Bottom screen edges (100% wire-compatible with upstream LanMouse over DTLS `UDP :4242`).
- **KVM Auto-Discovery Radar**: Multi-NIC broadcast + multicast discovery (`UDP :4243`), Direct Peer IP Probe, 1-Click **Trust Only (Receive)**, and Windows Firewall rule setup.
- **Shared Clipboard Sync**: Fingerprint-verified text sync (`TCP :4244`) with transfer history.
- **System Tray, Autostart & Global Hotkeys**: Minimize to tray, launch at login, Lock Cursor (`Ctrl+Shift+L`), Emergency Release (`Ctrl+Shift+R`), and Focus Window (`Ctrl+Shift+S`).

---

## Installation Steps

### Windows 10 / 11
1. Download [`BorderControl_2.0.2_x64-setup.exe`](https://github.com/albsmith23-eng/BorderControl/releases/download/v2.0.2/BorderControl_2.0.2_x64-setup.exe).
2. Double-click the installer and approve the Administrator (UAC) prompt. If Windows Defender SmartScreen displays *"Windows protected your PC"*, click **More info → Run anyway**.
3. The installer automatically closes any running BorderControl instance (for clean upgrades) and configures Windows Defender Firewall rules for UDP `4242`, UDP `4243`, and TCP `4244`.
4. *(Optional)* If you want to click inside Administrator/UAC prompts on a receiving Windows PC, click **Relaunch as Admin** in **Settings** or **KVM Layout**.
5. *(Optional)* Install [PuTTY](https://www.putty.org/) for 1-click SSH & Telnet switching from Network Topology / LAN Scanner.

### macOS (Apple Silicon & Intel)
1. Download [`BorderControl_2.0.2_aarch64.dmg`](https://github.com/albsmith23-eng/BorderControl/releases/download/v2.0.2/BorderControl_2.0.2_aarch64.dmg) (Apple Silicon) or [`BorderControl_2.0.2_x64.dmg`](https://github.com/albsmith23-eng/BorderControl/releases/download/v2.0.2/BorderControl_2.0.2_x64.dmg) (Intel).
2. Drag **BorderControl.app** into **Applications**, then clear quarantine in Terminal:
   ```bash
   xattr -cr /Applications/BorderControl.app
   ```
3. Launch **BorderControl**. It will automatically prompt for **Accessibility** permission (and display a 1-click **Open Accessibility Settings** & **Relaunch App** banner if needed).
   - *Upgrading in place?* macOS invalidates old Accessibility entries when an app binary changes: quit BorderControl, click `−` to remove the old entry in **System Settings → Privacy & Security → Accessibility**, click `+` to re-add `/Applications/BorderControl.app`, then launch.

### Linux (Ubuntu / Debian / Wayland / X11)
```bash
wget https://github.com/albsmith23-eng/BorderControl/releases/download/v2.0.2/BorderControl_2.0.2_amd64.deb
sudo apt update && sudo apt install ./BorderControl_2.0.2_amd64.deb
bordercontrol
```
Or use the universal AppImage (`chmod +x BorderControl_2.0.2_amd64.AppImage && ./BorderControl_2.0.2_amd64.AppImage`).

---

## Building From Source
```bash
git clone https://github.com/albsmith23-eng/BorderControl.git
cd BorderControl
npm install
npm run tauri dev       # Development mode
npm run tauri build     # Build native release installer
```

---

## Attribution & License
Built on the open-source [LanMouse](https://github.com/feschber/lan-mouse) Rust KVM engine by Ferdinand Schober and contributors. Licensed under **GNU GPL v3.0 or later (`GPL-3.0-or-later`)**.
