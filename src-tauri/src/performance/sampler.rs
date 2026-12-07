use std::{collections::BTreeMap, time::{Duration, Instant}};

use crate::win32::performance::{self, Counter, CounterQuery, Interface, SystemTimes};
use super::{Devices, Sample};

type InstanceValues = Vec<(String, f64)>;
const DEVICE_REFRESH: Duration = Duration::from_secs(30);
const MAX_RATE_GAP: Duration = Duration::from_secs(12);

pub(super) struct Sampler {
    counters: Option<Counters>,
    full: bool,
    pdh_warmed: bool,
    interfaces: BTreeMap<String, (Instant, u64, u64)>,
    adapters: Vec<(u64, String)>,
    adapter_check: Option<Instant>,
    system_times: Option<(Instant, SystemTimes)>,
    sampled: bool,
}

struct Counters {
    query: CounterQuery,
    cpu: Option<Counter>,
    cpu_frequency: Option<Counter>,
    cpu_performance: Option<Counter>,
    disk_idle: Option<Counter>,
    disk_read: Option<Counter>,
    disk_write: Option<Counter>,
    gpu: Option<Counter>,
}

impl Counters {
    fn open(full: bool) -> Option<Self> {
        let query = CounterQuery::open()?;
        let cpu = query.add(r"\Processor Information(_Total)\% Processor Time");
        let full_counter = |path| full.then(|| query.add(path)).flatten();
        Some(Self {
            cpu,
            cpu_frequency: full_counter(r"\Processor Information(*)\Processor Frequency"),
            cpu_performance: full_counter(r"\Processor Information(*)\% Processor Performance"),
            disk_idle: full_counter(r"\PhysicalDisk(*)\% Idle Time"),
            disk_read: full_counter(r"\PhysicalDisk(*)\Disk Read Bytes/sec"),
            disk_write: full_counter(r"\PhysicalDisk(*)\Disk Write Bytes/sec"),
            gpu: full_counter(r"\GPU Engine(*)\Utilization Percentage"),
            query,
        })
    }

    fn instances(&self, counter: &Option<Counter>) -> Option<InstanceValues> {
        self.query.instances(counter.as_ref())
    }
}

impl Sampler {
    pub(super) fn new(full: bool) -> Self {
        Self {
            counters: Counters::open(full),
            full,
            pdh_warmed: false,
            interfaces: BTreeMap::new(),
            adapters: Vec::new(),
            adapter_check: None,
            system_times: None,
            sampled: false,
        }
    }

    pub(super) fn sample(&mut self, now: Instant) -> Sample {
        self.sample_with_times(now, performance::system_times(), CounterQuery::collect)
    }

    fn sample_with_times(
        &mut self,
        now: Instant,
        times: Option<SystemTimes>,
        collect: impl FnOnce(&CounterQuery) -> bool,
    ) -> Sample {
        let memory = performance::physical_memory();
        let mut sample = Sample {
            memory_used: memory.map(|(used, _)| used),
            memory_total: memory.map(|(_, total)| total),
            warming: !std::mem::replace(&mut self.sampled, true),
            ..Sample::default()
        };
        if self.full {
            if self.adapter_check.is_none_or(|previous| now.duration_since(previous) >= DEVICE_REFRESH) {
                if let Some(adapters) = performance::adapters() {
                    self.adapters = adapters;
                }
                self.adapter_check = Some(now);
            }
            if let Some(interfaces) = performance::interfaces() {
                let devices = self.network(interfaces, now);
                (sample.ethernet, sample.wifi) = (Some(devices.0), Some(devices.1));
            } else {
                self.interfaces.clear();
            }
        }
        let previous_times = std::mem::replace(&mut self.system_times, times.map(|times| (now, times)))
            .filter(|(previous, _)| now > *previous && now.duration_since(*previous) <= MAX_RATE_GAP)
            .map(|(_, times)| times);
        let mut pdh_cpu = None;
        if let Some(counters) = &self.counters {
            if collect(&counters.query) {
                if std::mem::replace(&mut self.pdh_warmed, true) {
                    pdh_cpu = counters.query.value(counters.cpu.as_ref());
                    if self.full {
                        sample.cpu_ghz = cpu_frequency(counters.instances(&counters.cpu_frequency), counters.instances(&counters.cpu_performance));
                        sample.disks = disks(counters.instances(&counters.disk_idle), counters.instances(&counters.disk_read), counters.instances(&counters.disk_write));
                        sample.gpus = Some(gpus(&self.adapters, counters.instances(&counters.gpu)));
                    }
                }
            } else {
                self.counters = None;
                self.pdh_warmed = false;
            }
        }
        if self.counters.is_none() {
            self.counters = Counters::open(self.full);
        }
        sample.cpu = cpu_value(pdh_cpu, previous_times, times);
        sample
    }

