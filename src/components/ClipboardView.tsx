import {
  ArrowDownLeft,
  ArrowUpRight,
  Clipboard,
  Copy,
  Send,
} from "lucide-react";
import type { AppSettings, ClipboardEntry } from "../types/bordercontrol";

interface ClipboardViewProps {
  settings: AppSettings;
  history: ClipboardEntry[];
  connectedPeerCount: number;
  onUpdateSettings: (next: AppSettings) => void;
  onPushNow: () => void;
  onCopyItem: (text: string) => void;
}

export function ClipboardView({
  settings,
  history,
  connectedPeerCount,
  onUpdateSettings,
  onPushNow,
  onCopyItem,
}: ClipboardViewProps) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      <div className="panel">
        <div className="panel-header">
          <div>
            <h2 className="panel-title">
              <Clipboard size={16} color="var(--accent-cyan)" />
              Cross-Device Clipboard Sync
            </h2>
            <p className="panel-subtitle">
              Automatically synchronizes copied text across all paired
              BorderControl peers over TCP :{settings.clipboard_port}. Incoming
              updates require an authorized DTLS fingerprint.
            </p>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <button
              id="btn-push-clipboard"
              type="button"
              className="btn btn-primary btn-sm"
              disabled={!settings.clipboard_sync_enabled}
              onClick={onPushNow}
            >
              <Send size={13} />
              Push Clipboard Now
            </button>
          </div>
        </div>

        <div className="data-list">
          <div className="data-row">
            <div>
              <div style={{ fontWeight: 600 }}>Automatic Text Sync</div>
              <div style={{ fontSize: 12, color: "var(--text-secondary)" }}>
                Watch local clipboard changes and sync to {connectedPeerCount}{" "}
                configured peer(s)
              </div>
            </div>
            <button
              id="toggle-clipboard-sync"
              type="button"
              className={`switch ${settings.clipboard_sync_enabled ? "on" : ""}`}
              onClick={() =>
                onUpdateSettings({
                  ...settings,
                  clipboard_sync_enabled: !settings.clipboard_sync_enabled,
                })
              }
            />
          </div>

          <div className="data-row">
            <div>
              <div style={{ fontWeight: 600 }}>Maximum Payload Size</div>
              <div style={{ fontSize: 12, color: "var(--text-secondary)" }}>
                Skip huge text blobs above this threshold to keep LAN traffic
                instant
              </div>
            </div>
            <select
              className="select"
              style={{ width: 150 }}
              value={settings.clipboard_max_bytes}
              onChange={(e) =>
                onUpdateSettings({
                  ...settings,
                  clipboard_max_bytes: Number(e.target.value),
                })
              }
            >
              <option value={65536}>64 KB</option>
              <option value={262144}>256 KB</option>
              <option value={1048576}>1 MB</option>
              <option value={4194304}>4 MB</option>
            </select>
          </div>
        </div>
      </div>

      {/* Recent Sync History */}
      <div className="panel">
        <div className="panel-header">
          <div>
            <h2 className="panel-title">
              Recent Clipboard Transfers ({history.length})
            </h2>
            <p className="panel-subtitle">
              In-memory session history only — cleared when BorderControl quits.
            </p>
          </div>
        </div>

        {history.length === 0 ? (
          <div style={{ fontSize: 12.5, color: "var(--text-muted)", padding: "12px 0" }}>
            No clipboard transfers recorded in this session yet. Copy text on
            any paired BorderControl machine to sync.
          </div>
        ) : (
          <div className="data-list">
            {history.map((item) => {
              const isSent = item.direction === "sent";
              return (
                <div key={item.id} className="data-row">
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 8,
                        marginBottom: 4,
                      }}
                    >
                      <span className={`pill ${isSent ? "cyan" : "green"}`}>
                        {isSent ? (
                          <ArrowUpRight size={11} />
                        ) : (
                          <ArrowDownLeft size={11} />
                        )}
                        {isSent ? "Sent" : "Received"}
                      </span>
                      <span style={{ fontWeight: 600, fontSize: 12.5 }}>
                        {item.peer_name}
                      </span>
                      <span
                        style={{
                          fontFamily: "var(--font-mono)",
                          fontSize: 11,
                          color: "var(--text-muted)",
                        }}
                      >
                        {item.timestamp} · {item.byte_len} B
                      </span>
                    </div>
                    <div
                      className="selectable"
                      style={{
                        fontFamily: "var(--font-mono)",
                        fontSize: 12,
                        color: "var(--text-secondary)",
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {item.preview}
                    </div>
                  </div>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => onCopyItem(item.full_text)}
                  >
                    <Copy size={13} />
                    Copy
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
