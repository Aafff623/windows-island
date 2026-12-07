use reqwest::{ClientBuilder, Proxy};

use super::APP;
use super::config;
use super::resolve;

pub(crate) fn builder() -> Result<ClientBuilder, String> {
    let Some(app) = APP.get() else { return Ok(ClientBuilder::new().no_proxy()); };
    let settings = config::load(app)?;
    let resolution = resolve::resolve(&settings)?;
    let builder = ClientBuilder::new().no_proxy();
    let Some(proxy) = resolution.proxy else { return Ok(builder); };
    let endpoint = proxy.authenticated_url()?;
    let bypass = resolution.bypass;
    Ok(builder.proxy(Proxy::custom(move |url| {
        let host = url.host_str()?;
        let port = url.port_or_known_default()?;
        (!resolve::bypasses(&bypass, host, port)).then(|| endpoint.clone())
    })))
}
