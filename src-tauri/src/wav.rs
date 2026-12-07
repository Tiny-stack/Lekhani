//! Joins WAV clips into one file, a clip at a time, so a whole chapter never has to be held in
//! memory. The clips must all be in the same format (as a speech server's are).

use std::io::{Seek, SeekFrom, Write};

use crate::error::{Error, Result};

/// The format and sound of one clip.
struct Clip<'a> {
    fmt: &'a [u8],
    channels: u16,
    rate: u32,
    bits: u16,
    pcm: &'a [u8],
}

fn bad(why: &str) -> Error {
    Error::Invalid(format!("The speech server's audio is not a WAV file this app can join: {why}."))
}

fn parse(wav: &[u8]) -> Result<Clip<'_>> {
    if wav.len() < 12 || &wav[..4] != b"RIFF" || &wav[8..12] != b"WAVE" {
        return Err(bad("it is not a WAV file"));
    }
    let (mut fmt, mut pcm) = (None, None);
    let mut at = 12;
    while at + 8 <= wav.len() {
        let id = &wav[at..at + 4];
        let size = u32::from_le_bytes(wav[at + 4..at + 8].try_into().unwrap()) as usize;
        let body = at + 8;
        // A streamed file may claim a size past its end; the sound is whatever remains.
        let end = body.saturating_add(size).min(wav.len());
        match id {
            b"fmt " => fmt = Some(&wav[body..end]),
            b"data" => {
                pcm = Some(&wav[body..end]);
                break;
            }
            _ => {}
        }
        at = end + (size & 1); // chunks are padded to an even length
    }
    let (Some(fmt), Some(pcm)) = (fmt, pcm) else { return Err(bad("a part is missing")) };
    if fmt.len() < 16 {
        return Err(bad("the format is cut short"));
    }
    let channels = u16::from_le_bytes([fmt[2], fmt[3]]);
    let rate = u32::from_le_bytes(fmt[4..8].try_into().unwrap());
    let bits = u16::from_le_bytes([fmt[14], fmt[15]]);
    if channels == 0 || bits == 0 || bits % 8 != 0 {
        return Err(bad("the format is not understood"));
    }
    Ok(Clip { fmt, channels, rate, bits, pcm })
}

pub struct Writer<W: Write + Seek> {
    out: W,
    /// The format of the first clip, once it has arrived.
    format: Option<(Vec<u8>, u16, u32, u16)>,
    data: u64,
}

const HEADER: u64 = 12; // "RIFF", size, "WAVE"

impl<W: Write + Seek> Writer<W> {
    pub fn new(out: W) -> Self {
        Writer { out, format: None, data: 0 }
    }

    /// Adds the sound of one WAV clip.
    pub fn push(&mut self, wav: &[u8]) -> Result<()> {
        let clip = parse(wav)?;
        match &self.format {
            None => {
                self.out.write_all(b"RIFF\0\0\0\0WAVE")?;
                self.out.write_all(b"fmt ")?;
                self.out.write_all(&(clip.fmt.len() as u32).to_le_bytes())?;
                self.out.write_all(clip.fmt)?;
                if clip.fmt.len() % 2 == 1 {
                    self.out.write_all(&[0])?;
                }
                self.out.write_all(b"data\0\0\0\0")?;
                self.format = Some((clip.fmt.to_vec(), clip.channels, clip.rate, clip.bits));
            }
            Some((fmt, ..)) if fmt != clip.fmt => return Err(bad("the clips are not all in the same format")),
            Some(_) => {}
        }
        let frame = usize::from(clip.channels) * usize::from(clip.bits / 8);
        // Keep whole frames only, so a cut-off clip cannot put the rest out of step.
        let whole = clip.pcm.len() - clip.pcm.len() % frame;
        self.append(&clip.pcm[..whole])
    }

    /// Adds silence. Nothing before the first clip: the format is not known yet.
    pub fn silence(&mut self, milliseconds: u32) -> Result<()> {
        let Some((_, channels, rate, bits)) = &self.format else { return Ok(()) };
        let frames = u64::from(*rate) * u64::from(milliseconds) / 1000;
        let frame = usize::from(*channels) * usize::from(bits / 8);
        // Silence is zero, except for 8-bit sound, which is centred on 128.
        let quiet = vec![if *bits == 8 { 0x80 } else { 0 }; frame * 4096];
        let mut left = frames as usize * frame;
        while left > 0 {
            let n = left.min(quiet.len());
            self.append(&quiet[..n])?;
            left -= n;
        }
        Ok(())
    }

