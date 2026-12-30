//! The audio side of local transcription, as the phone's `LocalSttAudio.kt` has it: 16 kHz mono 16-bit
//! PCM in, 20 s windows out, each sent to the 20 s mel/encoder graph.

pub const RATE: usize = 16_000;
/// 20 seconds (less one 10 ms hop): the full window the model's 20 s graph holds.
pub const WINDOW: usize = 319_840;
/// Two mel frames; a shorter tail has no text.
pub const MIN_SAMPLES: usize = 320;
/// The bucket's samples: the graph is built for 20 s.
pub const BUCKET_SAMPLES: usize = 20 * RATE;

/// Signed 16-bit little-endian mono PCM as float samples in [-1, 1).
pub fn float_from_pcm16(pcm: &[u8]) -> Vec<f32> {
    pcm.chunks_exact(2)
        .map(|pair| i16::from_le_bytes([pair[0], pair[1]]) as f32 / 32768.0)
        .collect()
}

/// A 16 kHz mono 16-bit WAV's samples; the data chunk is found by walking the chunks.
pub fn float_from_wav(wav: &[u8]) -> Result<Vec<f32>, String> {
    if wav.len() < 12 || &wav[0..4] != b"RIFF" || &wav[8..12] != b"WAVE" {
        return Err("Not a WAV file.".into());
    }
    let u16_at = |at: usize| u16::from_le_bytes([wav[at], wav[at + 1]]);
    let u32_at = |at: usize| u32::from_le_bytes([wav[at], wav[at + 1], wav[at + 2], wav[at + 3]]);
    let mut at = 12;
    let (mut format, mut channels, mut rate, mut bits) = (0, 0, 0, 0);
    while at + 8 <= wav.len() {
        let id = &wav[at..at + 4];
        let size = u32_at(at + 4) as usize;
        let body = at + 8;
        if id == b"fmt " && body + 16 <= wav.len() {
            format = u16_at(body);
            channels = u16_at(body + 2);
            rate = u32_at(body + 4);
            bits = u16_at(body + 14);
        } else if id == b"data" {
            if format != 1 || channels != 1 || rate as usize != RATE || bits != 16 {
                return Err("Audio must be 16 kHz mono 16-bit PCM.".into());
            }
            let end = (body + size).min(wav.len());
            return Ok(float_from_pcm16(&wav[body..end]));
        }
        at = body + size + (size & 1);
    }
    Err("The WAV file has no data chunk.".into())
}

/// One window's samples in a bucket-sized buffer padded with zeros.
pub fn pad_window(samples: &[f32], start: usize, count: usize, bucket: usize) -> Vec<f32> {
    let mut out = vec![0.0; bucket];
    let take = count.min(bucket).min(samples.len().saturating_sub(start));
    out[..take].copy_from_slice(&samples[start..start + take]);
    out
}

/// The windows a recording is cut into: `(start, count)`, each at most one 20 s window, a tail too
/// short to hold words left out.
pub fn windows(len: usize) -> Vec<(usize, usize)> {
    (0..len)
        .step_by(WINDOW)
        .map(|start| (start, WINDOW.min(len - start)))
        .filter(|(_, count)| *count >= MIN_SAMPLES)
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn wav(samples: &[i16]) -> Vec<u8> {
        let mut out = Vec::new();
        let data = samples.len() * 2;
        out.extend_from_slice(b"RIFF");
        out.extend_from_slice(&((36 + data) as u32).to_le_bytes());
        out.extend_from_slice(b"WAVEfmt ");
        out.extend_from_slice(&16u32.to_le_bytes());
        out.extend_from_slice(&1u16.to_le_bytes());
        out.extend_from_slice(&1u16.to_le_bytes());
        out.extend_from_slice(&16_000u32.to_le_bytes());
        out.extend_from_slice(&32_000u32.to_le_bytes());
        out.extend_from_slice(&2u16.to_le_bytes());
        out.extend_from_slice(&16u16.to_le_bytes());
        out.extend_from_slice(b"data");
        out.extend_from_slice(&(data as u32).to_le_bytes());
        for one in samples {
            out.extend_from_slice(&one.to_le_bytes());
        }
        out
    }

    #[test]
    fn reads_the_app_s_own_wav() {
        let read = float_from_wav(&wav(&[0, 16384, -32768])).unwrap();
        assert_eq!(read, vec![0.0, 0.5, -1.0]);
    }

    #[test]
    fn refuses_another_rate() {
        let mut bytes = wav(&[0; 4]);
        bytes[24..28].copy_from_slice(&44_100u32.to_le_bytes());
        assert!(float_from_wav(&bytes).is_err());
    }

    #[test]
    fn cuts_twenty_second_windows_and_drops_a_wordless_tail() {
        assert_eq!(
            windows(WINDOW * 2 + 100),
            vec![(0, WINDOW), (WINDOW, WINDOW)]
        );
        assert_eq!(
            windows(WINDOW + MIN_SAMPLES),
            vec![(0, WINDOW), (WINDOW, MIN_SAMPLES)]
        );
    }

    #[test]
    fn pads_a_short_window_with_silence() {
        let padded = pad_window(&[1.0, 2.0, 3.0], 1, 2, 4);
        assert_eq!(padded, vec![2.0, 3.0, 0.0, 0.0]);
    }
}
