//! Network lifecycle: LocalSend HTTP(S) server plus multicast discovery.

use std::{net::IpAddr, sync::Arc, time::Duration};

use localsend::{
    discovery::{self, DeviceIdentity as CoreIdentity, DiscoveryConfig, DiscoveryEvent},
    http::server::{start_with_port, TlsConfig, ServerConfigV2},
    http::server::web::WebConfig,
    http::state::ClientInfo,
    model::discovery::{DeviceType, ProtocolType, PROTOCOL_VERSION_V2},
    multicast::{MulticastDevice, DEFAULT_MULTICAST_GROUP, DEFAULT_MULTICAST_GROUP_V6, DEFAULT_PORT},
    util::interface::{host_addresses, InterfaceFilter},
};
use tokio::sync::{mpsc, oneshot};

use super::{emit_snapshot, receiving, Service, TransferDevice};

fn client_info(alias: &str, fingerprint: &str) -> ClientInfo {
    ClientInfo {
        alias: alias.to_string(),
        version: PROTOCOL_VERSION_V2.to_string(),
        device_model: Some("AI Native Island".to_string()),
        device_type: Some(DeviceType::Desktop),
        token: fingerprint.to_string(),
    }
}

pub(super) async fn start(service: Arc<Service>) {
    let (alias, port, cert, key, fingerprint) = {
        let Ok(state) = service.state.lock() else { return };
        (state.active_alias.clone(), state.port, state.identity.cert_pem.clone(), state.identity.key_pem.clone(), state.identity.fingerprint.clone())
    };
    let tls = TlsConfig { cert: cert.clone(), private_key: key.clone() };
    let (server_tx, server_rx) = mpsc::channel(32);
    let (mut server_stop_tx, server_stop_rx) = oneshot::channel();
    let mut server = match start_with_port(
        port, Some(tls.clone()), client_info(&alias, &fingerprint), None,
        Some(ServerConfigV2 { pin: None, verify_checksums: true, event_tx: server_tx.clone() }),
        WebConfig::default(), server_stop_rx,
    ).await {
        Ok(server) => Some(server),
        Err(first) if port != 0 => {
            eprintln!("file transfer port {port} unavailable ({first}); trying an ephemeral port");
            let (stop_tx, stop_rx) = oneshot::channel();
            match start_with_port(0, Some(tls), client_info(&alias, &fingerprint), None,
                Some(ServerConfigV2 { pin: None, verify_checksums: true, event_tx: server_tx }),
                WebConfig::default(), stop_rx).await {
                Ok(server) => { server_stop_tx = stop_tx; Some(server) }
                Err(error) => { set_error(&service, format!("无法启动接收服务：{error}")); None }
            }
        }
        Err(error) => { set_error(&service, format!("无法启动接收服务：{error}")); None }
    };
    let Some(ref running_server) = server else { return };
    let actual_port = running_server.port();
    let (discovery_tx, discovery_rx) = mpsc::channel(64);
    let (discovery_stop_tx, discovery_stop_rx) = oneshot::channel();
    let device = MulticastDevice {
        alias: alias.clone(),
        version: PROTOCOL_VERSION_V2.to_string(),
        device_model: Some("AI Native Island".to_string()),
        device_type: Some(DeviceType::Desktop),
        fingerprint: fingerprint.clone(),
        port: actual_port,
        protocol: ProtocolType::Https,
        download: false,
    };
    let discovery = discovery::start(DiscoveryConfig {
        group: DEFAULT_MULTICAST_GROUP,
        group_v6: Some(DEFAULT_MULTICAST_GROUP_V6),
        port: DEFAULT_PORT,
        interface_filter: InterfaceFilter::default(),
        device,
        identity: CoreIdentity { cert_pem: cert, private_key_pem: key },
        timeout: Duration::from_millis(500),
        event_tx: Some(discovery_tx),
    }, discovery_stop_rx).await;
    if let Some(error) = discovery.multicast_error() {
        set_error(&service, format!("局域网广播不可用：{error}"));
    }
    discovery.announce().await;

    if let Ok(mut state) = service.state.lock() {
        state.running = true;
        state.port = actual_port;
        if state.error.as_deref().is_some_and(|error| error.starts_with("无法启动接收服务")) {
            state.error = None;
        }
    }
    if let Ok(mut slot) = service.server.lock() { *slot = server.take().map(Arc::new); }
    if let Ok(mut slot) = service.discovery.lock() { *slot = Some(Arc::new(discovery)); }
    if let Ok(mut slot) = service.server_stop.lock() { *slot = Some(server_stop_tx); }
    if let Ok(mut slot) = service.discovery_stop.lock() { *slot = Some(discovery_stop_tx); }
    emit_snapshot(&service);

    tauri::async_runtime::spawn(receiving::pump(service.clone(), server_rx));
    tauri::async_runtime::spawn(discovery_pump(service.clone(), discovery_rx));
}

