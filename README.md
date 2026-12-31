# BorderControl v1.0

**BorderControl** is a modern, cross-platform Software KVM (mouse, keyboard, and clipboard sharing over LAN) built on the Rust **LanMouse** engine with a sleek **Tauri v2** desktop interface and native installers for **Windows**, **macOS**, and **Linux**.

Move your cursor seamlessly across screen edges between Windows, macOS, and Linux machines — zero GTK runtime bloat on Windows/macOS, end-to-end DTLS 1.2 encryption, and 100% wire compatibility with upstream [LanMouse](https://github.com/feschber/lan-mouse).

---

## Features in v1.0

- **Visual Drag-and-Drop Screen Topology**: Arrange remote computers around your host screen (`Left`, `Right`, `Top`, `Bottom`) by dragging device cards or newly discovered LAN peers directly onto borders.
- **LAN Auto-Discovery & 1-Click Pairing**: Automatic UDP subnet discovery (`UDP :4243`) finds nearby BorderControl machines with OS badges and live RTT ping — click any edge to authorize its DTLS fingerprint and link in one step.
- **DTLS 1.2 Encrypted KVM Engine**: Embedded headless LanMouse Rust core (`UDP :4242`) with visual SHA-256 fingerprint identicons and explicit peer authorization. Fully compatible with stock LanMouse Linux/macOS/Windows clients.
- **Shared Clipboard Sync**: Fingerprint-verified cross-device text clipboard synchronization (`TCP :4244`) with loop prevention, payload size controls, and in-memory transfer history.
- **System Tray & Launch at Login**: Minimize to tray without interrupting input sharing, plus native autostart on Windows, macOS, and Linux.
- **Custom Hotkeys & Release Chord**: Configure global shortcuts for **Lock Cursor to Screen**, **Emergency Release**, and **Focus Window**, plus customize the low-level LanMouse capture release chord.
- **Live Telemetry & Log Console**: Real-time subsystem health indicators, per-peer RTT latency sparklines, and a searchable/filterable engine log stream.
- **Modern Native Installers**:
  - **Windows**: NSIS Setup `.exe` (with automatic Windows Firewall rules for UDP 4242/4243 & TCP 4244), `.msi`, and standalone portable `.exe`
  - **macOS**: Universal Apple Silicon (`aarch64`) & Intel (`x64`) `.dmg`
  - **Linux**: `.deb` and `.AppImage` with Wayland (`libei`, `layer-shell`, `wlroots`, `xdg-desktop-portal`), `X11`, and `uinput` backends

---

## Installation

Download the latest installer for your OS from the [**GitHub Releases**](https://github.com/albsmith23-eng/BorderControl/releases) page:

| Platform | Installer |
| :--- | :--- |
| **Windows 10 / 11 (x64)** | `BorderControl_1.0.0_x64-setup.exe` (Recommended) or `BorderControl-windows-x64-portable.exe` |
| **macOS (Apple Silicon)** | `BorderControl_1.0.0_aarch64.dmg` |
| **macOS (Intel)** | `BorderControl_1.0.0_x64.dmg` |
| **Linux (x64)** | `BorderControl_1.0.0_amd64.deb` or `BorderControl_1.0.0_amd64.AppImage` |

### Quick Start
1. Install and launch **BorderControl** on two or more computers on the same local network.
2. Open **LAN Radar** — nearby BorderControl machines appear automatically.
3. Click **Left / Right / Top / Bottom** on a discovered machine (or drag it onto an edge in **Layout Map**) to authorize & connect.
4. Repeat on the opposite edge on the second machine (e.g., Right on Machine A ↔ Left on Machine B).
5. Glide your cursor across the screen edge!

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
- Rust stable toolchain (`rustup`)
- Node.js 22+
- Platform dependencies:
  - **Windows**: MSVC Build Tools (Visual Studio 2022) & WebView2 (preinstalled on Win 10/11)
  - **macOS**: Xcode Command Line Tools
  - **Linux (Ubuntu/Debian)**: `sudo apt install libwebkit2gtk-4.1-dev libayatana-appindicator3-dev librsvg2-dev patchelf libx11-dev libxtst-dev libxdo-dev libssl-dev`

### Development & Build
```bash
npm install
npm run tauri dev       # Run live dev app
npm run tauri build     # Build native release installer
```

---

## Attribution & License

BorderControl is built upon the open-source [LanMouse](https://github.com/feschber/lan-mouse) Rust KVM engine by Ferdinand Schober and contributors.

Licensed under the **GNU General Public License v3.0 or later (`GPL-3.0-or-later`)**. See [LICENSE](./LICENSE) for full details.
