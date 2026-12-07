use std::{mem::size_of, ptr, slice};
use windows::{
    core::{HSTRING, PCWSTR},
    Win32::{
        Foundation::FILETIME,
        Graphics::Dxgi::{CreateDXGIFactory1, DXGI_ADAPTER_FLAG_SOFTWARE, IDXGIFactory1},
        NetworkManagement::{IpHelper::{FreeMibTable, GetIfTable2, MIB_IF_TABLE2}, Ndis::IfOperStatusUp},
        System::{
            Performance::{
                PdhAddEnglishCounterW, PdhCloseQuery, PdhCollectQueryData, PdhGetFormattedCounterArrayW,
                PdhGetFormattedCounterValue, PdhOpenQueryW, PDH_CSTATUS_NEW_DATA, PDH_CSTATUS_VALID_DATA,
                PDH_FMT_COUNTERVALUE, PDH_FMT_COUNTERVALUE_ITEM_W, PDH_FMT_DOUBLE, PDH_HCOUNTER, PDH_HQUERY,
                PDH_MORE_DATA,
            },
            SystemInformation::{GlobalMemoryStatusEx, MEMORYSTATUSEX},
            Threading::{GetActiveProcessorGroupCount, GetSystemTimes},
        },
    },
};

pub(crate) struct CounterQuery(PDH_HQUERY);
pub(crate) struct Counter(PDH_HCOUNTER);

impl CounterQuery {
    pub(crate) fn open() -> Option<Self> {
        let mut query = PDH_HQUERY::default();
        // SAFETY: PDH initializes the supplied query handle for a live data source.
        (unsafe { PdhOpenQueryW(PCWSTR::null(), 0, &mut query) } == 0).then_some(Self(query))
    }

    pub(crate) fn add(&self, path: &str) -> Option<Counter> {
        let mut counter = PDH_HCOUNTER::default();
        let path = HSTRING::from(path);
        // SAFETY: self owns the query, and the path and output remain valid for the call.
        (unsafe { PdhAddEnglishCounterW(self.0, &path, 0, &mut counter) } == 0).then_some(Counter(counter))
    }

    pub(crate) fn collect(&self) -> bool {
        // SAFETY: the query is live for the lifetime of self.
        unsafe { PdhCollectQueryData(self.0) == 0 }
    }

    pub(crate) fn value(&self, counter: Option<&Counter>) -> Option<f64> {
        let counter = counter?;
        let mut value = PDH_FMT_COUNTERVALUE::default();
        // SAFETY: the counter belongs to this live query and the output is writable.
        let status = unsafe { PdhGetFormattedCounterValue(counter.0, PDH_FMT_DOUBLE, None, &mut value) };
        (status == 0).then(|| double_value(value)).flatten()
    }

    pub(crate) fn instances(&self, counter: Option<&Counter>) -> Option<Vec<(String, f64)>> {
        let counter = counter?;
        let (mut bytes, mut count) = (0, 0);
        // SAFETY: null requests the required size from the live counter.
        let status = unsafe { PdhGetFormattedCounterArrayW(counter.0, PDH_FMT_DOUBLE, &mut bytes, &mut count, None) };
        if status == 0 && count == 0 {
            return Some(Vec::new());
        }
        if status != PDH_MORE_DATA || bytes == 0 || bytes > 8 * 1024 * 1024 {
            return None;
        }
        let mut buffer = vec![0_u64; (bytes as usize).div_ceil(size_of::<u64>())];
        let items = buffer.as_mut_ptr().cast::<PDH_FMT_COUNTERVALUE_ITEM_W>();
        // SAFETY: buffer has the requested size, with alignment sufficient for the output structure.
        let status = unsafe { PdhGetFormattedCounterArrayW(counter.0, PDH_FMT_DOUBLE, &mut bytes, &mut count, Some(items)) };
        if status != 0 || count as usize > buffer.len() * size_of::<u64>() / size_of::<PDH_FMT_COUNTERVALUE_ITEM_W>() {
            return None;
        }
        // SAFETY: PDH wrote count items and their null-terminated names into the live buffer.
        let items = unsafe { slice::from_raw_parts(items, count as usize) };
        Some(items.iter().filter_map(|item| {
            let value = double_value(item.FmtValue)?;
            // SAFETY: PDH supplies a null-terminated UTF-16 name for each valid array item.
            let name = unsafe { item.szName.to_string().ok()? };
            Some((name, value))
        }).collect())
    }
}

fn double_value(value: PDH_FMT_COUNTERVALUE) -> Option<f64> {
    if !matches!(value.CStatus, PDH_CSTATUS_VALID_DATA | PDH_CSTATUS_NEW_DATA) {
        return None;
    }
    // SAFETY: the caller requested PDH_FMT_DOUBLE and checked the data status.
    let value = unsafe { value.Anonymous.doubleValue };
    value.is_finite().then_some(value)
}

