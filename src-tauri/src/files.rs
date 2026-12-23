use std::{
    fs::{self, File},
    io::{Read, Seek, SeekFrom, Write},
    path::Path,
};
type Result<T> = std::result::Result<T, String>;
fn err(e: impl std::fmt::Display) -> String {
    e.to_string()
}
fn read32(f: &mut File, pos: u64) -> Option<u64> {
    let mut b = [0; 4];
    f.seek(SeekFrom::Start(pos)).ok()?;
    f.read_exact(&mut b).ok()?;
    Some(u32::from_le_bytes(b) as u64)
}
// The title ID follows the signature block in the title metadata (TMD).
pub fn title_id(p: &Path) -> Option<String> {
    let mut f = File::open(p).ok()?;
    let align = |n: u64| (n + 63) & !63;
    let start = align(read32(&mut f, 0)?) + align(read32(&mut f, 8)?) + align(read32(&mut f, 12)?);
    let sig = (read32(&mut f, start)? as u32).swap_bytes();
    let off = match sig {
        0x10000 | 0x10003 => 0x240,
        0x10001 | 0x10004 => 0x140,
        0x10002 | 0x10005 => 0x80,
        _ => return None,
    };
    f.seek(SeekFrom::Start(start + off + 0x4c)).ok()?;
    let mut buf = [0; 8];
    f.read_exact(&mut buf).ok()?;
    Some(format!("{:016X}", u64::from_be_bytes(buf)))
}

pub fn packet(urls: &[String]) -> Vec<u8> {
    let body = urls.join("\n") + "\n";
    let mut v = (body.len() as u32).to_be_bytes().to_vec();
    v.extend(body.as_bytes());
    v
}

pub fn copy_files(
    root: &Path,
    games: &[(&str, u64)],
    cancelled: impl Fn() -> bool,
    notify: impl Fn(u64),
) -> Result<String> {
    let dir = root.join("cias");
    if !dir.exists() {
        fs::create_dir(&dir).map_err(err)?
    }
    if !dir.symlink_metadata().map_err(err)?.is_dir()
        || dir.canonicalize().map_err(err)?.parent()
            != Some(root.canonicalize().map_err(err)?.as_path())
    {
        return Err("Unsafe destination folder.".into());
    }
    let mut n = 1;
    let batch = loop {
        let path = dir.join(format!("Transfer {n:03}"));
        match fs::create_dir(&path) {
            Ok(()) => break path,
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => n += 1,
            Err(e) => return Err(err(e)),
        }
    };
    let mut done = 0;
    let mut buf = vec![0; 1024 * 1024];
    for (i, &(path, bytes)) in games.iter().enumerate() {
        let mut input = File::open(path).map_err(err)?;
        let filename = Path::new(path)
            .file_name()
            .ok_or("Invalid file")?
            .to_string_lossy();
        let dest = batch.join(format!("{:03} {filename}", i + 1));
        let part = dest.with_extension("part");
        let mut output = File::create_new(&part).map_err(err)?;
        let mut left = bytes;
        let result = (|| -> Result<()> {
            while left > 0 {
                if cancelled() {
                    return Err("Stopped. Completed files remain in the batch folder.".into());
                }
                let size = buf.len().min(left as usize);
                input.read_exact(&mut buf[..size]).map_err(err)?;
                output.write_all(&buf[..size]).map_err(err)?;
                done += size as u64;
                left -= size as u64;
                notify(done)
            }
            output.sync_all().map_err(err)?;
            Ok(())
        })();
        drop(output);
        if let Err(error) = result {
            let _ = fs::remove_file(&part);
            return Err(error);
        }
        fs::rename(part, dest).map_err(err)?;
    }
    Ok(batch.display().to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn urls_use_network_byte_order() {
        let p = packet(&["http://a".into(), "http://b".into()]);
        assert_eq!(p, b"\0\0\0\x12http://a\nhttp://b\n");
    }
    #[test]
    fn copy_and_identify() {
        let root = std::env::temp_dir().join(format!(
            "pocket-shelf-test-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        fs::create_dir(&root).unwrap();
        let file = root.join("Example.cia");
        let mut data = vec![0u8; 0x240];
        data[..4].copy_from_slice(&0x40u32.to_le_bytes());
        data[0x40..0x44].copy_from_slice(&0x10004u32.to_be_bytes());
        data[0x1cc..0x1d4].copy_from_slice(&0x0004000000030800u64.to_be_bytes());
        fs::write(&file, &data).unwrap();
        assert_eq!(title_id(&file).unwrap(), "0004000000030800");
        let files = [(file.to_str().unwrap(), data.len() as u64)];
        for n in 1..=2 {
            let folder = copy_files(&root, &files, || false, |_| {}).unwrap();
            assert!(folder.ends_with(&format!("Transfer {n:03}")));
            assert_eq!(
                fs::read(Path::new(&folder).join("001 Example.cia")).unwrap(),
                data
            );
        }
        assert!(copy_files(&root, &files, || true, |_| {}).is_err());
        assert_eq!(
            fs::read_dir(root.join("cias/Transfer 003"))
                .unwrap()
                .count(),
            0
        );
        assert_eq!(fs::read(file).unwrap(), data);
        fs::remove_dir_all(root).unwrap();
    }
}
