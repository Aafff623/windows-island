//! The official Everything x64 SDK, loaded from the bundled, hash-checked DLL.

use std::{
    ffi::c_void,
    path::Path,
    sync::{Mutex, OnceLock},
};

use sha2::{Digest, Sha256};
use windows::{
    core::{BOOL, HSTRING, PCSTR, PCWSTR, PWSTR},
    Win32::{
        Foundation::HMODULE,
        System::LibraryLoader::{
            GetProcAddress, LoadLibraryExW, LOAD_LIBRARY_SEARCH_DLL_LOAD_DIR,
            LOAD_LIBRARY_SEARCH_SYSTEM32,
        },
    },
};

const DLL_SHA256: &str = "81b5be18126acd2c2b913f8f4a821e476b18393cdd3debd03387c50afd8db88f";
const MAX_PATH_UNITS: u32 = 32_768;
static SDK: OnceLock<Result<Sdk, String>> = OnceLock::new();
static CALLS: Mutex<()> = Mutex::new(());

struct Sdk {
    set_search: unsafe extern "system" fn(PCWSTR),
    set_max: unsafe extern "system" fn(u32),
    set_offset: unsafe extern "system" fn(u32),
    query: unsafe extern "system" fn(BOOL) -> BOOL,
    num_results: unsafe extern "system" fn() -> u32,
    result_path: unsafe extern "system" fn(u32, PWSTR, u32) -> u32,
    database_loaded: unsafe extern "system" fn() -> BOOL,
    last_error: unsafe extern "system" fn() -> u32,
}

impl Sdk {
    fn load(dll: &Path) -> Result<Self, String> {
        let bytes = std::fs::read(dll).map_err(|_| "Everything SDK is missing.".to_string())?;
        if format!("{:x}", Sha256::digest(bytes)) != DLL_SHA256 {
            return Err("The Everything SDK failed its integrity check.".into());
        }
        let path = HSTRING::from(dll.as_os_str());
        // SAFETY: path is a valid NUL-terminated wide string. The explicit DLL directory and
        // system32 search flags stop Windows from resolving dependencies from the current folder.
        let module = unsafe {
            LoadLibraryExW(&path, None, LOAD_LIBRARY_SEARCH_DLL_LOAD_DIR | LOAD_LIBRARY_SEARCH_SYSTEM32)
        }
        .map_err(|_| "The Everything SDK could not be loaded.".to_string())?;

        // SAFETY: the names and function pointer types match the public Everything SDK header.
        unsafe {
            Ok(Self {
                set_search: symbol::<unsafe extern "system" fn(PCWSTR)>(module, c"Everything_SetSearchW")?,
                set_max: symbol(module, c"Everything_SetMax")?,
                set_offset: symbol(module, c"Everything_SetOffset")?,
                query: symbol(module, c"Everything_QueryW")?,
                num_results: symbol(module, c"Everything_GetNumResults")?,
                result_path: symbol(module, c"Everything_GetResultFullPathNameW")?,
                database_loaded: symbol(module, c"Everything_IsDBLoaded")?,
                last_error: symbol(module, c"Everything_GetLastError")?,
            })
        }
    }
}

unsafe fn symbol<T>(module: HMODULE, name: &'static std::ffi::CStr) -> Result<T, String> {
    // SAFETY: `name` is a static NUL-terminated symbol name and `module` came from a successful
    // LoadLibraryExW call, so the call only reads the module's export table.
    let function = unsafe { GetProcAddress(module, PCSTR(name.as_ptr().cast())) }
        .ok_or_else(|| "The packaged Everything SDK is incompatible.".to_string())?;
    // SAFETY: each caller uses the signature declared by the Everything SDK for this symbol.
    Ok(unsafe { std::mem::transmute_copy::<*const c_void, T>(&(function as *const c_void)) })
}

fn sdk(dll: &Path) -> Result<&'static Sdk, String> {
    SDK.get_or_init(|| Sdk::load(dll)).as_ref().map_err(Clone::clone)
}

/// Runs a filename search through Everything's IPC. The SDK owns process-wide query state, so
/// callers are serialized; stale input is rejected by the caller before and after this call.
pub(crate) fn query(dll: &Path, search: &str, offset: u32, limit: u32) -> Result<Vec<String>, String> {
    let sdk = sdk(dll)?;
    let _call = CALLS.lock().map_err(|_| "requestFailed".to_string())?;
    // SAFETY: the strings outlive each call and the SDK functions require no other setup.
    unsafe {
        if !(sdk.database_loaded)().as_bool() {
            return Err(if (sdk.last_error)() == 2 { "notRunning" } else { "notReady" }.into());
        }
        let search = HSTRING::from(search);
        (sdk.set_search)(PCWSTR(search.as_ptr()));
        (sdk.set_offset)(offset);
        (sdk.set_max)(limit);
        if !(sdk.query)(BOOL::from(true)).as_bool() {
            return Err(if (sdk.last_error)() == 2 { "notRunning" } else { "requestFailed" }.into());
        }
        let count = (sdk.num_results)();
        let mut paths = Vec::with_capacity(count as usize);
        for index in 0..count {
            let mut buffer = vec![0u16; MAX_PATH_UNITS as usize];
            let written = (sdk.result_path)(index, PWSTR(buffer.as_mut_ptr()), MAX_PATH_UNITS);
            if written == 0 {
                return Err("requestFailed".into());
            }
            if written >= MAX_PATH_UNITS {
                return Err("pathUnavailable".into());
            }
            let end = buffer.iter().position(|unit| *unit == 0).unwrap_or(written as usize);
            paths.push(String::from_utf16_lossy(&buffer[..end]));
        }
        Ok(paths)
    }
}
