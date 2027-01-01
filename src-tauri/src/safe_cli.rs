use std::collections::HashSet;
use std::fs;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

use crate::ai::redact_secrets;

const MAX_OUTPUT_BYTES: usize = 8 * 1024;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct CliHookSpec {
    pub program: String,
    #[serde(default)]
    pub args: Vec<String>,
    #[serde(default)]
    pub cwd: Option<String>,
    #[serde(default = "default_timeout")]
    pub timeout_secs: u64,
}

fn default_timeout() -> u64 {
    30
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CliHookExecutionResult {
    pub exit_code: Option<i32>,
    pub timed_out: bool,
    pub stdout: String,
    pub stderr: String,
    pub combined_redacted: String,
}

#[derive(Default)]
pub struct ActiveCliProcesses {
    pids: Mutex<HashSet<u32>>,
}

impl ActiveCliProcesses {
    pub fn new() -> Arc<Self> {
        Arc::new(Self::default())
    }

    pub fn track(&self, pid: u32) {
        if let Ok(mut g) = self.pids.lock() {
            g.insert(pid);
        }
    }

    pub fn untrack(&self, pid: u32) {
        if let Ok(mut g) = self.pids.lock() {
            g.remove(&pid);
        }
    }

    pub fn kill_all(&self) {
        let pids: Vec<u32> = self
            .pids
            .lock()
            .ok()
            .map(|mut g| g.drain().collect())
            .unwrap_or_default();
        for pid in pids {
            kill_process_tree(pid);
        }
    }
}

/// Kills an entire process tree on Windows (`taskkill /PID <pid> /T /F`) so spawned scripts leave zero orphans.
pub fn kill_process_tree(pid: u32) {
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        let _ = Command::new("taskkill")
            .args(["/PID", &pid.to_string(), "/T", "/F"])
            .creation_flags(0x08000000)
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status();
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = Command::new("kill")
            .args(["-9", &format!("-{pid}")])
            .status();
    }
}

/// Computes canonical SHA-256 trust hash for a CLI hook spec (machine-local trust gate).
pub fn compute_cli_hook_hash(spec: &CliHookSpec) -> String {
    let canonical = serde_json::json!({
        "program": spec.program.trim(),
        "args": spec.args,
        "cwd": spec.cwd.as_deref().map(str::trim).unwrap_or(""),
    })
    .to_string();
    let mut hasher = Sha256::new();
    hasher.update(canonical.as_bytes());
    let digest = hasher.finalize();
    let mut out = String::with_capacity(64);
    for b in digest {
        use std::fmt::Write;
        let _ = write!(&mut out, "{b:02x}");
    }
    out
}

pub fn local_trust_store_path() -> PathBuf {
    if let Some(raw) = std::env::var_os("FERRO_CLI_TRUST_FILE")
        && !raw.is_empty()
    {
        return PathBuf::from(raw);
    }
    #[cfg(target_os = "windows")]
    {
        if let Some(local) = std::env::var_os("LOCALAPPDATA") {
            return PathBuf::from(local).join("FerroBoard").join("cli-hook-trust.json");
        }
    }
    #[cfg(target_os = "macos")]
    {
        if let Some(home) = std::env::var_os("HOME") {
            return PathBuf::from(home)
                .join("Library")
                .join("Application Support")
                .join("FerroBoard")
                .join("cli-hook-trust.json");
        }
    }
    PathBuf::from("cli-hook-trust.json")
}

pub fn load_trusted_hashes(path: &Path) -> HashSet<String> {
    let Ok(raw) = fs::read_to_string(path) else {
        return HashSet::new();
    };
    serde_json::from_str::<Vec<String>>(&raw)
        .map(|v| v.into_iter().collect())
        .unwrap_or_default()
}

