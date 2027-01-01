//! Cross-platform OS permission, elevation, and clean relaunch helpers.
//!
//! - **macOS**: Triggers native TCC Accessibility / Input Monitoring / Post Event prompts,
//!   polls `AXIsProcessTrusted()`, opens System Settings directly to the Accessibility pane,
//!   and cleanly relaunches the `.app` bundle after permissions are refreshed (including
//!   in-place upgrades where macOS invalidates existing Accessibility trust).
//! - **Windows**: Detects whether BorderControl is running elevated (Administrator), and
//!   provides 1-click UAC relaunch as Administrator so remote clicks work inside elevated
//!   apps / UAC prompts (UIPI).

use std::process::Command;

/// Returns `Some(true/false)` on macOS indicating whether macOS TCC Accessibility
/// is currently granted for this process. Returns `None` on Windows/Linux.
pub fn macos_accessibility_trusted() -> Option<bool> {
    #[cfg(target_os = "macos")]
    {
        Some(macos_impl::accessibility_granted())
    }
    #[cfg(not(target_os = "macos"))]
    {
        None
    }
}

/// One-shot startup permission registration on macOS. No-op on other platforms.
pub fn fire_macos_initial_prompts() {
    #[cfg(target_os = "macos")]
    {
        macos_impl::fire_initial_prompts();
    }
}

/// Explicitly trigger the macOS Accessibility prompt dialog on user action.
pub fn prompt_macos_accessibility() -> Result<bool, String> {
    #[cfg(target_os = "macos")]
    {
        Ok(macos_impl::prompt_accessibility_now())
    }
    #[cfg(not(target_os = "macos"))]
    {
        Err("macOS Accessibility permissions are only applicable on macOS".to_string())
    }
}

/// Open macOS System Settings directly to Privacy & Security → Accessibility.
pub fn open_macos_accessibility_settings() -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        Command::new("open")
            .arg("x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility")
            .spawn()
            .map(|_| ())
            .map_err(|e| format!("Failed to open System Settings: {e}"))
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = Command::new(""); // keep import clean across targets
        Err("System Settings Accessibility pane is only available on macOS".to_string())
    }
}

/// Schedule a clean relaunch of the application after the current process exits.
/// Caller should shut down and exit the app immediately if this returns `Ok(())`.
pub fn schedule_relaunch() -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        macos_impl::relaunch_bundle().map_err(|e| e.to_string())
    }
    #[cfg(target_os = "windows")]
    {
        let exe = std::env::current_exe().map_err(|e| format!("Cannot locate executable: {e}"))?;
        Command::new(&exe)
            .arg("--relaunch-delay")
            .spawn()
            .map(|_| ())
            .map_err(|e| format!("Failed to relaunch BorderControl: {e}"))
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        let exe = std::env::current_exe().map_err(|e| format!("Cannot locate executable: {e}"))?;
        Command::new(&exe)
            .arg("--relaunch-delay")
            .spawn()
            .map(|_| ())
            .map_err(|e| format!("Failed to relaunch BorderControl: {e}"))
    }
}

/// Returns `true` when running with Administrator privileges on Windows.
pub fn is_process_elevated() -> bool {
    #[cfg(target_os = "windows")]
    {
        windows_impl::is_elevated()
    }
    #[cfg(not(target_os = "windows"))]
    {
        false
    }
}

/// Prompt Windows UAC to launch an elevated copy of BorderControl with `--relaunch-delay`.
/// If the user approves UAC, returns `Ok(())` and the caller should immediately exit.
pub fn relaunch_as_administrator() -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        let exe = std::env::current_exe().map_err(|e| format!("Cannot locate executable: {e}"))?;
        let exe_escaped = exe.display().to_string().replace('\'', "''");
        let ps = format!(
            "Start-Process -FilePath '{exe_escaped}' -ArgumentList '--relaunch-delay' -Verb RunAs"
        );
        let status = Command::new("powershell")
            .args(["-NoProfile", "-Command", &ps])
            .status()
            .map_err(|e| format!("Failed to trigger Windows UAC elevation: {e}"))?;
        if status.success() {
            Ok(())
        } else {
            Err("Administrator elevation was cancelled or denied".to_string())
        }
    }
    #[cfg(not(target_os = "windows"))]
    {
        Err("Relaunch as Administrator is only available on Windows".to_string())
    }
}

