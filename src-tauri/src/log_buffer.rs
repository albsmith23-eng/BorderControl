use chrono::Utc;
use log::{Level, LevelFilter, Log, Metadata, Record};
use parking_lot::Mutex;
use serde::{Deserialize, Serialize};
use std::collections::VecDeque;
use std::sync::OnceLock;
use tauri::{AppHandle, Emitter};

const MAX_LOG_ENTRIES: usize = 600;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LogEntry {
    pub id: u64,
    pub timestamp: String,
    pub level: String,
    pub target: String,
    pub message: String,
}

struct LogState {
    next_id: u64,
    entries: VecDeque<LogEntry>,
    app: Option<AppHandle>,
}

static LOG_STATE: OnceLock<Mutex<LogState>> = OnceLock::new();

fn state() -> &'static Mutex<LogState> {
    LOG_STATE.get_or_init(|| {
        Mutex::new(LogState {
            next_id: 1,
            entries: VecDeque::with_capacity(MAX_LOG_ENTRIES),
            app: None,
        })
    })
}

struct BorderControlLogger;

impl Log for BorderControlLogger {
    fn enabled(&self, metadata: &Metadata) -> bool {
        let target = metadata.target();
        if target.starts_with("bordercontrol")
            || target.starts_with("lan_mouse")
            || target.starts_with("input_capture")
            || target.starts_with("input_emulation")
        {
            metadata.level() <= Level::Debug
        } else {
            metadata.level() <= Level::Info
        }
    }

    fn log(&self, record: &Record) {
        if !self.enabled(record.metadata()) {
            return;
        }
        let now = Utc::now().format("%H:%M:%S%.3f").to_string();
        let entry = {
            let mut guard = state().lock();
            let id = guard.next_id;
            guard.next_id += 1;
            let entry = LogEntry {
                id,
                timestamp: now,
                level: record.level().as_str().to_string(),
                target: record.target().to_string(),
                message: format!("{}", record.args()),
            };
            if guard.entries.len() >= MAX_LOG_ENTRIES {
                guard.entries.pop_front();
            }
            guard.entries.push_back(entry.clone());
            let app = guard.app.clone();
            drop(guard);
            if let Some(handle) = app {
                let _ = handle.emit("bordercontrol://log", &entry);
            }
            entry
        };
        eprintln!(
            "[{} {} {}] {}",
            entry.timestamp, entry.level, entry.target, entry.message
        );
    }

    fn flush(&self) {}
}

static LOGGER: BorderControlLogger = BorderControlLogger;

pub fn init_logger() {
    let _ = log::set_logger(&LOGGER);
    log::set_max_level(LevelFilter::Debug);
}

pub fn attach_app(app: AppHandle) {
    state().lock().app = Some(app);
}

pub fn get_entries() -> Vec<LogEntry> {
    state().lock().entries.iter().cloned().collect()
}

pub fn clear_entries() {
    state().lock().entries.clear();
}
