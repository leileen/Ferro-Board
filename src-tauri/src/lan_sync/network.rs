//! Real LAN IPv4 discovery (filtering out WSL2 / Hyper-V / Docker / VPN / Loopback adapters)
//! and Windows Network Profile / Firewall diagnostics.

use std::net::Ipv4Addr;

use serde::{Deserialize, Serialize};

const VIRTUAL_KEYWORDS: &[&str] = &[
    "vethernet",
    "wsl",
    "hyper-v",
    "docker",
    "virtualbox",
    "vmware",
    "vbox",
    "tailscale",
    "zerotier",
    "teredo",
    "isatap",
    "wireguard",
    "nordlynx",
    "loopback",
    "bridge",
    "veth",
    "br-",
    "virbr",
];

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LanInterfaceInfo {
    pub name: String,
    pub ip: String,
    pub is_preferred_lan: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LanDiagnosticsDto {
    pub running: bool,
    pub port: u16,
    pub real_lan_ips: Vec<LanInterfaceInfo>,
    pub filtered_virtual_adapters: Vec<String>,
    pub mdns_active: bool,
    pub mdns_service: String,
    pub tls_fingerprint: String,
    pub tls_fp_short: String,
    pub network_profile: String, // "private" | "public" | "domain" | "unknown"
    pub firewall_rule_present: bool,
    pub firewall_fix_command: String,
    pub warnings: Vec<String>,
}

pub fn is_virtual_adapter_name(name: &str) -> bool {
    let lower = name.to_ascii_lowercase();
    VIRTUAL_KEYWORDS.iter().any(|kw| lower.contains(kw))
}

pub fn is_rfc1918(ip: Ipv4Addr) -> bool {
    let o = ip.octets();
    o[0] == 10 || (o[0] == 172 && (16..=31).contains(&o[1])) || (o[0] == 192 && o[1] == 168)
}

pub fn discover_lan_ipv4_interfaces() -> (Vec<LanInterfaceInfo>, Vec<String>) {
    let mut real = Vec::new();
    let mut filtered = Vec::new();

    if let Ok(ifaces) = if_addrs::get_if_addrs() {
        for iface in ifaces {
            let std::net::IpAddr::V4(ip) = iface.ip() else {
                continue;
            };
            if ip.is_loopback() || ip.is_link_local() || ip.is_unspecified() {
                continue;
            }
            if is_virtual_adapter_name(&iface.name) {
                if !filtered.contains(&iface.name) {
                    filtered.push(iface.name);
                }
                continue;
            }
            let preferred = is_rfc1918(ip);
            real.push(LanInterfaceInfo {
                name: iface.name,
                ip: ip.to_string(),
                is_preferred_lan: preferred,
            });
        }
    }

    real.sort_by(|a, b| b.is_preferred_lan.cmp(&a.is_preferred_lan).then_with(|| a.ip.cmp(&b.ip)));
    (real, filtered)
}

pub fn build_firewall_fix_command(port: u16) -> String {
    format!(
        "netsh advfirewall firewall add rule name=\"Ferro Board LAN Sync Hub\" dir=in action=allow protocol=TCP localport={port} profile=private"
    )
}

#[cfg(windows)]
fn detect_windows_network_profile() -> String {
    use winreg::RegKey;
    use winreg::enums::*;

    let hklm = RegKey::predef(HKEY_LOCAL_MACHINE);
    let Ok(profiles) = hklm.open_subkey(r"SOFTWARE\Microsoft\Windows NT\CurrentVersion\NetworkList\Profiles") else {
        return "unknown".to_string();
    };
    let mut saw_public = false;
    let mut saw_private = false;
    let mut saw_domain = false;
    for name in profiles.enum_keys().flatten() {
        if let Ok(key) = profiles.open_subkey(&name)
            && let Ok(cat) = key.get_value::<u32, _>("Category")
        {
            match cat {
                0 => saw_public = true,
                1 => saw_private = true,
                2 => saw_domain = true,
                _ => {}
            }
        }
    }
    if saw_private {
        "private".to_string()
    } else if saw_domain {
        "domain".to_string()
    } else if saw_public {
        "public".to_string()
    } else {
        "unknown".to_string()
    }
}

#[cfg(not(windows))]
fn detect_windows_network_profile() -> String {
    "unknown".to_string()
}

#[cfg(windows)]
fn detect_windows_firewall_rule() -> bool {
    use winreg::RegKey;
    use winreg::enums::*;

    let hklm = RegKey::predef(HKEY_LOCAL_MACHINE);
    let Ok(rules) = hklm.open_subkey(
        r"SYSTEM\CurrentControlSet\Services\SharedAccess\Parameters\FirewallPolicy\FirewallRules",
    ) else {
        return false;
    };
    for (val_name, val_res) in rules.enum_values().flatten() {
        let low_name = val_name.to_ascii_lowercase();
        let low_val = format!("{val_res:?}").to_ascii_lowercase();
        if (low_name.contains("ferro") || low_val.contains("ferro board lan sync"))
            && low_val.contains("action=allow")
        {
            return true;
        }
    }
    false
}

#[cfg(not(windows))]
fn detect_windows_firewall_rule() -> bool {
    false
}

pub fn collect_diagnostics(
    running: bool,
    port: u16,
    mdns_active: bool,
    tls_fingerprint: &str,
    tls_fp_short: &str,
) -> LanDiagnosticsDto {
    let (real_lan_ips, filtered_virtual_adapters) = discover_lan_ipv4_interfaces();
    let network_profile = detect_windows_network_profile();
    let firewall_rule_present = detect_windows_firewall_rule();
    let firewall_fix_command = build_firewall_fix_command(port);

    let mut warnings = Vec::new();
    if real_lan_ips.is_empty() {
        warnings.push("No active physical LAN IPv4 address detected. Connect to Wi-Fi or Ethernet.".to_string());
    }
    if network_profile == "public" {
        warnings.push(
            "Windows Wi-Fi profile is set to Public. Switch to Private network or allow inbound traffic in Windows Firewall."
                .to_string(),
        );
    }
    if cfg!(windows) && !firewall_rule_present {
        warnings.push(
            "Inbound rule 'Ferro Board LAN Sync Hub' was not detected in Windows Firewall. Run the PowerShell command below as Administrator if your phone cannot connect."
                .to_string(),
        );
    }

    LanDiagnosticsDto {
        running,
        port,
        real_lan_ips,
        filtered_virtual_adapters,
        mdns_active,
        mdns_service: "_ferroboard._tcp.local.".to_string(),
        tls_fingerprint: tls_fingerprint.to_string(),
        tls_fp_short: tls_fp_short.to_string(),
        network_profile,
        firewall_rule_present,
        firewall_fix_command,
        warnings,
    }
}