fn set_error(service: &Service, message: String) {
    if let Ok(mut state) = service.state.lock() { state.error = Some(message); }
    emit_snapshot(service);
}

pub(super) fn update_devices(service: &Service) {
    let Some(discovery) = service.discovery.lock().ok().and_then(|guard| guard.clone()) else { return };
    let own = service.state.lock().ok().map(|state| state.identity.fingerprint.clone()).unwrap_or_default();
    let local_addresses = host_addresses().unwrap_or_default();
    let mut devices = Vec::new();
    for stateful in discovery.devices() {
        if !stateful.confirmed || stateful.device.fingerprint == own { continue; }
        let Some(http) = remote_channel(&stateful, &local_addresses) else { continue };
        devices.push(TransferDevice {
            fingerprint: stateful.device.fingerprint.clone(),
            alias: stateful.device.alias.clone(),
            model: stateful.device.device_model.clone(),
            device_type: stateful.device.device_type.clone().map(|kind| format!("{kind:?}")),
            host: http.host.clone(),
            port: http.port,
            protocol: http.protocol.as_str().to_string(),
            available: true,
        });
    }
    devices.sort_by_key(|a| a.alias.to_lowercase());
    if let Ok(mut state) = service.state.lock() { state.devices = devices; }
}

pub(super) fn remote_channel<'a>(
    device: &'a discovery::StatefulDevice,
    local_addresses: &[IpAddr],
) -> Option<&'a discovery::HttpChannel> {
    device.get_ranked_channels().into_iter().filter_map(|channel| channel.http())
        .find(|http| !same_host(&http.host, local_addresses))
}

fn same_host(host: &str, local_addresses: &[IpAddr]) -> bool {
    let host = host.split('%').next().unwrap_or(host);
    let Ok(address) = host.parse::<IpAddr>() else { return false };
    let address = address.to_canonical();
    address.is_loopback() || local_addresses.iter().any(|local| local.to_canonical() == address)
}

async fn discovery_pump(service: Arc<Service>, mut events: mpsc::Receiver<DiscoveryEvent>) {
    let mut ticker = tokio::time::interval(Duration::from_secs(2));
    loop {
        tokio::select! {
            event = events.recv() => {
                let Some(event) = event else { break };
                if matches!(event, DiscoveryEvent::MulticastFailed) {
                    set_error(&service, "局域网广播中断，请刷新设备或重启应用。".to_string());
                }
                update_devices(&service);
                emit_snapshot(&service);
            }
            _ = ticker.tick() => {
                update_devices(&service);
                emit_snapshot(&service);
            }
        }
    }
}

pub(super) fn observe_registration(service: &Service, ip: &localsend::http::server::PeerIp, info: &localsend::http::dto_v2::RegisterDtoV2) {
    let Some(discovery) = service.discovery.lock().ok().and_then(|guard| guard.clone()) else { return };
    let host = ip.ip.to_string();
    if same_host(&host, &host_addresses().unwrap_or_default()) {
        return;
    }
    let device = localsend::discovery::DiscoveredDevice {
        alias: info.alias.clone(),
        version: info.version.clone(),
        device_model: info.device_model.clone(),
        device_type: info.device_type.clone(),
        fingerprint: info.fingerprint.clone(),
        channel: localsend::discovery::DeviceChannel::Http(localsend::discovery::HttpChannel {
            host,
            port: info.port,
            protocol: info.protocol,
        }),
        download: info.download,
    };
    tauri::async_runtime::spawn(async move { discovery.observe_inbound(device).await; });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn nearby_self_filter_uses_addresses_not_display_names() {
        let local = ["192.168.56.1".parse().unwrap(), "fe80::42".parse().unwrap()];
        for host in ["192.168.56.1", "::ffff:192.168.56.1", "fe80::42%12", "127.0.0.1", "::1"] {
            assert!(same_host(host, &local), "{host}");
        }
        for host in ["192.168.56.2", "fe80::43%12", "F23"] {
            assert!(!same_host(host, &local), "{host}");
        }
    }
}

