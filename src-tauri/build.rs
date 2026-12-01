fn main() -> Result<(), Box<dyn std::error::Error>> {
    println!("cargo:rerun-if-changed=../release-features.json");
    let features: serde_json::Value = serde_json::from_str(include_str!("../release-features.json"))?;
    println!("cargo:rustc-check-cfg=cfg(fly_island_mail_otp)");
    if features["mailOtp"].as_bool().ok_or("release feature must be a boolean")? {
        println!("cargo:rustc-cfg=fly_island_mail_otp");
    }
    tauri_build::build();
    // Delay-loading comctl32 is an MSVC linker feature; GNU links it normally.
    if std::env::var("CARGO_CFG_TARGET_ENV").as_deref() == Ok("msvc") {
        println!("cargo:rustc-link-arg=/DELAYLOAD:comctl32.dll");
        println!("cargo:rustc-link-lib=delayimp");
    }
    Ok(())
}
