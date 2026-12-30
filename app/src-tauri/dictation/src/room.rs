//! Whether the Mac has room to keep one on-device model loaded while it loads the other, by the rule
//! the phone's `ModelRoom.kt` keeps: both stay only when what is free, less what the next one needs,
//! still leaves the system a margin. Otherwise the other is released first.

const MB: u64 = 1024 * 1024;

/// Never less than this left over for everything else. The phone keeps 768 MB; a Mac has a browser and
/// whatever else is open beside Gots, and slows down for all of it once it swaps.
pub const MIN_SPARE_BYTES: u64 = 2048 * MB;

/// What a transcription model needs beyond its files: LiteRT's tensors and work buffers.
pub const SPEECH_WORK_BYTES: u64 = 256 * MB;

/// What the system says of its own memory.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct Memory {
    pub available: u64,
    /// The system has already asked apps to give memory back.
    pub pressed: bool,
}

impl Memory {
    /// Whether a model needing `need` bytes can load beside one already in memory. Nothing known of the
    /// memory is no room.
    pub fn fits(&self, need: u64) -> bool {
        !self.pressed && self.available >= need.saturating_add(MIN_SPARE_BYTES)
    }

    /// What Windows reports through `GlobalMemoryStatusEx`: the bytes it says are free. Windows has
    /// no pressure level an app may read, so nothing is ever `pressed` there, and the free bytes alone
    /// decide whether a second model fits (ADR 0347).
    pub fn from_windows(available: u64) -> Self {
        Self {
            available,
            pressed: false,
        }
    }

    /// What `sysctl -n kern.memorystatus_level kern.memorystatus_vm_pressure_level` prints, over
    /// `total` bytes: the percentage of memory available, then 1 while nothing is wanted back.
    pub fn from_sysctl(printed: &str, total: u64) -> Self {
        let mut lines = printed.lines().map(|line| line.trim().parse::<u64>().ok());
        let percent = lines.next().flatten().unwrap_or(0).min(100);
        Self {
            available: total / 100 * percent,
            pressed: lines.next().flatten() != Some(1),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn both_stay_only_with_a_margin_left_over() {
        let memory = Memory {
            available: 4096 * MB,
            pressed: false,
        };
        assert!(memory.fits(2048 * MB));
        assert!(!memory.fits(2049 * MB));
        assert!(
            !Memory {
                pressed: true,
                ..memory
            }
            .fits(MB)
        );
        assert!(!Memory::default().fits(0));
    }

    #[test]
    fn reads_what_the_mac_says() {
        let total = 16_000 * MB;
        assert_eq!(
            Memory::from_sysctl("50\n1\n", total),
            Memory {
                available: 8_000 * MB,
                pressed: false
            }
        );
        assert!(Memory::from_sysctl("50\n2\n", total).pressed);
        assert!(!Memory::from_sysctl("", total).fits(MB));
    }

    #[test]
    fn windows_reads_free_bytes_and_never_a_pressure_level() {
        let roomy = Memory::from_windows(8_000 * MB);
        assert!(!roomy.pressed, "Windows reads no pressure level");
        assert!(roomy.fits(1_000 * MB), "8000 - 1000 keeps the margin");
        // The margin alone decides when nothing is pressed: 3000 free is not 1000 needed plus 2048.
        assert!(!Memory::from_windows(3_000 * MB).fits(1_000 * MB));
        assert!(!Memory::from_windows(0).fits(MB), "nothing known is no room");
    }
}
