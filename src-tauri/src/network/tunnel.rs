use std::{
    io::{Read, Write},
    net::{TcpStream, ToSocketAddrs},
    time::Duration,
};

use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};

use super::{
    APP,
    config::{self, ProxyProtocol},
    resolve,
};

const MAX_HEADER: usize = 8 * 1024;

pub(crate) trait ReadWrite: Read + Write {}
impl<T: Read + Write> ReadWrite for T {}

pub(crate) struct TunnelStream {
    inner: Box<dyn ReadWrite + Send>,
    socket: TcpStream,
}

impl TunnelStream {
    pub(crate) fn set_read_timeout(&self, timeout: Option<Duration>) -> std::io::Result<()> {
        self.socket.set_read_timeout(timeout)
    }
}

impl Read for TunnelStream {
    fn read(&mut self, buffer: &mut [u8]) -> std::io::Result<usize> {
        self.inner.read(buffer)
    }
}

impl Write for TunnelStream {
    fn write(&mut self, buffer: &[u8]) -> std::io::Result<usize> {
        self.inner.write(buffer)
    }

    fn flush(&mut self) -> std::io::Result<()> {
        self.inner.flush()
    }
}

/// Connects to `host:port`, through the selected proxy unless it is bypassed.
/// The second value is a clone of the base TCP connection used to interrupt IDLE.
pub(crate) fn connect(host: &str, port: u16, timeout: Duration) -> Result<(TunnelStream, TcpStream), String> {
    let app = APP.get().ok_or("network:unavailable")?;
    let settings = config::load(app)?;
    let resolution = resolve::resolve(&settings)?;
    let Some(proxy) = resolution.proxy.filter(|_| !resolve::bypasses(&resolution.bypass, host, port)) else {
        let stream = connect_direct(host, port, timeout)?;
        stream.set_read_timeout(Some(timeout)).map_err(|_| "network:connect")?;
        stream.set_write_timeout(Some(timeout)).map_err(|_| "network:connect")?;
        let interrupt = stream.try_clone().map_err(|_| "network:connect")?;
        return Ok((TunnelStream { inner: Box::new(stream), socket: interrupt.try_clone().map_err(|_| "network:connect")? }, interrupt));
    };
    let base = connect_direct(proxy.host(), proxy.port(), timeout)?;
    let interrupt = base.try_clone().map_err(|_| "network:connect")?;
    base.set_read_timeout(Some(timeout)).map_err(|_| "network:connect")?;
    base.set_write_timeout(Some(timeout)).map_err(|_| "network:connect")?;
    let stream: Box<dyn ReadWrite + Send> = match proxy.protocol() {
        ProxyProtocol::Http => {
            let mut stream = base;
            http_connect(&mut stream, host, port, &proxy)?;
            Box::new(stream)
        }
        ProxyProtocol::Https => {
            let tls = native_tls::TlsConnector::new().map_err(|_| "network:tls")?;
            let mut stream = tls.connect(proxy.host(), base).map_err(|_| "network:proxyTls")?;
            http_connect(&mut stream, host, port, &proxy)?;
            Box::new(stream)
        }
        ProxyProtocol::Socks5 => {
            let mut stream = base;
            socks5_connect(&mut stream, host, port, &proxy)?;
            Box::new(stream)
        }
    };
    Ok((TunnelStream { inner: stream, socket: interrupt.try_clone().map_err(|_| "network:connect")? }, interrupt))
}

fn connect_direct(host: &str, port: u16, timeout: Duration) -> Result<TcpStream, String> {
    let addresses = (host, port).to_socket_addrs().map_err(|_| "network:dns")?;
    for address in addresses {
        if let Ok(stream) = TcpStream::connect_timeout(&address, timeout) {
            let _ = stream.set_nodelay(true);
            return Ok(stream);
        }
    }
    Err("network:connect".into())
}