impl Drop for CounterQuery {
    fn drop(&mut self) {
        // SAFETY: this instance owns the handle and closes it once, including its counters.
        unsafe { PdhCloseQuery(self.0) };
    }
}

pub(crate) fn physical_memory() -> Option<(u64, u64)> {
    let mut memory = MEMORYSTATUSEX { dwLength: size_of::<MEMORYSTATUSEX>() as u32, ..Default::default() };
    // SAFETY: the output is writable and the required length is initialized.
    unsafe { GlobalMemoryStatusEx(&mut memory) }.ok()?;
    Some((memory.ullTotalPhys.checked_sub(memory.ullAvailPhys)?, memory.ullTotalPhys))
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct SystemTimes {
    pub(crate) idle: u64,
    pub(crate) kernel: u64,
    pub(crate) user: u64,
}

pub(crate) fn system_times() -> Option<SystemTimes> {
    // SAFETY: the call takes no arguments and returns the active group count.
    single_group_times(unsafe { GetActiveProcessorGroupCount() }, read_system_times)
}

fn single_group_times(groups: u16, read: impl FnOnce() -> Option<SystemTimes>) -> Option<SystemTimes> {
    (groups == 1).then(read).flatten()
}

fn read_system_times() -> Option<SystemTimes> {
    let (mut idle, mut kernel, mut user) = (FILETIME::default(), FILETIME::default(), FILETIME::default());
    // SAFETY: all three outputs are writable and stay alive for the call.
    unsafe { GetSystemTimes(Some(&mut idle), Some(&mut kernel), Some(&mut user)) }.ok()?;
    Some(SystemTimes { idle: ticks(idle), kernel: ticks(kernel), user: ticks(user) })
}

fn ticks(value: FILETIME) -> u64 {
    (u64::from(value.dwHighDateTime) << 32) | u64::from(value.dwLowDateTime)
}

pub(crate) struct Interface {
    pub(crate) id: String,
    pub(crate) label: String,
    pub(crate) wifi: bool,
    pub(crate) connected: bool,
    pub(crate) received: u64,
    pub(crate) sent: u64,
}

pub(crate) fn interfaces() -> Option<Vec<Interface>> {
    let mut table = ptr::null_mut::<MIB_IF_TABLE2>();
    // SAFETY: GetIfTable2 writes the address of its owned allocation into table.
    if unsafe { GetIfTable2(&mut table) }.0 != 0 || table.is_null() {
        return None;
    }
    // SAFETY: GetIfTable2 allocated a header followed by NumEntries contiguous MIB_IF_ROW2 rows.
    let values = unsafe {
        let rows = slice::from_raw_parts(ptr::addr_of!((*table).Table).cast(), (*table).NumEntries as usize);
        let mut values = Vec::new();
        for row in rows {
            let row: &windows::Win32::NetworkManagement::IpHelper::MIB_IF_ROW2 = row;
            if row.InterfaceAndOperStatusFlags._bitfield & 1 == 0 || !matches!(row.Type, 6 | 71) {
                continue;
            }
            values.push(Interface {
                id: format!("{:?}", row.InterfaceGuid),
                label: wide_name(&row.Description),
                wifi: row.Type == 71,
                connected: row.OperStatus == IfOperStatusUp,
                received: row.InOctets,
                sent: row.OutOctets,
            });
        }
        FreeMibTable(table.cast());
        values
    };
    Some(values)
}

pub(crate) fn adapters() -> Option<Vec<(u64, String)>> {
    // SAFETY: this creates a metadata-only DXGI factory, with no graphics device or vendor telemetry.
    let factory = unsafe { CreateDXGIFactory1::<IDXGIFactory1>() }.ok()?;
    let mut adapters = Vec::new();
    for index in 0..32 {
        // SAFETY: the factory controls and validates the adapter index.
        let Ok(adapter) = (unsafe { factory.EnumAdapters1(index) }) else { break };
        // SAFETY: adapter is a live COM object returned by the factory.
        let Ok(desc) = (unsafe { adapter.GetDesc1() }) else { continue };
        if desc.Flags & DXGI_ADAPTER_FLAG_SOFTWARE.0 as u32 == 0 {
            let luid = (u64::from(desc.AdapterLuid.HighPart as u32) << 32) | u64::from(desc.AdapterLuid.LowPart);
            adapters.push((luid, wide_name(&desc.Description)));
        }
    }
    Some(adapters)
}

fn wide_name(units: &[u16]) -> String {
    let end = units.iter().position(|unit| *unit == 0).unwrap_or(units.len());
    String::from_utf16_lossy(&units[..end])
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn group_local_times_are_never_used_as_system_times() {
        let times = SystemTimes { idle: 10, kernel: 20, user: 30 };
        assert_eq!(single_group_times(1, || Some(times)), Some(times));
        assert_eq!(single_group_times(1, || None), None);
        for groups in [0, 2, 4] {
            assert_eq!(single_group_times(groups, || panic!("partial CPU totals")), None);
        }
    }
}