    fn network(&mut self, interfaces: Vec<Interface>, now: Instant) -> (Vec<Devices>, Vec<Devices>) {
        let mut ethernet = Vec::new();
        let mut wifi = Vec::new();
        let mut previous = std::mem::take(&mut self.interfaces);
        for interface in interfaces {
            let (rx, tx) = if interface.connected {
                self.interfaces.insert(interface.id.clone(), (now, interface.received, interface.sent));
                previous.remove(&interface.id).map_or((None, None), |(earlier, received, sent)| {
                    let elapsed = now.duration_since(earlier);
                    (rate(received, interface.received, elapsed), rate(sent, interface.sent, elapsed))
                })
            } else {
                (None, None)
            };
            let list = if interface.wifi { &mut wifi } else { &mut ethernet };
            list.push(Devices { id: interface.id, label: interface.label, connected: interface.connected, primary: rx, secondary: tx, tertiary: None });
        }
        ethernet.sort_by_key(|item| !item.connected);
        wifi.sort_by_key(|item| !item.connected);
        (ethernet, wifi)
    }
}

fn rate(before: u64, after: u64, elapsed: Duration) -> Option<f64> {
    if elapsed.is_zero() || elapsed > MAX_RATE_GAP {
        return None;
    }
    Some(after.checked_sub(before)? as f64 / elapsed.as_secs_f64())
}

fn percent(value: f64) -> f64 {
    value.clamp(0.0, 100.0)
}

fn cpu_times(previous: Option<SystemTimes>, current: Option<SystemTimes>) -> Option<f64> {
    let previous = previous?;
    let current = current?;
    let kernel = current.kernel.checked_sub(previous.kernel)?;
    let user = current.user.checked_sub(previous.user)?;
    let idle = current.idle.checked_sub(previous.idle)?;
    let total = kernel.checked_add(user)?;
    if total == 0 {
        return None;
    }
    let busy = total.checked_sub(idle)?;
    Some(busy as f64 / total as f64 * 100.0)
}

fn cpu_value(pdh: Option<f64>, previous: Option<SystemTimes>, current: Option<SystemTimes>) -> Option<f64> {
    pdh.map(percent).or_else(|| cpu_times(previous, current))
}

fn cpu_frequency(frequency: Option<InstanceValues>, performance: Option<InstanceValues>) -> Option<f64> {
    let frequency: BTreeMap<_, _> = frequency?.into_iter().collect();
    let (sum, count) = performance?.into_iter().filter_map(|(name, ratio)| {
        if !name.split(',').all(|part| part.parse::<u16>().is_ok()) || ratio <= 0.0 {
            return None;
        }
        let mhz = *frequency.get(&name)?;
        (mhz > 0.0).then_some(mhz * ratio / 100_000.0)
    }).fold((0.0, 0), |(sum, count), value| (sum + value, count + 1));
    (count > 0).then(|| sum / f64::from(count))
}