pub fn save_trusted_hashes(path: &Path, hashes: &HashSet<String>) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("Failed to create trust dir: {e}"))?;
    }
    let mut list: Vec<&String> = hashes.iter().collect();
    list.sort();
    let json = serde_json::to_string_pretty(&list).map_err(|e| e.to_string())?;
    let tmp = PathBuf::from(format!("{}.tmp", path.display()));
    fs::write(&tmp, json.as_bytes()).map_err(|e| e.to_string())?;
    if fs::rename(&tmp, path).is_err() {
        let _ = fs::remove_file(path);
        fs::rename(&tmp, path).map_err(|e| {
            let _ = fs::remove_file(&tmp);
            e.to_string()
        })?;
    }
    Ok(())
}

pub fn is_hook_trusted(path: &Path, spec: &CliHookSpec) -> bool {
    let hash = compute_cli_hook_hash(spec);
    load_trusted_hashes(path).contains(&hash)
}

pub fn trust_hook(path: &Path, spec: &CliHookSpec) -> Result<String, String> {
    let hash = compute_cli_hook_hash(spec);
    let mut set = load_trusted_hashes(path);
    set.insert(hash.clone());
    save_trusted_hashes(path, &set)?;
    Ok(hash)
}

pub fn revoke_hook_trust(path: &Path, spec: &CliHookSpec) -> Result<String, String> {
    let hash = compute_cli_hook_hash(spec);
    let mut set = load_trusted_hashes(path);
    set.remove(&hash);
    save_trusted_hashes(path, &set)?;
    Ok(hash)
}

fn read_capped<R: Read>(mut reader: R) -> String {
    let mut buf = vec![0u8; MAX_OUTPUT_BYTES];
    let mut total = 0usize;
    loop {
        if total >= MAX_OUTPUT_BYTES {
            break;
        }
        match reader.read(&mut buf[total..]) {
            Ok(0) | Err(_) => break,
            Ok(n) => total += n,
        }
    }
    String::from_utf8_lossy(&buf[..total]).to_string()
}

