# BorderControl v1.0

**BorderControl** is a modern, cross-platform Software KVM (mouse, keyboard, and clipboard sharing over LAN) powered by the Rust **LanMouse** engine with a sleek **Tauri v2** desktop interface and native installers for **Windows**, **macOS**, and **Linux**.

Glide your mouse and keyboard seamlessly across screen borders between Windows, macOS, and Linux machines — zero GTK runtime bloat on Windows/macOS, end-to-end **DTLS 1.2** encryption, and 100% wire compatibility with upstream [LanMouse](https://github.com/feschber/lan-mouse).

---

## Downloads (`v1.0.0`)

Grab the installer for your operating system from the [**v1.0.0 GitHub Release**](https://github.com/albsmith23-eng/BorderControl/releases/tag/v1.0.0):

| Platform | File | Type | Size |
| :--- | :--- | :--- | ---: |
| **Windows 10 / 11 (x64)** | [`BorderControl_1.0.0_x64-setup.exe`](https://github.com/albsmith23-eng/BorderControl/releases/download/v1.0.0/BorderControl_1.0.0_x64-setup.exe) | NSIS Setup Installer *(Recommended)* | 3.2 MB |
| **Windows 10 / 11 (x64)** | [`BorderControl_1.0.0_x64_en-US.msi`](https://github.com/albsmith23-eng/BorderControl/releases/download/v1.0.0/BorderControl_1.0.0_x64_en-US.msi) | Windows MSI Installer | 4.4 MB |
| **Windows 10 / 11 (x64)** | [`BorderControl-windows-x64-portable.exe`](https://github.com/albsmith23-eng/BorderControl/releases/download/v1.0.0/BorderControl-windows-x64-portable.exe) | Standalone Portable `.exe` | 11.4 MB |
| **macOS (Apple Silicon M1–M4)** | [`BorderControl_1.0.0_aarch64.dmg`](https://github.com/albsmith23-eng/BorderControl/releases/download/v1.0.0/BorderControl_1.0.0_aarch64.dmg) | macOS Disk Image (`.dmg`) | 7.3 MB |
| **macOS (Intel x64)** | [`BorderControl_1.0.0_x64.dmg`](https://github.com/albsmith23-eng/BorderControl/releases/download/v1.0.0/BorderControl_1.0.0_x64.dmg) | macOS Disk Image (`.dmg`) | 7.4 MB |
| **Linux (Ubuntu / Debian x64)** | [`BorderControl_1.0.0_amd64.deb`](https://github.com/albsmith23-eng/BorderControl/releases/download/v1.0.0/BorderControl_1.0.0_amd64.deb) | Debian Package (`.deb`) | 5.7 MB |
| **Linux (Universal x64)** | [`BorderControl_1.0.0_amd64.AppImage`](https://github.com/albsmith23-eng/BorderControl/releases/download/v1.0.0/BorderControl_1.0.0_amd64.AppImage) | Portable AppImage | 84.0 MB |

---

## Installation Steps

### Windows 10 / 11

#### Option A: Modern Setup Installer *(Recommended)*
1. Download [`BorderControl_1.0.0_x64-setup.exe`](https://github.com/albsmith23-eng/BorderControl/releases/download/v1.0.0/BorderControl_1.0.0_x64-setup.exe).
2. Double-click the installer.
   > **Windows SmartScreen note:** Because this is an unsigned open-source release, Windows Defender SmartScreen may display *"Windows protected your PC"*. Click **More info** → **Run anyway**.
3. Follow the installer wizard. Choose **Install for all users** if you want the installer to automatically add Windows Defender Firewall rules for UDP `4242`, UDP `4243`, and TCP `4244`.
4. Launch **BorderControl** from the Start Menu.
5. *(Optional)* In **Settings**, toggle **Launch Automatically at Login** and **Minimize to System Tray on Close**.

#### Option B: Standalone Portable `.exe`
1. Download [`BorderControl-windows-x64-portable.exe`](https://github.com/albsmith23-eng/BorderControl/releases/download/v1.0.0/BorderControl-windows-x64-portable.exe) anywhere on your PC and double-click to run.
2. When Windows Firewall prompts for network access, allow **Private networks**. Or run PowerShell as Administrator to open the ports manually:
   ```powershell
   netsh advfirewall firewall add rule name="BorderControl KVM (UDP 4242)" dir=in action=allow protocol=UDP localport=4242 profile=private
   netsh advfirewall firewall add rule name="BorderControl Discovery (UDP 4243)" dir=in action=allow protocol=UDP localport=4243 profile=private
   netsh advfirewall firewall add rule name="BorderControl Clipboard (TCP 4244)" dir=in action=allow protocol=TCP localport=4244 profile=private
   ```

---

### macOS (Apple Silicon & Intel)

1. Download the `.dmg` for your Mac:
   - **Apple Silicon (M1/M2/M3/M4)**: [`BorderControl_1.0.0_aarch64.dmg`](https://github.com/albsmith23-eng/BorderControl/releases/download/v1.0.0/BorderControl_1.0.0_aarch64.dmg)
   - **Intel Mac**: [`BorderControl_1.0.0_x64.dmg`](https://github.com/albsmith23-eng/BorderControl/releases/download/v1.0.0/BorderControl_1.0.0_x64.dmg)
2. Open the `.dmg` and drag **BorderControl.app** into your **Applications** folder.
3. Because the app is not Apple-notarized yet, clear the macOS quarantine attribute in Terminal before first launch:
   ```bash
   xattr -cr /Applications/BorderControl.app
   ```
4. Launch **BorderControl** and grant **Accessibility** permission so it can capture and inject cursor/keyboard events:
   - Open **System Settings → Privacy & Security → Accessibility**
   - Enable **BorderControl** (restart BorderControl if prompted).

---

### Linux (Ubuntu / Debian / Arch / Fedora / Wayland / X11)

#### Option A: `.deb` Package (Ubuntu / Debian / Pop!_OS / Mint)
```bash
wget https://github.com/albsmith23-eng/BorderControl/releases/download/v1.0.0/BorderControl_1.0.0_amd64.deb
sudo apt update
sudo apt install ./BorderControl_1.0.0_amd64.deb
bordercontrol
```

#### Option B: Universal `.AppImage` (Any Distro)
```bash
wget https://github.com/albsmith23-eng/BorderControl/releases/download/v1.0.0/BorderControl_1.0.0_amd64.AppImage
chmod +x BorderControl_1.0.0_amd64.AppImage
./BorderControl_1.0.0_amd64.AppImage
```

#### Linux Firewall & Display Notes
- **UFW Firewall** (if enabled):
  ```bash
  sudo ufw allow 4242/udp comment "BorderControl KVM"
  sudo ufw allow 4243/udp comment "BorderControl Discovery"
  sudo ufw allow 4244/tcp comment "BorderControl Clipboard"
  ```
- **Wayland**: Automatically uses `libei` / `xdg-desktop-portal` (GNOME 45+, KDE Plasma 6.1+) or `wlroots` `layer-shell` + virtual pointer/keyboard protocols (Hyprland, Sway, River). Accept the desktop portal permission dialog on first run.
- **X11**: Uses `XTest` / X11 emulation automatically.

---

## First-Time Pairing & Usage

1. Launch **BorderControl** on two or more computers on the same local network.
2. Open **LAN Radar** in the left sidebar — nearby BorderControl machines appear automatically with their OS badge and live RTT ping.
3. Click **Left**, **Right**, **Top**, or **Bottom** on a discovered machine (or drag it from the **Nearby Unpaired Devices** tray directly onto an edge in **Layout Map**) to **1-click authorize its DTLS key and bind that screen edge**.
4. Repeat on the second machine using the **opposite edge** (for example: Machine A → **Right**, Machine B → **Left**).
5. Glide your mouse past the configured screen border — control transfers seamlessly!

### Pairing with Upstream Stock LanMouse
BorderControl is 100% wire-compatible with upstream `lan-mouse` over **UDP 4242**:
1. Open **Security & Keys** in BorderControl to copy your local SHA-256 DTLS fingerprint.
2. Authorize that fingerprint in upstream LanMouse (and paste LanMouse's fingerprint into BorderControl's **Authorize Key Manually** form).
3. Add the host IP/hostname on any edge in **Layout Map**.

---

## Features & Default Hotkeys

- **Visual Drag-and-Drop Screen Topology**: Drag machines between `Left`, `Right`, `Top`, and `Bottom` edges, click any node to edit hostname/IPs/port/enter-leave shell hooks, and view live cursor location.
- **LAN Auto-Discovery & 1-Click Pairing**: Automatic UDP beacon discovery (`UDP :4243`) with continuous RTT latency probing.
- **DTLS 1.2 Encryption**: Zero-trust peer authorization with SHA-256 visual fingerprint identicons (`UDP :4242`).
- **Shared Clipboard Sync**: Automatic text sync across paired BorderControl peers (`TCP :4244`), verified against authorized DTLS fingerprints, with in-memory transfer history and manual push.
- **System Tray & Autostart**: Minimizes cleanly to the system tray on close and supports native launch-at-login.
- **Live Telemetry & Log Console**: Real-time subsystem health indicators, per-peer RTT latency sparklines, and a searchable/filterable engine log viewer.

### Default Hotkeys *(customizable in the Hotkeys tab)*
| Action | Default Shortcut |
| :--- | :--- |
| **Lock / Unlock Cursor to Current Screen** | `Ctrl+Shift+L` (`Cmd+Shift+L` on macOS) |
| **Emergency Release Cursor** | `Ctrl+Shift+R` (`Cmd+Shift+R` on macOS) |
| **Focus BorderControl Window** | `Ctrl+Shift+S` (`Cmd+Shift+S` on macOS) |
| **Low-Level Capture Release Chord** | `LeftCtrl + LeftShift + LeftSuper + LeftAlt` |

---

## Network Ports

| Port | Protocol | Purpose |
| :--- | :--- | :--- |
| `4242` | UDP | Encrypted DTLS 1.2 mouse & keyboard events (LanMouse protocol) |
| `4243` | UDP | LAN Auto-Discovery broadcast beacon & RTT latency ping/pong |
| `4244` | TCP | Fingerprint-verified shared clipboard text sync |

---

## Building From Source

### Prerequisites
- [Rust stable toolchain](https://rustup.rs/)
- [Node.js 22+](https://nodejs.org/)
- Platform build dependencies:
  - **Windows**: Visual Studio 2022 C++ Build Tools (WebView2 is preinstalled on Windows 10/11)
  - **macOS**: Xcode Command Line Tools (`xcode-select --install`)
  - **Linux (Ubuntu/Debian)**:
    ```bash
    sudo apt-get update
    sudo apt-get install -y libwebkit2gtk-4.1-dev libayatana-appindicator3-dev librsvg2-dev patchelf libx11-dev libxtst-dev libxdo-dev libssl-dev
    ```

### Run & Package
```bash
git clone https://github.com/albsmith23-eng/BorderControl.git
cd BorderControl
npm install
npm run tauri dev       # Launch live dev app
npm run tauri build     # Build native release installer for your OS
```

---

## Attribution & License

BorderControl is built upon the open-source [LanMouse](https://github.com/feschber/lan-mouse) Rust KVM engine by Ferdinand Schober and contributors.

Licensed under the **GNU General Public License v3.0 or later (`GPL-3.0-or-later`)**. See [LICENSE](./LICENSE) for full details.
