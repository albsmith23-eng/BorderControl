import type { DeviceCategory, NetworkDevice } from "../types/bordercontrol";

export interface DeviceActionSpec {
  id: string;
  label: string;
  action:
    | "rdp"
    | "rdp_shadow"
    | "rdp_view"
    | "rdp_standard"
    | "web"
    | "http"
    | "https"
    | "ssh"
    | "telnet"
    | "vnc"
    | "smb";
  port: number;
  primary?: boolean;
  tone?: "cyan" | "emerald" | "amber" | "default";
}

export const CATEGORY_LABELS: Record<DeviceCategory, string> = {
  router: "Router / Gateway",
  switch: "Switch",
  access_point: "Access Point",
  vm_host: "VM Host",
  vm: "Virtual Machine",
  server: "Server",
  pc: "PC / Workstation",
  printer: "Printer",
  projector: "Projector / Display",
  nas: "NAS / Storage",
  peripheral: "Peripheral / IoT",
  unknown: "Network Device",
};

export const CATEGORY_OPTIONS: Array<{ value: DeviceCategory; label: string }> = [
  { value: "router", label: "Router / Gateway" },
  { value: "switch", label: "Switch" },
  { value: "access_point", label: "Access Point" },
  { value: "vm_host", label: "VM Host / Hypervisor" },
  { value: "vm", label: "Virtual Machine (VM)" },
  { value: "server", label: "Server" },
  { value: "pc", label: "PC / Workstation" },
  { value: "printer", label: "Printer" },
  { value: "projector", label: "Projector / AV Display" },
  { value: "nas", label: "NAS / Storage" },
  { value: "peripheral", label: "Network Peripheral / IoT" },
  { value: "unknown", label: "Other / Unknown" },
];

const WEB_PORTS = [8006, 8443, 443, 9090, 80, 8080, 631];

/**
 * Computes actionable 1-click connection launchers based on a device's open ports and category:
 * - RDP (mstsc) for VMs, Servers, PCs (port 3389)
 * - Web Browser (http/https) for Printers, VM Hosts (Proxmox :8006 / ESXi :443), Routers, Switches, NAS, or any open web port
 * - PuTTY SSH (port 22) and PuTTY Telnet (port 23) for Switches, Routers, Linux hosts, and any SSH/Telnet listener
 * - VNC (5900) and SMB (445) when detected
 */
export function getDeviceActions(
  device: NetworkDevice,
  options?: { rdpShadowEnabled?: boolean }
): DeviceActionSpec[] {
  const ports = new Set(device.open_ports.map((p) => p.port));
  const actions: DeviceActionSpec[] = [];
  const shadowMode = options?.rdpShadowEnabled ?? true;

  // 1) RDP for VMs, Servers, PCs when 3389 is open
  // When RDP Shadowing is enabled, primary action shadows the live user session so they are NOT booted out.
  if (ports.has(3389)) {
    actions.push({
      id: "rdp-3389",
      label: shadowMode ? "RDP Shadow" : "RDP",
      action: shadowMode ? "rdp_shadow" : "rdp_standard",
      port: 3389,
      primary:
        device.category === "pc" ||
        device.category === "vm" ||
        device.category === "server",
      tone: "cyan",
    });
    if (shadowMode) {
      actions.push({
        id: "rdp-view-3389",
        label: "View Only",
        action: "rdp_view",
        port: 3389,
        tone: "default",
      });
      actions.push({
        id: "rdp-std-3389",
        label: "Full RDP",
        action: "rdp_standard",
        port: 3389,
        tone: "amber",
      });
    }
  }

  // 2) Web Access for VM Hosts (:8006 Proxmox, :443 ESXi), Printers (:80/:631), Routers/UniFi (:443/:8443), NAS, etc.
  const openWebPorts = WEB_PORTS.filter((p) => ports.has(p));
  if (openWebPorts.length > 0) {
    for (const wp of openWebPorts.slice(0, 2)) {
      const label =
        wp === 8006
          ? "Proxmox Web"
          : wp === 8443
            ? "Web :8443"
            : wp === 9090
              ? "Web :9090"
              : wp === 631
                ? "IPP Web"
                : wp === 8080
                  ? "Web :8080"
                  : wp === 443
                    ? "Web HTTPS"
                    : "Web HTTP";
      actions.push({
        id: `web-${wp}`,
        label,
        action: wp === 80 || wp === 8080 || wp === 631 ? "http" : "https",
        port: wp,
        primary:
          actions.every((a) => !a.primary) &&
          (device.category === "printer" ||
            device.category === "projector" ||
            device.category === "vm_host" ||
            device.category === "router" ||
            device.category === "nas" ||
            device.category === "peripheral"),
        tone: "emerald",
      });
    }
  } else if (device.category === "printer") {
    actions.push({
      id: "web-80-default",
      label: "Printer Web",
      action: "http",
      port: 80,
      primary: true,
      tone: "emerald",
    });
  } else if (device.category === "projector") {
    actions.push({
      id: "web-80-projector",
      label: "Projector Web",
      action: "http",
      port: 80,
      primary: true,
      tone: "emerald",
    });
  } else if (device.category === "vm_host") {
    actions.push({
      id: "web-8006-default",
      label: "Host Web",
      action: "https",
      port: 8006,
      primary: true,
      tone: "emerald",
    });
  } else if (device.category === "router") {
    actions.push({
      id: "web-443-default",
      label: "Admin Web",
      action: "https",
      port: 443,
      primary: true,
      tone: "emerald",
    });
  }

  // 3) PuTTY SSH (port 22)
  if (ports.has(22)) {
    actions.push({
      id: "ssh-22",
      label: "PuTTY SSH",
      action: "ssh",
      port: 22,
      primary: actions.every((a) => !a.primary),
      tone: "default",
    });
  }

  // 4) PuTTY Telnet (port 23)
  if (ports.has(23)) {
    actions.push({
      id: "telnet-23",
      label: "PuTTY Telnet",
      action: "telnet",
      port: 23,
      primary: actions.every((a) => !a.primary),
      tone: "amber",
    });
  }

  // 5) VNC (port 5900)
  if (ports.has(5900)) {
    actions.push({
      id: "vnc-5900",
      label: "VNC",
      action: "vnc",
      port: 5900,
      tone: "default",
    });
  }

  // 6) SMB File Share (port 445)
  if (ports.has(445) && !device.is_local_host) {
    actions.push({
      id: "smb-445",
      label: "Files (SMB)",
      action: "smb",
      port: 445,
      tone: "default",
    });
  }

  // Fallback suggestions if no ports have been scanned yet on a manually added device
  if (actions.length === 0) {
    if (device.category === "pc" || device.category === "vm" || device.category === "server") {
      actions.push({
        id: "rdp-fallback",
        label: shadowMode ? "RDP Shadow" : "RDP",
        action: shadowMode ? "rdp_shadow" : "rdp_standard",
        port: 3389,
        primary: true,
        tone: "cyan",
      });
      actions.push({ id: "ssh-fallback", label: "PuTTY SSH", action: "ssh", port: 22, tone: "default" });
    } else if (device.category === "switch" || device.category === "access_point") {
      actions.push({ id: "ssh-fallback", label: "PuTTY SSH", action: "ssh", port: 22, primary: true, tone: "default" });
      actions.push({ id: "web-fallback", label: "Web UI", action: "https", port: 443, tone: "emerald" });
    } else {
      actions.push({ id: "web-fallback", label: "Web UI", action: "http", port: 80, primary: true, tone: "emerald" });
    }
  }

  return actions;
}