fn http_connect(stream: &mut impl ReadWrite, host: &str, port: u16, proxy: &resolve::EffectiveProxy) -> Result<(), String> {
    let authority = if host.contains(':') && !host.starts_with('[') { format!("[{host}]:{port}") } else { format!("{host}:{port}") };
    let mut request = format!("CONNECT {authority} HTTP/1.1\r\nHost: {authority}\r\nProxy-Connection: keep-alive\r\n");
    if !proxy.username().is_empty() {
        let basic = BASE64.encode(format!("{}:{}", proxy.username(), proxy.password().unwrap_or("")));
        request.push_str(&format!("Proxy-Authorization: Basic {basic}\r\n"));
    }
    request.push_str("\r\n");
    stream.write_all(request.as_bytes()).map_err(|_| "network:proxyConnect")?;
    stream.flush().map_err(|_| "network:proxyConnect")?;
    let mut response = Vec::new();
    let mut byte = [0u8; 1];
    while !response.ends_with(b"\r\n\r\n") {
        if response.len() >= MAX_HEADER {
            return Err("network:proxyProtocol".into());
        }
        if stream.read(&mut byte).map_err(|_| "network:proxyConnect")? == 0 {
            return Err("network:proxyConnect".into());
        }
        response.push(byte[0]);
    }
    let status = response.split(|byte| *byte == b'\n').next().unwrap_or_default();
    let code = std::str::from_utf8(status).ok().and_then(|line| line.split_whitespace().nth(1));
    match code {
        Some("200") => Ok(()),
        Some("407") => Err("network:proxyAuth".into()),
        Some(code) if code.starts_with('4') || code.starts_with('5') => Err("network:proxyRejected".into()),
        _ => Err("network:proxyProtocol".into()),
    }
}

