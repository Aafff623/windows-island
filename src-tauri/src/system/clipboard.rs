//! Plain clipboard writes that do not depend on clipboard history.

use arboard::Clipboard;
use std::thread;
use std::time::Duration;

const WRITE_ATTEMPTS: usize = 8;
const WRITE_RETRY_DELAY: Duration = Duration::from_millis(35);

pub(crate) fn copy_private_text(owner: windows::Win32::Foundation::HWND, text: &str) -> Result<(), ()> {
    use clipboard_win::{options::NoClear, raw, register_format};
    let format = register_format("ExcludeClipboardContentFromMonitorProcessing").ok_or(())?;
    let _guard = clipboard_win::Clipboard::new_attempts_for(owner.0, 3).map_err(|_| ())?;
    raw::empty().map_err(|_| ())?;
    raw::set_without_clear(format.get(), &[0]).map_err(|_| ())?;
    raw::set_string_with(text, NoClear).map_err(|_| ())
}

/// Copies text to the clipboard, retrying briefly because another process may
/// hold the clipboard open. Used for one-off codes (mail OTP, AI replies).
pub(crate) fn copy_text(text: &str) -> Result<(), String> {
    let mut last_error = None;

    for attempt in 0..WRITE_ATTEMPTS {
        match Clipboard::new().and_then(|mut clipboard| clipboard.set_text(text.to_owned())) {
            Ok(()) => return Ok(()),
            Err(error) => {
                last_error = Some(error);
                if attempt + 1 < WRITE_ATTEMPTS {
                    thread::sleep(WRITE_RETRY_DELAY);
                }
            }
        }
    }

    Err(format!(
        "Failed to set clipboard text after {WRITE_ATTEMPTS} attempts: {}",
        last_error
            .map(|error| error.to_string())
            .unwrap_or_else(|| "unknown error".to_string())
    ))
}