/// Validates and runs a CLI hook directly via `Command::new(program).args(args)`.
/// NEVER uses `cmd /C` or shell interpolation. Dynamic data is passed strictly via env vars.
pub fn execute_cli_hook(
    spec: &CliHookSpec,
    env_vars: &[(&str, &str)],
    trust_store_path: &Path,
    active_registry: Option<&ActiveCliProcesses>,
) -> Result<CliHookExecutionResult, String> {
    let program = spec.program.trim();
    if program.is_empty() || program.contains('\0') || program.contains('\n') || program.contains('\r') {
        return Err("Invalid CLI hook executable path.".to_string());
    }
    // Block implicit shell invocation tricks like `cmd /C` concatenation attempts.
    let prog_lower = Path::new(program)
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    if matches!(prog_lower.as_str(), "cmd" | "cmd.exe" | "sh" | "bash")
        && spec.args.iter().any(|a| a.eq_ignore_ascii_case("/c") || a == "-c")
    {
        return Err("Shell wrapper invocations (cmd /C, sh -c) are blocked for security. Invoke the executable directly with fixed args and FERRO_* env vars.".to_string());
    }

    if !is_hook_trusted(trust_store_path, spec) {
        return Err("BLOCKED_UNTRUSTED: CLI hook has not been trusted on this machine.".to_string());
    }

    let timeout = Duration::from_secs(spec.timeout_secs.clamp(1, 120));
    let mut cmd = Command::new(program);
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x08000000);
    }
    cmd.args(&spec.args)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());

    if let Some(cwd) = spec.cwd.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        cmd.current_dir(cwd);
    }
    for (k, v) in env_vars {
        cmd.env(k, v);
    }

    let mut child = cmd
        .spawn()
        .map_err(|e| format!("Failed to spawn CLI hook '{program}': {e}"))?;
    let pid = child.id();
    if let Some(reg) = active_registry {
        reg.track(pid);
    }

    let stdout_pipe = child.stdout.take();
    let stderr_pipe = child.stderr.take();
    let start = Instant::now();
    let mut timed_out = false;

    let status = loop {
        match child.try_wait() {
            Ok(Some(st)) => break Some(st),
            Ok(None) => {
                if start.elapsed() >= timeout {
                    timed_out = true;
                    kill_process_tree(pid);
                    let _ = child.kill();
                    let _ = child.wait();
                    break None;
                }
                std::thread::sleep(Duration::from_millis(50));
            }
            Err(_) => break None,
        }
    };

    if let Some(reg) = active_registry {
        reg.untrack(pid);
    }

    let stdout = stdout_pipe.map(read_capped).unwrap_or_default();
    let stderr = stderr_pipe.map(read_capped).unwrap_or_default();
    let combined = redact_secrets(&format!(
        "{}{}",
        if stdout.trim().is_empty() {
            String::new()
        } else {
            format!("STDOUT:\n{}\n", stdout.trim())
        },
        if stderr.trim().is_empty() {
            String::new()
        } else {
            format!("STDERR:\n{}\n", stderr.trim())
        }
    ));

    Ok(CliHookExecutionResult {
        exit_code: status.and_then(|s| s.code()),
        timed_out,
        stdout: redact_secrets(&stdout),
        stderr: redact_secrets(&stderr),
        combined_redacted: combined.trim().to_string(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn blocks_untrusted_hooks_and_shell_wrapper_injection() {
        let dir = std::env::temp_dir().join(format!("ferro-cli-sec-{}", uuid::Uuid::new_v4()));
        fs::create_dir_all(&dir).unwrap();
        let trust_path = dir.join("trust.json");

        // 1. Block cmd /C even if someone tried to trust it.
        let shell_spec = CliHookSpec {
            program: "cmd.exe".into(),
            args: vec!["/C".into(), "echo pwned".into()],
            cwd: None,
            timeout_secs: 5,
        };
        let err = execute_cli_hook(&shell_spec, &[], &trust_path, None).unwrap_err();
        assert!(err.contains("Shell wrapper"), "got: {err}");

        // 2. Block untrusted hook by default (Zero-Server Sync / Import RCE guard).
        let spec = CliHookSpec {
            program: if cfg!(windows) { "powershell.exe".into() } else { "/bin/echo".into() },
            args: if cfg!(windows) {
                vec!["-NoProfile".into(), "-Command".into(), "Write-Output $env:FERRO_TASK_TITLE".into()]
            } else {
                vec!["ok".into()]
            },
            cwd: None,
            timeout_secs: 5,
        };
        let untrusted_err = execute_cli_hook(&spec, &[("FERRO_TASK_TITLE", "Test & $(whoami)")], &trust_path, None)
            .unwrap_err();
        assert!(untrusted_err.contains("BLOCKED_UNTRUSTED"));

        // 3. After explicit machine-local trust, dynamic data passes safely via env vars with zero injection.
        trust_hook(&trust_path, &spec).unwrap();
        assert!(is_hook_trusted(&trust_path, &spec));
        let res = execute_cli_hook(&spec, &[("FERRO_TASK_TITLE", "Safe Title & | ;")], &trust_path, None).unwrap();
        assert!(!res.timed_out);
        assert_eq!(res.exit_code, Some(0));
        if cfg!(windows) {
            assert!(res.stdout.contains("Safe Title & | ;"));
        }

        // 4. Hard timeout kills runaway child process tree.
        if cfg!(windows) {
            let sleep_spec = CliHookSpec {
                program: "powershell.exe".into(),
                args: vec!["-NoProfile".into(), "-Command".into(), "Start-Sleep -Seconds 30".into()],
                cwd: None,
                timeout_secs: 1,
            };
            trust_hook(&trust_path, &sleep_spec).unwrap();
            let t_res = execute_cli_hook(&sleep_spec, &[], &trust_path, None).unwrap();
            assert!(t_res.timed_out);
        }

        let _ = fs::remove_dir_all(&dir);
    }
}