/// If launched via a clean relaunch or UAC elevation (`--relaunch-delay`), pause briefly
/// before initializing the single-instance lock so the exiting process finishes closing.
pub fn wait_if_relaunching() {
    if std::env::args().any(|a| a == "--relaunch-delay") {
        std::thread::sleep(std::time::Duration::from_millis(900));
    }
}

#[cfg(target_os = "windows")]
mod windows_impl {
    use std::ffi::c_void;

    const TOKEN_QUERY: u32 = 0x0008;
    const TOKEN_ELEVATION_CLASS: u32 = 20;

    #[repr(C)]
    struct TokenElevation {
        token_is_elevated: u32,
    }

    #[link(name = "kernel32")]
    extern "system" {
        fn GetCurrentProcess() -> *mut c_void;
        fn CloseHandle(handle: *mut c_void) -> i32;
    }

    #[link(name = "advapi32")]
    extern "system" {
        fn OpenProcessToken(
            process_handle: *mut c_void,
            desired_access: u32,
            token_handle: *mut *mut c_void,
        ) -> i32;
        fn GetTokenInformation(
            token_handle: *mut c_void,
            token_information_class: u32,
            token_information: *mut c_void,
            token_information_length: u32,
            return_length: *mut u32,
        ) -> i32;
    }

    pub fn is_elevated() -> bool {
        unsafe {
            let mut token: *mut c_void = std::ptr::null_mut();
            if OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &mut token) == 0 {
                return false;
            }
            let mut elevation = TokenElevation {
                token_is_elevated: 0,
            };
            let mut ret_len: u32 = 0;
            let ok = GetTokenInformation(
                token,
                TOKEN_ELEVATION_CLASS,
                &mut elevation as *mut TokenElevation as *mut c_void,
                std::mem::size_of::<TokenElevation>() as u32,
                &mut ret_len,
            );
            CloseHandle(token);
            ok != 0 && elevation.token_is_elevated != 0
        }
    }
}

#[cfg(target_os = "macos")]
mod macos_impl {
    use std::ffi::{c_uchar, c_void};
    use std::io;
    use std::os::fd::OwnedFd;
    use std::os::unix::net::UnixStream;
    use std::path::{Path, PathBuf};
    use std::process::{Command, Stdio};
    use std::sync::{Mutex, Once};

    const RELAUNCH_AFTER_EXIT_SCRIPT: &str =
        "while IFS= read -r _; do :; done; exec \"$1\" -n \"$2\"";
    static RELAUNCH_SIGNAL: Mutex<Option<UnixStream>> = Mutex::new(None);

    #[link(name = "ApplicationServices", kind = "framework")]
    extern "C" {
        fn AXIsProcessTrusted() -> c_uchar;
        fn AXIsProcessTrustedWithOptions(options: *const c_void) -> c_uchar;
        static kAXTrustedCheckOptionPrompt: *const c_void;
    }

    #[link(name = "CoreFoundation", kind = "framework")]
    extern "C" {
        static kCFAllocatorDefault: *const c_void;
        static kCFTypeDictionaryKeyCallBacks: *const c_void;
        static kCFTypeDictionaryValueCallBacks: *const c_void;
        static kCFBooleanTrue: *const c_void;
        fn CFDictionaryCreate(
            allocator: *const c_void,
            keys: *const *const c_void,
            values: *const *const c_void,
            num: isize,
            key_callbacks: *const c_void,
            value_callbacks: *const c_void,
        ) -> *const c_void;
        fn CFRelease(cf: *const c_void);
    }