    fn append(&mut self, pcm: &[u8]) -> Result<()> {
        // The sizes in the header are 32 bits.
        if self.data + pcm.len() as u64 + 64 > u64::from(u32::MAX) {
            return Err(Error::Invalid("The audio is too long for one WAV file (4 GB). Save it in parts.".into()));
        }
        self.out.write_all(pcm)?;
        self.data += pcm.len() as u64;
        Ok(())
    }

    /// Fills in the sizes. False if there was no sound at all.
    pub fn finish(mut self) -> Result<bool> {
        let Some((fmt, ..)) = &self.format else { return Ok(false) };
        let data_at = HEADER + 8 + fmt.len() as u64 + (fmt.len() as u64 % 2);
        let riff = data_at + 8 + self.data - 8 + self.data % 2;
        if self.data % 2 == 1 {
            self.out.write_all(&[0])?;
        }
        self.out.seek(SeekFrom::Start(4))?;
        self.out.write_all(&(riff as u32).to_le_bytes())?;
        self.out.seek(SeekFrom::Start(data_at + 4))?;
        self.out.write_all(&(self.data as u32).to_le_bytes())?;
        self.out.flush()?;
        Ok(true)
    }
}

#[cfg(test)]
pub fn test_wav(rate: u32, samples: &[i16]) -> Vec<u8> {
    let mut fmt = Vec::new();
    for v in [1u16, 1] {
        fmt.extend(v.to_le_bytes());
    }
    fmt.extend(rate.to_le_bytes());
    fmt.extend((rate * 2).to_le_bytes());
    fmt.extend(2u16.to_le_bytes());
    fmt.extend(16u16.to_le_bytes());
    let data: Vec<u8> = samples.iter().flat_map(|s| s.to_le_bytes()).collect();
    let mut wav = b"RIFF".to_vec();
    wav.extend((4 + 8 + fmt.len() + 8 + data.len()).to_le_bytes().iter().take(4));
    wav.extend(b"WAVEfmt ");
    wav.extend((fmt.len() as u32).to_le_bytes());
    wav.extend(&fmt);
    wav.extend(b"data");
    wav.extend((data.len() as u32).to_le_bytes());
    wav.extend(&data);
    wav
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Cursor;

    fn joined(parts: &[Vec<u8>], pause: u32) -> Vec<u8> {
        let mut out = Cursor::new(Vec::new());
        let mut writer = Writer::new(&mut out);
        for (i, p) in parts.iter().enumerate() {
            if i > 0 {
                writer.silence(pause).unwrap();
            }
            writer.push(p).unwrap();
        }
        assert!(writer.finish().unwrap());
        out.into_inner()
    }

    #[test]
    fn joins_clips_with_silence_and_correct_sizes() {
        let a = test_wav(1000, &[1, 2, 3]);
        let b = test_wav(1000, &[4, 5]);
        let all = joined(&[a, b], 10); // 10 ms at 1000 Hz is 10 samples
        let clip = parse(&all).unwrap();
        let samples: Vec<i16> = clip.pcm.chunks(2).map(|c| i16::from_le_bytes([c[0], c[1]])).collect();
        assert_eq!(samples, [1, 2, 3, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 4, 5]);
        assert_eq!(clip.rate, 1000);
        assert_eq!(u32::from_le_bytes(all[4..8].try_into().unwrap()) as usize, all.len() - 8);
    }

    #[test]
    fn refuses_mixed_formats_and_things_that_are_not_wav() {
        let mut out = Cursor::new(Vec::new());
        let mut writer = Writer::new(&mut out);
        writer.push(&test_wav(1000, &[1])).unwrap();
        assert!(writer.push(&test_wav(2000, &[1])).unwrap_err().to_string().contains("same format"));
        assert!(writer.push(b"ID3 not audio at all").is_err());
        assert!(!Writer::new(Cursor::new(Vec::new())).finish().unwrap());
    }

    #[test]
    fn a_cut_off_clip_loses_only_its_last_partial_sample() {
        let mut wav = test_wav(1000, &[1, 2, 3]);
        wav.pop(); // half of the last sample
        let all = joined(&[wav], 0);
        assert_eq!(parse(&all).unwrap().pcm.len(), 4);
    }

    #[test]
    fn skips_chunks_it_does_not_know() {
        let plain = test_wav(1000, &[7, 8]);
        let mut with_list = plain[..36].to_vec(); // up to the end of "fmt "
        with_list.extend(b"LIST\x03\0\0\0abc\0"); // odd length, padded
        with_list.extend(&plain[36..]);
        assert_eq!(parse(&with_list).unwrap().pcm, parse(&plain).unwrap().pcm);
    }
}
