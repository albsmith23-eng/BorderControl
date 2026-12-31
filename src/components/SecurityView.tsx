import { useState } from "react";
import { Check, Copy, KeyRound, Plus, ShieldCheck, Trash2 } from "lucide-react";
import type { AppSnapshot } from "../types/bordercontrol";

interface SecurityViewProps {
  snapshot: AppSnapshot;
  onAuthorize: (description: string, fingerprint: string) => void;
  onRevoke: (fingerprint: string) => void;
}

function FingerprintIdenticon({ fingerprint }: { fingerprint: string }) {
  const bytes = fingerprint
    .split(":")
    .map((h) => parseInt(h, 16))
    .filter((n) => !Number.isNaN(n));
  const cells = Array.from({ length: 16 }, (_, idx) => {
    const val = bytes[idx % Math.max(bytes.length, 1)] ?? 0;
    const active = val % 2 === 0 || val > 140;
    const hue = val > 180 ? "#22D3EE" : val > 90 ? "#34D399" : "#38BDF8";
    return { active, hue, opacity: active ? 0.85 : 0.14 };
  });

  return (
    <div className="fp-identicon" aria-hidden="true">
      {cells.map((cell, i) => (
        <span
          key={i}
          style={{
            borderRadius: 2,
            background: cell.active ? cell.hue : "#233041",
            opacity: cell.opacity,
          }}
        />
      ))}
    </div>
  );
}

export function SecurityView({
  snapshot,
  onAuthorize,
  onRevoke,
}: SecurityViewProps) {
  const [copied, setCopied] = useState(false);
  const [desc, setDesc] = useState("");
  const [fpInput, setFpInput] = useState("");

  const authorizedEntries = Object.entries(snapshot.authorized_keys).sort(
    ([, a], [, b]) => a.localeCompare(b)
  );

  const handleCopy = async () => {
    if (!snapshot.fingerprint) return;
    await navigator.clipboard?.writeText(snapshot.fingerprint).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleManualAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (!fpInput.trim()) return;
    onAuthorize(desc.trim() || "Manual LanMouse Peer", fpInput.trim());
    setDesc("");
    setFpInput("");
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      {/* Local Identity */}
      <div className="panel">
        <div className="panel-header">
          <div>
            <h2 className="panel-title">
              <ShieldCheck size={16} color="var(--accent-emerald)" />
              Local DTLS Certificate Fingerprint
            </h2>
            <p className="panel-subtitle">
              All mouse and keyboard traffic is end-to-end encrypted with
              WebRTC DTLS 1.2. Share this SHA-256 fingerprint with stock
              LanMouse hosts or pair automatically via LAN Radar.
            </p>
          </div>
          <button
            id="btn-copy-fingerprint"
            type="button"
            className="btn btn-sm"
            onClick={handleCopy}
          >
            {copied ? <Check size={13} /> : <Copy size={13} />}
            {copied ? "Copied" : "Copy Fingerprint"}
          </button>
        </div>

        <div className="fp-box">
          <FingerprintIdenticon fingerprint={snapshot.fingerprint} />
          <div style={{ minWidth: 0, flex: 1 }}>
            <div className="field-label" style={{ marginBottom: 4 }}>
              SHA-256 Public Key Digest ({snapshot.local_hostname})
            </div>
            <div className="fp-code selectable">
              {snapshot.fingerprint || "Generating DTLS certificate..."}
            </div>
          </div>
        </div>
      </div>

      {/* Add Manual Fingerprint */}
      <div className="panel">
        <div className="panel-header">
          <div>
            <h2 className="panel-title">
              <KeyRound size={16} color="var(--accent-cyan)" />
              Authorize Key Manually
            </h2>
            <p className="panel-subtitle">
              Paste a SHA-256 fingerprint from an upstream LanMouse Linux,
              macOS, or Windows client to trust incoming input and clipboard
              updates.
            </p>
          </div>
        </div>

        <form
          onSubmit={handleManualAdd}
          style={{
            display: "grid",
            gridTemplateColumns: "220px 1fr auto",
            gap: 10,
            alignItems: "end",
          }}
        >
          <div className="field-group">
            <label className="field-label" htmlFor="auth-desc">
              Device Label
            </label>
            <input
              id="auth-desc"
              className="input"
              placeholder="e.g. Arch Wayland Rig"
              value={desc}
              onChange={(e) => setDesc(e.target.value)}
            />
          </div>
          <div className="field-group">
            <label className="field-label" htmlFor="auth-fp">
              SHA-256 Fingerprint
            </label>
            <input
              id="auth-fp"
              className="input mono"
              placeholder="aa:bb:cc:dd:..."
              value={fpInput}
              onChange={(e) => setFpInput(e.target.value)}
            />
          </div>
          <button type="submit" className="btn btn-primary">
            <Plus size={14} />
            Trust Key
          </button>
        </form>
      </div>

      {/* Trusted Keys List */}
      <div className="panel">
        <div className="panel-header">
          <div>
            <h2 className="panel-title">
              Authorized Devices ({authorizedEntries.length})
            </h2>
            <p className="panel-subtitle">
              Only machines whose DTLS certificate fingerprint is listed here
              can send input or sync clipboard content to this machine.
            </p>
          </div>
        </div>

        {authorizedEntries.length === 0 ? (
          <div style={{ fontSize: 12.5, color: "var(--text-muted)" }}>
            No trusted fingerprints saved yet. Pair a peer in LAN Radar or paste
            a fingerprint above.
          </div>
        ) : (
          <div className="data-list">
            {authorizedEntries.map(([fp, label]) => (
              <div key={fp} className="data-row">
                <div style={{ display: "flex", alignItems: "center", gap: 12, minWidth: 0 }}>
                  <FingerprintIdenticon fingerprint={fp} />
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontWeight: 600, fontSize: 13.5 }}>
                      {label || "Unnamed Device"}
                    </div>
                    <div
                      className="fp-code selectable"
                      style={{ fontSize: 11, color: "var(--text-muted)" }}
                    >
                      {fp}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  className="btn btn-danger btn-sm"
                  onClick={() => onRevoke(fp)}
                >
                  <Trash2 size={13} />
                  Revoke
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