    #[link(name = "CoreGraphics", kind = "framework")]
    extern "C" {
        fn CGRequestListenEventAccess() -> c_uchar;
        fn CGRequestPostEventAccess() -> c_uchar;
        fn CGEventTapCreate(
            tap: u32,
            place: u32,
            options: u32,
            events_of_interest: u64,
            callback: *const c_void,
            user_info: *const c_void,
        ) -> *const c_void;
    }

    pub fn accessibility_granted() -> bool {
        unsafe { AXIsProcessTrusted() != 0 }
    }

    pub fn prompt_accessibility_now() -> bool {
        unsafe {
            let key = kAXTrustedCheckOptionPrompt;
            let value = kCFBooleanTrue;
            let options = CFDictionaryCreate(
                kCFAllocatorDefault,
                &key as *const _,
                &value as *const _,
                1,
                kCFTypeDictionaryKeyCallBacks,
                kCFTypeDictionaryValueCallBacks,
            );
            let trusted = AXIsProcessTrustedWithOptions(options) != 0;
            CFRelease(options);
            trusted
        }
    }

    extern "C" fn input_monitoring_noop_tap_callback(
        _proxy: *const c_void,
        _ty: u32,
        event: *const c_void,
        _refcon: *const c_void,
    ) -> *const c_void {
        event
    }

    unsafe fn ensure_listed_in_input_monitoring() {
        let _ = CGRequestListenEventAccess();
        let cb = input_monitoring_noop_tap_callback as *const c_void;
        let tap = CGEventTapCreate(1, 0, 1, 1 << 10, cb, std::ptr::null());
        if !tap.is_null() {
            CFRelease(tap);
        }
    }

    pub fn fire_initial_prompts() {
        static FIRED: Once = Once::new();
        FIRED.call_once(|| {
            if !accessibility_granted() {
                log::info!("macOS Accessibility not granted — firing system permission prompt");
                prompt_accessibility_now();
                return;
            }
            log::info!("macOS Accessibility granted — verifying Input Monitoring & Post Event");
            unsafe {
                ensure_listed_in_input_monitoring();
                let _ = CGRequestPostEventAccess();
            }
        });
    }

    fn bundle_path(executable: &Path) -> io::Result<PathBuf> {
        let macos = executable
            .parent()
            .filter(|d| d.file_name().is_some_and(|n| n == "MacOS"))
            .ok_or_else(|| io::Error::new(io::ErrorKind::InvalidInput, "not inside .app/Contents/MacOS"))?;
        let contents = macos
            .parent()
            .filter(|d| d.file_name().is_some_and(|n| n == "Contents"))
            .ok_or_else(|| io::Error::new(io::ErrorKind::InvalidInput, "not inside .app/Contents/MacOS"))?;
        let bundle = contents
            .parent()
            .filter(|d| d.extension().is_some_and(|ext| ext == "app"))
            .ok_or_else(|| io::Error::new(io::ErrorKind::InvalidInput, "not inside .app bundle"))?;
        Ok(bundle.to_owned())
    }

    pub fn relaunch_bundle() -> io::Result<()> {
        let exe = std::env::current_exe()?;
        let Ok(bundle) = bundle_path(&exe) else {
            // Fallback when running as bare binary in dev mode
            Command::new(&exe).arg("--relaunch-delay").spawn()?;
            return Ok(());
        };
        let mut signal = RELAUNCH_SIGNAL
            .lock()
            .map_err(|_| io::Error::other("relaunch lock poisoned"))?;
        if signal.is_some() {
            return Ok(());
        }
        let (read_end, write_end) = UnixStream::pair()?;
        let read_fd: OwnedFd = read_end.into();
        Command::new("/bin/sh")
            .arg("-c")
            .arg(RELAUNCH_AFTER_EXIT_SCRIPT)
            .arg("bordercontrol-relaunch")
            .arg("/usr/bin/open")
            .arg(&bundle)
            .stdin(Stdio::from(read_fd))
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()?;
        *signal = Some(write_end);
        Ok(())
    }
}