fn disks(idle: Option<InstanceValues>, read: Option<InstanceValues>, write: Option<InstanceValues>) -> Option<Vec<Devices>> {
    let mut devices = BTreeMap::<u32, Devices>::new();
    if idle.is_none() && read.is_none() && write.is_none() {
        return None;
    }
    for (values, field) in [(idle.as_ref(), DiskField::Activity), (read.as_ref(), DiskField::Read), (write.as_ref(), DiskField::Write)] {
        for (name, value) in values.into_iter().flatten() {
            let Some(index) = name.split_whitespace().next().and_then(|entry| entry.parse().ok()) else { continue };
            let device = devices.entry(index).or_insert_with(|| Devices {
                id: format!("physical:{index}"), label: disk_label(index, name), connected: true, primary: None, secondary: None, tertiary: None,
            });
            let value = match field {
                DiskField::Activity => 100.0 - percent(*value),
                DiskField::Read | DiskField::Write => value.max(0.0),
            };
            match field {
                DiskField::Activity => device.primary = Some(value),
                DiskField::Read => device.secondary = Some(value),
                DiskField::Write => device.tertiary = Some(value),
            }
        }
    }
    Some(devices.into_values().collect())
}

enum DiskField { Activity, Read, Write }

fn disk_label(index: u32, name: &str) -> String {
    match name.split_whitespace().skip(1).collect::<Vec<_>>().join(" ") {
        volumes if volumes.is_empty() => format!("磁盘 {index}"),
        volumes => format!("磁盘 {index} · {volumes}"),
    }
}

fn engine_identity(name: &str) -> Option<(u64, u32, u32)> {
    let (_, identity) = name.split_once("_luid_")?;
    let mut parts = identity.split('_');
    let high = u32::from_str_radix(parts.next()?.strip_prefix("0x")?, 16).ok()?;
    let low = u32::from_str_radix(parts.next()?.strip_prefix("0x")?, 16).ok()?;
    if parts.next()? != "phys" { return None; }
    let physical = parts.next()?.parse().ok()?;
    if parts.next()? != "eng" { return None; }
    let engine = parts.next()?.parse().ok()?;
    Some(((u64::from(high) << 32) | u64::from(low), physical, engine))
}