fn socks5_connect(stream: &mut TcpStream, host: &str, port: u16, proxy: &resolve::EffectiveProxy) -> Result<(), String> {
    let auth = !proxy.username().is_empty();
    let methods: &[u8] = if auth { &[0x00, 0x02] } else { &[0x00] };
    let mut greeting = vec![0x05, methods.len() as u8];
    greeting.extend_from_slice(methods);
    stream.write_all(&greeting).map_err(|_| "network:proxyConnect")?;
    let mut choice = [0u8; 2];
    stream.read_exact(&mut choice).map_err(|_| "network:proxyConnect")?;
    if choice[0] != 0x05 || choice[1] == 0xFF {
        return Err(if choice[1] == 0xFF { "network:proxyAuth" } else { "network:proxyProtocol" }.into());
    }
    if choice[1] == 0x02 {
        let user = proxy.username().as_bytes();
        let password = proxy.password().unwrap_or("").as_bytes();
        if user.len() > 255 || password.len() > 255 {
            return Err("network:proxyAuth".into());
        }
        let mut message = vec![0x01, user.len() as u8];
        message.extend_from_slice(user);
        message.push(password.len() as u8);
        message.extend_from_slice(password);
        stream.write_all(&message).map_err(|_| "network:proxyConnect")?;
        let mut result = [0u8; 2];
        stream.read_exact(&mut result).map_err(|_| "network:proxyConnect")?;
        if result[1] != 0 {
            return Err("network:proxyAuth".into());
        }
    }
    let host = host.trim_matches(['[', ']']).as_bytes();
    if host.len() > 255 {
        return Err("network:invalidAddress".into());
    }
    let mut request = vec![0x05, 0x01, 0x00, 0x03, host.len() as u8];
    request.extend_from_slice(host);
    request.extend_from_slice(&port.to_be_bytes());
    stream.write_all(&request).map_err(|_| "network:proxyConnect")?;
    let mut reply = [0u8; 4];
    stream.read_exact(&mut reply).map_err(|_| "network:proxyConnect")?;
    if reply[0] != 0x05 {
        return Err("network:proxyProtocol".into());
    }
    if reply[1] != 0 {
        return Err(match reply[1] {
            0x02 => "network:proxyAuth",
            0x05 => "network:dns",
            _ => "network:proxyRejected",
        }.into());
    }
    let address_len = match reply[3] {
        0x01 => 4,
        0x03 => {
            let mut length = [0u8; 1];
            stream.read_exact(&mut length).map_err(|_| "network:proxyProtocol")?;
            length[0] as usize
        }
        0x04 => 16,
        _ => return Err("network:proxyProtocol".into()),
    };
    let mut discard = vec![0u8; address_len + 2];
    stream.read_exact(&mut discard).map_err(|_| "network:proxyProtocol")?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use std::{
        io::{Read, Write},
        net::{TcpListener, TcpStream},
        thread,
    };

    use super::*;

    fn read_headers(stream: &mut TcpStream) -> String {
        let mut bytes = Vec::new();
        let mut byte = [0u8; 1];
        while !bytes.ends_with(b"\r\n\r\n") {
            stream.read_exact(&mut byte).expect("header byte");
            bytes.push(byte[0]);
        }
        String::from_utf8(bytes).expect("utf8 header")
    }

    #[test]
    fn http_connect_keeps_the_target_and_returns_the_tunnel() {
        let listener = TcpListener::bind(("127.0.0.1", 0)).expect("listener");
        let address = listener.local_addr().expect("address");
        let server = thread::spawn(move || {
            let (mut stream, _) = listener.accept().expect("accept");
            let request = read_headers(&mut stream);
            assert!(request.starts_with("CONNECT example.com:443 HTTP/1.1\r\n"));
            stream.write_all(b"HTTP/1.1 200 Connection Established\r\n\r\nok").expect("reply");
        });
        let mut client = TcpStream::connect(address).expect("client");
        let proxy = resolve::EffectiveProxy::test(ProxyProtocol::Http, "127.0.0.1", address.port(), "", "");
        http_connect(&mut client, "example.com", 443, &proxy).expect("connect");
        let mut reply = [0u8; 2];
        client.read_exact(&mut reply).expect("tunneled bytes");
        assert_eq!(&reply, b"ok");
        server.join().expect("server");
    }

    #[test]
    fn http_proxy_authentication_is_sent_without_exposing_it_in_errors() {
        let listener = TcpListener::bind(("127.0.0.1", 0)).expect("listener");
        let address = listener.local_addr().expect("address");
        let server = thread::spawn(move || {
            let (mut stream, _) = listener.accept().expect("accept");
            let request = read_headers(&mut stream);
            assert!(request.contains("Proxy-Authorization: Basic dTpw\r\n"));
            stream.write_all(b"HTTP/1.1 407 Proxy Authentication Required\r\n\r\n").expect("reply");
        });
        let mut client = TcpStream::connect(address).expect("client");
        let proxy = resolve::EffectiveProxy::test(ProxyProtocol::Http, "127.0.0.1", address.port(), "u", "p");
        assert_eq!(http_connect(&mut client, "example.com", 443, &proxy), Err("network:proxyAuth".into()));
        server.join().expect("server");
    }

    #[test]
    fn socks5_uses_domain_name_and_returns_the_tunnel() {
        let listener = TcpListener::bind(("127.0.0.1", 0)).expect("listener");
        let address = listener.local_addr().expect("address");
        let server = thread::spawn(move || {
            let (mut stream, _) = listener.accept().expect("accept");
            let mut greeting = [0u8; 3];
            stream.read_exact(&mut greeting).expect("greeting");
            assert_eq!(greeting, [0x05, 0x01, 0x00]);
            stream.write_all(&[0x05, 0x00]).expect("method");
            let mut request = [0u8; 5];
            stream.read_exact(&mut request).expect("request");
            assert_eq!(&request[..4], &[0x05, 0x01, 0x00, 0x03]);
            let mut host = vec![0u8; request[4] as usize];
            stream.read_exact(&mut host).expect("host");
            assert_eq!(&host, b"example.com");
            let mut port = [0u8; 2];
            stream.read_exact(&mut port).expect("port");
            assert_eq!(u16::from_be_bytes(port), 443);
            stream.write_all(&[0x05, 0x00, 0x00, 0x01, 127, 0, 0, 1, 0, 80, b'o', b'k']).expect("reply");
        });
        let mut client = TcpStream::connect(address).expect("client");
        let proxy = resolve::EffectiveProxy::test(ProxyProtocol::Socks5, "127.0.0.1", address.port(), "", "");
        socks5_connect(&mut client, "example.com", 443, &proxy).expect("socks");
        let mut reply = [0u8; 2];
        client.read_exact(&mut reply).expect("tunneled bytes");
        assert_eq!(&reply, b"ok");
        server.join().expect("server");
    }
}
