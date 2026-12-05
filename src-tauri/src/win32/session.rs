use windows::{
    core::PWSTR,
    Win32::System::RemoteDesktop::{
        WTSActive, WTSFreeMemory, WTSQuerySessionInformationW, WTSSessionInfoEx, WTSINFOEXW,
        WTS_CURRENT_SESSION, WTS_SESSIONSTATE_UNLOCK,
    },
};

pub(crate) fn is_unlocked() -> bool {
    let mut buffer = PWSTR::null();
    let mut size = 0;
    // SAFETY: both pointers refer to writable output slots. WTS allocates the returned buffer.
    if unsafe {
        WTSQuerySessionInformationW(
            None,
            WTS_CURRENT_SESSION,
            WTSSessionInfoEx,
            &mut buffer,
            &mut size,
        )
    }
    .is_err()
        || buffer.is_null()
    {
        return false;
    }
    let unlocked = if size as usize >= std::mem::size_of::<WTSINFOEXW>() {
        // SAFETY: the WTS buffer has at least the size of the documented WTSSessionInfoEx result.
        let info = unsafe { buffer.0.cast::<WTSINFOEXW>().read_unaligned() };
        if info.Level == 1 {
            // SAFETY: level 1 identifies this member of the returned union.
            let session = unsafe { info.Data.WTSInfoExLevel1 };
            session.SessionState == WTSActive
                && session.SessionFlags == WTS_SESSIONSTATE_UNLOCK as i32
        } else {
            false
        }
    } else {
        false
    };
    // SAFETY: the pointer is the allocation returned by WTS and is released exactly once.
    unsafe { WTSFreeMemory(buffer.0.cast()) };
    unlocked
}
