use super::{check_setup, Drive, Path};
#[cfg(any(test, target_os = "linux"))]
use serde_json::Value;

fn drive(
    path: &str,
    label: &str,
    uuid: &str,
    format: &str,
    free: u64,
    capacity: u64,
) -> Option<Drive> {
    let root = Path::new(path);
    if !path.starts_with('/') || path == "/" || uuid.is_empty() || capacity == 0 || free > capacity
    {
        return None;
    }
    // FAT serials are usually XXXX-XXXX. macOS may expose a full UUID instead.
    let serial = uuid
        .bytes()
        .fold(2166136261u32, |n, b| (n ^ b as u32).wrapping_mul(16777619));
    Some(Drive {
        setup: check_setup(root),
        path: path.to_string(),
        serial,
        name: label.to_string(),
        free,
        capacity,
        format: format.to_string(),
    })
}

#[cfg(any(test, target_os = "linux"))]
fn parse_linux(row: &Value) -> Option<Drive> {
    let path = row["mountpoint"].as_str()?;
    if row["rm"] != true && row["hotplug"] != true && !Path::new(path).join("Nintendo 3DS").is_dir()
    {
        return None;
    }
    let bytes = |key: &str| {
        row[key]
            .as_u64()
            .or_else(|| row[key].as_str()?.parse().ok())
    };
    let format = match row["fstype"].as_str()? {
        "vfat" if row["fsver"] == "FAT32" => "FAT32",
        other => other,
    };
    drive(
        path,
        row["label"].as_str().unwrap_or("SD"),
        row["uuid"].as_str()?,
        format,
        bytes("fsavail")?,
        bytes("fssize")?,
    )
}

#[cfg(target_os = "linux")]
pub(super) fn linux() -> Vec<Drive> {
    let output = std::process::Command::new("lsblk")
        .args([
            "--json",
            "--list",
            "--bytes",
            "--output",
            "MOUNTPOINT,LABEL,UUID,FSTYPE,FSVER,FSAVAIL,FSSIZE,RM,HOTPLUG",
        ])
        .output();
    let Ok(output) = output else { return vec![] };
    let Ok(data) = serde_json::from_slice::<Value>(&output.stdout) else {
        return vec![];
    };
    data["blockdevices"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(parse_linux)
        .collect()
}

#[cfg(target_os = "macos")]
pub(super) fn macos() -> Vec<Drive> {
    std::fs::read_dir("/Volumes")
        .into_iter()
        .flatten()
        .flatten()
        .filter_map(|entry| {
            if !entry.file_type().ok()?.is_dir() {
                return None;
            }
            let output = std::process::Command::new("/usr/sbin/diskutil")
                .args(["info", "-plist"])
                .arg(entry.path())
                .output()
                .ok()?;
            let info = plist::Value::from_reader_xml(&output.stdout[..]).ok()?;
            let dict = info.as_dictionary()?;
            let string = |k: &str| dict.get(k)?.as_string();
            let number = |k: &str| dict.get(k)?.as_unsigned_integer();
            let path = string("MountPoint")?;
            if Path::new(path) != entry.path()
                || dict.get("WritableVolume").and_then(|v| v.as_boolean()) == Some(false)
            {
                return None;
            }
            let format = match string("FilesystemName")? {
                "MS-DOS FAT32" | "MS-DOS (FAT32)" | "FAT32" => "FAT32",
                other => other,
            };
            drive(
                path,
                string("VolumeName").unwrap_or("SD"),
                string("VolumeUUID").or_else(|| string("DiskUUID"))?,
                format,
                number("FreeSpace").or_else(|| number("VolumeFreeSpace"))?,
                number("TotalSize").or_else(|| number("VolumeTotalSpace"))?,
            )
        })
        .collect()
}

#[test]
fn only_identified_fat32_volumes_are_eligible_for_install() {
    let mut row = serde_json::json!({"mountpoint":"/media/test card","rm":true,"uuid":"1234-5678","fstype":"vfat","fsavail":"25","fssize":100});
    assert_ne!(parse_linux(&row).unwrap().format, "FAT32");
    row["fsver"] = "FAT32".into();
    let card = parse_linux(&row).unwrap();
    assert_eq!(card.format, "FAT32");
    row["mountpoint"] = "/media/remounted".into();
    assert_eq!(card.serial, parse_linux(&row).unwrap().serial);
    row["uuid"] = Value::Null;
    assert!(parse_linux(&row).is_none());
}