fn gpus(adapters: &[(u64, String)], instances: Option<InstanceValues>) -> Vec<Devices> {
    let mut engines = BTreeMap::<_, f64>::new();
    for (name, value) in instances.into_iter().flatten() {
        if let Some(key) = engine_identity(&name) {
            *engines.entry(key).or_default() += value.max(0.0);
        }
    }
    adapters.iter().map(|(id, label)| Devices {
        id: format!("{id:016x}"),
        label: label.clone(),
        connected: true,
        primary: engines.iter().filter(|((luid, _, _), _)| luid == id)
            .map(|(_, value)| percent(*value)).reduce(f64::max),
        secondary: None,
        tertiary: None,
    }).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rate_rejects_resets_and_sleep_gaps_but_keeps_zero() {
        assert_eq!(rate(50, 50, Duration::from_secs(1)), Some(0.0));
        assert_eq!(rate(50, 10, Duration::from_secs(1)), None);
        assert_eq!(rate(50, 100, Duration::from_secs(100)), None);
        assert_eq!(rate(50, 100, Duration::from_millis(500)), Some(100.0));
    }

    #[test]
    fn aggregates_each_gpu_engine_including_compute_and_video_by_identity() {
        let row = |pid, adapter, physical, engine, kind, value| (
            format!("pid_{pid}_luid_0x00000000_0x{adapter:08x}_phys_{physical}_eng_{engine}_engtype_{kind}"), value
        );
        let devices = gpus(&[(16, "same".into()), (32, "same".into()), (48, "missing".into())], Some(vec![
            row(1, 16, 0, 2, "Compute", 40.0), row(2, 16, 0, 2, "Compute", 45.0),
            row(1, 16, 0, 0, "3D", 20.0), row(1, 16, 1, 2, "VideoDecode", 50.0),
            row(1, 32, 0, 4, "VideoEncode", 24.0),
        ]));
        assert_eq!(devices.iter().map(|device| device.primary).collect::<Vec<_>>(), [Some(85.0), Some(24.0), None]);
    }

    #[test]
    fn disk_activity_uses_idle_and_ignores_total_instance() {
        let input = Some(vec![("0 C: D:".into(), 90.0), ("2 E:".into(), 100.0), ("_Total".into(), 10.0)]);
        let devices = disks(input, None, None).unwrap();
        assert_eq!(devices.len(), 2);
        assert_eq!(devices[0].primary, Some(10.0));
        assert_eq!(devices[1].primary, Some(0.0));
    }

    #[test]
    fn disk_identity_survives_instance_label_changes() {
        let before = disks(Some(vec![("0 C:".into(), 90.0)]), None, None).unwrap();
        let after = disks(Some(vec![("0 C: D:".into(), 90.0)]), None, None).unwrap();
        assert_eq!(before[0].id, "physical:0");
        assert_eq!(before[0].id, after[0].id);
        assert_eq!(after[0].label, "磁盘 0 · C: D:");
        let two = disks(Some(vec![("0 C:".into(), 90.0), ("1 C:".into(), 90.0)]), None, None).unwrap();
        assert_eq!(two.len(), 2);
        assert_ne!(two[0].id, two[1].id);
    }

    #[test]
    fn cpu_fallback_uses_system_times_when_pdh_has_no_value() {
        let previous = SystemTimes { idle: 100, kernel: 200, user: 100 };
        let current = SystemTimes { idle: 140, kernel: 260, user: 140 };
        assert_eq!(cpu_times(Some(previous), Some(current)), Some(60.0));
        assert_eq!(cpu_times(None, Some(previous)), None);
        assert_eq!(cpu_times(Some(previous), None), None);
        assert_eq!(cpu_times(Some(previous), Some(previous)), None);
        assert_eq!(cpu_times(Some(previous), Some(SystemTimes { idle: 50, kernel: 240, user: 120 })), None);
        assert_eq!(cpu_value(Some(42.0), Some(previous), Some(current)), Some(42.0));
        assert_eq!(cpu_value(None, Some(previous), Some(current)), Some(60.0));
        assert_eq!(cpu_value(Some(120.0), None, None), Some(100.0));
    }

    #[test]
    fn sampler_keeps_cpu_baseline_when_pdh_is_absent_or_fails() {
        let mut sampler = Sampler::new(false);
        sampler.counters = None;
        let start = Instant::now();
        let at = |seconds| start + Duration::from_secs(seconds);
        let times = |slot: u64| Some(SystemTimes { idle: slot * 40, kernel: slot * 60, user: slot * 40 });
        let first = sampler.sample_with_times(at(0), times(10), |_| panic!("no query opened"));
        assert!(first.warming);
        assert_eq!(first.cpu, None);
        assert!(sampler.counters.is_some(), "an empty Windows PDH query should open");
        let second = sampler.sample_with_times(at(1), times(11), |_| false);
        assert!(!second.warming);
        assert_eq!(second.cpu, Some(60.0));
        assert_eq!(sampler.sample_with_times(at(2), times(12), |_| false).cpu, Some(60.0));
        assert_eq!(sampler.sample_with_times(at(15), times(25), |_| false).cpu, None);
        assert_eq!(sampler.sample_with_times(at(16), times(26), |_| false).cpu, Some(60.0));
        assert_eq!(sampler.sample_with_times(at(17), None, |_| false).cpu, None);
        assert_eq!(sampler.sample_with_times(at(18), times(28), |_| false).cpu, None);
    }

    #[test]
    fn system_times_advance_on_single_group_hosts() {
        let Some(first) = performance::system_times() else { return };
        std::thread::sleep(Duration::from_millis(50));
        let second = performance::system_times().expect("system times");
        assert!(second.kernel >= first.kernel);
        assert!(second.user >= first.user);
        assert!(second.idle >= first.idle);
        assert!(second.kernel - first.kernel + second.user - first.user > 0);
    }
}
