//! mDNS service advertisement (`_ferroboard._tcp.local.`) bound to filtered real LAN IPs.

use std::collections::HashMap;

use mdns_sd::{ServiceDaemon, ServiceInfo};

use crate::lan_sync::network::LanInterfaceInfo;

pub const MDNS_SERVICE_TYPE: &str = "_ferroboard._tcp.local.";

pub struct MdnsAdvertiser {
    daemon: ServiceDaemon,
    fullname: String,
}

impl MdnsAdvertiser {
    pub fn start(
        hub_device_id: &str,
        hub_name: &str,
        port: u16,
        fp_short: &str,
        lan_ips: &[LanInterfaceInfo],
    ) -> Result<Self, String> {
        let daemon = ServiceDaemon::new().map_err(|e| format!("Failed to start mDNS daemon: {e}"))?;
        let mut props = HashMap::new();
        props.insert("device_id".to_string(), hub_device_id.to_string());
        props.insert("protocol_v".to_string(), "1".to_string());
        props.insert("port".to_string(), port.to_string());
        props.insert("fp_short".to_string(), fp_short.to_string());

        let ip_list: String = lan_ips
            .iter()
            .map(|i| i.ip.as_str())
            .collect::<Vec<_>>()
            .join(",");
        let host = format!("ferro-{}.local.", &hub_device_id[..hub_device_id.len().min(8)]);
        let instance = format!("FerroBoard-{hub_name}");
        let info = ServiceInfo::new(
            MDNS_SERVICE_TYPE,
            &instance,
            &host,
            if ip_list.is_empty() { "127.0.0.1" } else { &ip_list },
            port,
            Some(props),
        )
        .map_err(|e| format!("Failed to build mDNS ServiceInfo: {e}"))?;

        let fullname = info.get_fullname().to_string();
        daemon
            .register(info)
            .map_err(|e| format!("Failed to register mDNS service: {e}"))?;

        Ok(Self { daemon, fullname })
    }

    pub fn shutdown(self) {
        let _ = self.daemon.unregister(&self.fullname);
        let _ = self.daemon.shutdown();
    }
}
