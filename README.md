# BorderControl v2.0

**BorderControl v2.0** combines a modern, cross-platform **Software KVM** (powered by the Rust **LanMouse** DTLS engine) with a **UniFi OS-inspired Interactive Network Topology**, an **Advanced IP & Open-Port LAN Scanner**, and **1-Click Actionable Remote Access Launchers** (RDP, Web Browser, PuTTY SSH/Telnet, VNC, SMB) — packaged in a sleek **Tauri v2** desktop app with native installers for **Windows**, **macOS**, and **Linux**.

---

## Downloads (`v2.0.1`)

Download the installer for your OS from the [**v2.0.1 GitHub Release**](https://github.com/albsmith23-eng/BorderControl/releases/tag/v2.0.1):

| Platform | File | Type |
| :--- | :--- | :--- |
| **Windows 10 / 11 (x64)** | [`BorderControl_2.0.1_x64-setup.exe`](https://github.com/albsmith23-eng/BorderControl/releases/download/v2.0.1/BorderControl_2.0.1_x64-setup.exe) | NSIS Setup Installer *(Recommended)* |
| **Windows 10 / 11 (x64)** | [`BorderControl_2.0.1_x64_en-US.msi`](https://github.com/albsmith23-eng/BorderControl/releases/download/v2.0.1/BorderControl_2.0.1_x64_en-US.msi) | Windows MSI Installer |
| **Windows 10 / 11 (x64)** | [`BorderControl-windows-x64-portable.exe`](https://github.com/albsmith23-eng/BorderControl/releases/download/v2.0.1/BorderControl-windows-x64-portable.exe) | Standalone Portable `.exe` |
| **macOS (Apple Silicon M1–M4)** | [`BorderControl_2.0.1_aarch64.dmg`](https://github.com/albsmith23-eng/BorderControl/releases/download/v2.0.1/BorderControl_2.0.1_aarch64.dmg) | macOS Disk Image (`.dmg`) |
| **macOS (Intel x64)** | [`BorderControl_2.0.1_x64.dmg`](https://github.com/albsmith23-eng/BorderControl/releases/download/v2.0.1/BorderControl_2.0.1_x64.dmg) | macOS Disk Image (`.dmg`) |
| **Linux (Ubuntu / Debian x64)** | [`BorderControl_2.0.1_amd64.deb`](https://github.com/albsmith23-eng/BorderControl/releases/download/v2.0.1/BorderControl_2.0.1_amd64.deb) | Debian Package (`.deb`) |
| **Linux (Universal x64)** | [`BorderControl_2.0.1_amd64.AppImage`](https://github.com/albsmith23-eng/BorderControl/releases/download/v2.0.1/BorderControl_2.0.1_amd64.AppImage) | Portable AppImage |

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
- **KVM Auto-Discovery Radar**: Multi-NIC broadcast + multicast discovery (`UDP :4243`), Direct Peer IP Probe, and 1-Click Windows Firewall rule setup.
- **Shared Clipboard Sync**: Fingerprint-verified text sync (`TCP :4244`) with transfer history.
- **System Tray, Autostart & Global Hotkeys**: Minimize to tray, launch at login, Lock Cursor (`Ctrl+Shift+L`), Emergency Release (`Ctrl+Shift+R`), and Focus Window (`Ctrl+Shift+S`).

---

## Installation Steps

### Windows 10 / 11
1. Download [`BorderControl_2.0.1_x64-setup.exe`](https://github.com/albsmith23-eng/BorderControl/releases/download/v2.0.1/BorderControl_2.0.1_x64-setup.exe) (if upgrading from v1.x, quit the running app from the system tray first).
2. Double-click the installer. If Windows Defender SmartScreen displays *"Windows protected your PC"*, click **More info → Run anyway**.
3. Follow the installer wizard. Choose **Install for all users** to automatically configure Windows Firewall rules (or click **Allow Firewall Ports** inside the app later).
4. *(Optional)* Install [PuTTY](https://www.putty.org/) for 1-click SSH & Telnet switching from Network Topology / LAN Scanner (or configure a custom `putty.exe` path in **Settings**).

### macOS (Apple Silicon & Intel)
1. Download [`BorderControl_2.0.1_aarch64.dmg`](https://github.com/albsmith23-eng/BorderControl/releases/download/v2.0.1/BorderControl_2.0.1_aarch64.dmg) (Apple Silicon) or [`BorderControl_2.0.1_x64.dmg`](https://github.com/albsmith23-eng/BorderControl/releases/download/v2.0.1/BorderControl_2.0.1_x64.dmg) (Intel).
2. Drag **BorderControl.app** into **Applications**, then clear quarantine in Terminal:
   ```bash
   xattr -cr /Applications/BorderControl.app
   ```
3. Grant **Accessibility** permission in **System Settings → Privacy & Security → Accessibility**.

### Linux (Ubuntu / Debian / Wayland / X11)
```bash
wget https://github.com/albsmith23-eng/BorderControl/releases/download/v2.0.1/BorderControl_2.0.1_amd64.deb
sudo apt update && sudo apt install ./BorderControl_2.0.1_amd64.deb
bordercontrol
```
Or use the universal AppImage (`chmod +x BorderControl_2.0.1_amd64.AppImage && ./BorderControl_2.0.1_amd64.AppImage`).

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
