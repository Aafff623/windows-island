fn main() -> Result<(), Box<dyn std::error::Error>> {
    println!("cargo:rerun-if-changed=../release-features.json");
    let features: serde_json::Value = serde_json::from_str(include_str!("../release-features.json"))?;
    println!("cargo:rustc-check-cfg=cfg(fly_island_mail_otp)");
    if features["mailOtp"].as_bool().ok_or("release feature must be a boolean")? {
        println!("cargo:rustc-cfg=fly_island_mail_otp");
    }
    println!("cargo:rerun-if-env-changed=TAURI_CONFIG");
    if std::env::var("PROFILE").as_deref() == Ok("debug") {
        let mut patch = match std::env::var("TAURI_CONFIG") {
            Ok(raw) => serde_json::from_str::<serde_json::Map<String, serde_json::Value>>(&raw)?,
            Err(std::env::VarError::NotPresent) => serde_json::Map::new(),
            Err(error) => return Err(error.into()),
        };
        patch.insert("identifier".into(), "com.ainativeisland.app.dev".into());
        let patch = serde_json::to_string(&patch)?;
        std::env::set_var("TAURI_CONFIG", &patch);
        println!("cargo:rustc-env=TAURI_CONFIG={patch}");
    }
    println!("cargo:rerun-if-changed=permissions/ente-auth");
    tauri_build::try_build(tauri_build::Attributes::new().plugin(
        "ente-auth",
        tauri_build::InlinedPlugin::new(),
    ))?;
    // Delay-loading comctl32 is an MSVC linker feature; GNU links it normally.
    if std::env::var("CARGO_CFG_TARGET_ENV").as_deref() == Ok("msvc") {
        println!("cargo:rustc-link-arg=/DELAYLOAD:comctl32.dll");
        println!("cargo:rustc-link-lib=delayimp");
    }
    Ok(())
}
