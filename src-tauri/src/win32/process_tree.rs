//! Parent process ids of every running process, for walking from a process up to
//! the program that started it (an agent session's terminal or editor).

use std::{collections::HashMap, mem::size_of};

use windows::Win32::System::Diagnostics::ToolHelp::{
    CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W, TH32CS_SNAPPROCESS,
};

use super::process::ProcessHandle;

/// Process id -> parent process id, from one snapshot of all processes. Empty when the
/// snapshot cannot be taken. A parent id may belong to a process that has since exited,
/// or been reused by a newer one; callers check start times where that matters.
pub(crate) fn parent_process_ids() -> HashMap<u32, u32> {
    let mut parents = HashMap::new();
    for_each_process(|entry| {
        parents.insert(entry.th32ProcessID, entry.th32ParentProcessID);
    });
    parents
}

fn for_each_process(mut visit: impl FnMut(&PROCESSENTRY32W)) {
    // SAFETY: a process snapshot takes no pointers; the returned handle is owned by
    // ProcessHandle, which closes it (CloseHandle closes snapshot handles too).
    let Ok(snapshot) = (unsafe { CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) }).map(ProcessHandle) else {
        return;
    };
    let mut entry = PROCESSENTRY32W { dwSize: size_of::<PROCESSENTRY32W>() as u32, ..Default::default() };
    // SAFETY: the snapshot handle is live and `entry` is a PROCESSENTRY32W with dwSize set.
    let mut more = unsafe { Process32FirstW(snapshot.0, &mut entry) }.is_ok();
    while more {
        visit(&entry);
        // SAFETY: as for Process32FirstW.
        more = unsafe { Process32NextW(snapshot.0, &mut entry) }.is_ok();
    }
}

fn executable_name(entry: &PROCESSENTRY32W) -> String {
    let length = entry.szExeFile.iter().position(|&unit| unit == 0).unwrap_or(entry.szExeFile.len());
    String::from_utf16_lossy(&entry.szExeFile[..length])
}

pub(crate) fn process_executables() -> Vec<String> {
    let mut executables = Vec::new();
    for_each_process(|entry| executables.push(executable_name(entry)));
    executables
}

/// Ids of the running processes whose executable file name is `exe_name` ("codex.exe"), matched
/// case-insensitively. Empty when the snapshot cannot be taken.
pub(crate) fn process_ids_named(exe_name: &str) -> Vec<u32> {
    let mut ids = Vec::new();
    for_each_process(|entry| {
        if executable_name(entry).eq_ignore_ascii_case(exe_name) {
            ids.push(entry.th32ProcessID);
        }
    });
    ids
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_current_process_is_listed_with_its_parent() {
        let parents = parent_process_ids();
        assert!(parents.get(&std::process::id()).is_some_and(|parent| *parent != 0));
    }

    #[test]
    fn the_current_process_is_found_by_its_file_name() {
        let exe = std::env::current_exe().ok().and_then(|path| path.file_name().map(|name| name.to_string_lossy().to_uppercase()));
        let exe = exe.unwrap_or_default();
        assert!(process_ids_named(&exe).contains(&std::process::id()));
        assert!(process_ids_named("fly-island-surely-not-running.exe").is_empty());
    }
}
