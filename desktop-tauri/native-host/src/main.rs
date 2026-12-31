use serde_json::json;
use std::fs;
use std::io::{self, Read, Write};
use std::net::{Shutdown, TcpStream};
use std::path::PathBuf;
use std::thread;

const DESKTOP_ADDRESS: &str = "127.0.0.1:47653";
const MAX_FRAME_SIZE: usize = 16 * 1024 * 1024;

fn sidecar_config_root() -> io::Result<Option<PathBuf>> {
    let executable = std::env::current_exe()?;
    let Some(directory) = executable.parent() else {
        return Ok(None);
    };
    let path = directory.join("desktop-config.json");
    if !path.is_file() {
        return Ok(None);
    }
    let config: serde_json::Value = serde_json::from_slice(&fs::read(path)?)
        .map_err(|error| io::Error::new(io::ErrorKind::InvalidData, error))?;
    let root = config
        .get("configDir")
        .and_then(serde_json::Value::as_str)
        .filter(|value| !value.trim().is_empty())
        .ok_or_else(|| io::Error::new(io::ErrorKind::InvalidData, "原生宿主配置缺少 configDir"))?;
    Ok(Some(PathBuf::from(root)))
}

fn token_path() -> io::Result<PathBuf> {
    if let Some(root) = std::env::var_os("AIBS_CONFIG_DIR") {
        return Ok(PathBuf::from(root).join("desktop-host.token"));
    }
    if let Some(root) = sidecar_config_root()? {
        return Ok(root.join("desktop-host.token"));
    }
    let root = dirs::config_dir()
        .ok_or_else(|| io::Error::new(io::ErrorKind::NotFound, "无法定位用户配置目录"))?;
    Ok(root.join("aibs").join("desktop-host.token"))
}

fn read_frame<R: Read>(reader: &mut R) -> io::Result<Option<Vec<u8>>> {
    let mut length = [0_u8; 4];
    let first = reader.read(&mut length)?;
    if first == 0 {
        return Ok(None);
    }
    reader.read_exact(&mut length[first..])?;
    let length = u32::from_le_bytes(length) as usize;
    if length > MAX_FRAME_SIZE {
        return Err(io::Error::new(io::ErrorKind::InvalidData, "消息帧过大"));
    }
    let mut payload = vec![0_u8; length];
    reader.read_exact(&mut payload)?;
    Ok(Some(payload))
}

fn write_frame<W: Write>(writer: &mut W, payload: &[u8]) -> io::Result<()> {
    let length = u32::try_from(payload.len())
        .map_err(|_| io::Error::new(io::ErrorKind::InvalidInput, "消息帧过大"))?;
    writer.write_all(&length.to_le_bytes())?;
    writer.write_all(payload)?;
    writer.flush()
}

fn write_status(message: serde_json::Value) {
    let mut stdout = io::stdout().lock();
    let _ = write_frame(&mut stdout, message.to_string().as_bytes());
}

fn run() -> io::Result<()> {
    let token = fs::read_to_string(token_path()?).map_err(|error| {
        io::Error::new(
            error.kind(),
            format!("无法读取桌面连接凭据，请先启动桌面应用：{error}"),
        )
    })?;
    let mut stream = TcpStream::connect(DESKTOP_ADDRESS)?;
    stream.set_nodelay(true)?;
    write_frame(
        &mut stream,
        json!({ "kind": "hello", "token": token.trim() })
            .to_string()
            .as_bytes(),
    )?;

    let mut network_writer = stream.try_clone()?;
    thread::spawn(move || {
        let stdin = io::stdin();
        let mut input = stdin.lock();
        loop {
            match read_frame(&mut input) {
                Ok(Some(frame)) => {
                    if write_frame(&mut network_writer, &frame).is_err() {
                        break;
                    }
                }
                Ok(None) | Err(_) => break,
            }
        }
        let _ = network_writer.shutdown(Shutdown::Both);
    });

    let stdout = io::stdout();
    let mut output = stdout.lock();
    let mut network_reader = stream;
    while let Some(frame) = read_frame(&mut network_reader)? {
        write_frame(&mut output, &frame)?;
    }
    Ok(())
}

fn main() {
    if let Err(error) = run() {
        write_status(json!({
            "kind": "status",
            "connected": false,
            "error": format!("桌面宿主尚未连接：{error}")
        }));
        eprintln!("aibs-native-host: {error}");
        std::process::exit(1);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn native_frames_round_trip() {
        let payload = br#"{"kind":"event","event":{"type":"AIBS_STATE"}}"#;
        let mut bytes = Vec::new();
        write_frame(&mut bytes, payload).unwrap();
        let decoded = read_frame(&mut bytes.as_slice()).unwrap().unwrap();
        assert_eq!(decoded, payload);
    }

    #[test]
    fn empty_input_is_clean_eof() {
        assert!(read_frame(&mut [].as_slice()).unwrap().is_none());
    }

    #[test]
    fn oversized_frame_is_rejected() {
        let length = (MAX_FRAME_SIZE as u32 + 1).to_le_bytes();
        let error = read_frame(&mut length.as_slice()).unwrap_err();
        assert_eq!(error.kind(), io::ErrorKind::InvalidData);
    }
}
