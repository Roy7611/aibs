use rusqlite::Connection;
use serde_json::{json, Value};
use std::collections::HashMap;
use std::error::Error;
use std::fs;
use std::io::{self, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::path::PathBuf;
use std::sync::{mpsc, Arc, Mutex};
use std::thread;
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter};
use tokio::sync::oneshot;
use uuid::Uuid;

const DESKTOP_ADDRESS: &str = "127.0.0.1:47653";
const MAX_FRAME_SIZE: usize = 16 * 1024 * 1024;
const REQUEST_TIMEOUT: Duration = Duration::from_secs(120);

type PendingRequests = Arc<Mutex<HashMap<String, oneshot::Sender<Value>>>>;
type Outbound = Arc<Mutex<Option<mpsc::Sender<Value>>>>;

fn timestamp() -> String {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs()
        .to_string()
}

pub(crate) fn config_root() -> io::Result<PathBuf> {
    if let Some(root) = std::env::var_os("AIBS_CONFIG_DIR") {
        return Ok(PathBuf::from(root));
    }
    let root = dirs::config_dir()
        .ok_or_else(|| io::Error::new(io::ErrorKind::NotFound, "无法定位用户配置目录"))?;
    Ok(root.join("aibs"))
}

fn load_or_create_token(root: &PathBuf) -> io::Result<String> {
    fs::create_dir_all(root)?;
    let path = root.join("desktop-host.token");
    if path.exists() {
        let token = fs::read_to_string(&path)?;
        if !token.trim().is_empty() {
            return Ok(token.trim().to_owned());
        }
    }
    let token = format!("{}{}", Uuid::new_v4(), Uuid::new_v4());
    fs::write(path, &token)?;
    Ok(token)
}

struct EventStore {
    connection: Mutex<Connection>,
}

impl EventStore {
    fn open(root: &PathBuf) -> Result<Self, Box<dyn Error>> {
        fs::create_dir_all(root)?;
        let connection = Connection::open(root.join("aibs-desktop.sqlite3"))?;
        connection.execute_batch(
            "CREATE TABLE IF NOT EXISTS desktop_requests (
                id TEXT PRIMARY KEY,
                request_type TEXT NOT NULL,
                state TEXT NOT NULL,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL,
                result TEXT
            );
            CREATE TABLE IF NOT EXISTS desktop_events (
                seq INTEGER PRIMARY KEY AUTOINCREMENT,
                topic_id TEXT,
                event_type TEXT NOT NULL,
                received_at TEXT NOT NULL,
                payload TEXT NOT NULL
            );",
        )?;
        Ok(Self {
            connection: Mutex::new(connection),
        })
    }

    fn start_request(&self, id: &str, request_type: &str) -> Result<(), String> {
        let now = timestamp();
        self.connection
            .lock()
            .map_err(|_| "事件数据库锁不可用".to_owned())?
            .execute(
                "INSERT INTO desktop_requests
                    (id, request_type, state, created_at, updated_at)
                 VALUES (?1, ?2, 'pending', ?3, ?3)",
                rusqlite::params![id, request_type, now],
            )
            .map_err(|error| error.to_string())?;
        Ok(())
    }

    fn finish_request(&self, id: &str, state: &str, result: &Value) {
        if let Ok(connection) = self.connection.lock() {
            let _ = connection.execute(
                "UPDATE desktop_requests SET state = ?2, updated_at = ?3, result = ?4
                 WHERE id = ?1",
                rusqlite::params![id, state, timestamp(), result.to_string()],
            );
        }
    }

    fn record_event(&self, event: &Value) {
        let event_type = event
            .get("type")
            .and_then(Value::as_str)
            .unwrap_or("unknown");
        let topic_id = event.get("topicId").and_then(Value::as_str);
        if let Ok(connection) = self.connection.lock() {
            let _ = connection.execute(
                "INSERT INTO desktop_events (topic_id, event_type, received_at, payload)
                 VALUES (?1, ?2, ?3, ?4)",
                rusqlite::params![topic_id, event_type, timestamp(), event.to_string()],
            );
        }
    }

    #[cfg(test)]
    fn event_count(&self) -> i64 {
        self.connection
            .lock()
            .unwrap()
            .query_row("SELECT COUNT(*) FROM desktop_events", [], |row| row.get(0))
            .unwrap()
    }
}

pub struct DesktopCore {
    pending: PendingRequests,
    outbound: Outbound,
    store: Arc<EventStore>,
}

impl DesktopCore {
    pub fn start(app: AppHandle) -> Result<Self, Box<dyn Error>> {
        let root = config_root()?;
        let token = load_or_create_token(&root)?;
        let store = Arc::new(EventStore::open(&root)?);
        let pending: PendingRequests = Arc::new(Mutex::new(HashMap::new()));
        let outbound: Outbound = Arc::new(Mutex::new(None));
        let listener = TcpListener::bind(DESKTOP_ADDRESS)?;

        {
            let pending = Arc::clone(&pending);
            let outbound = Arc::clone(&outbound);
            let store = Arc::clone(&store);
            thread::spawn(move || {
                for stream in listener.incoming() {
                    let Ok(stream) = stream else { continue };
                    let pending = Arc::clone(&pending);
                    let outbound = Arc::clone(&outbound);
                    let store = Arc::clone(&store);
                    let token = token.clone();
                    let app = app.clone();
                    thread::spawn(move || {
                        if let Err(error) =
                            handle_connection(stream, app, pending, outbound, store, token)
                        {
                            eprintln!("桌面宿主连接已断开：{error}");
                        }
                    });
                }
            });
        }

        Ok(Self {
            pending,
            outbound,
            store,
        })
    }

    pub fn is_connected(&self) -> bool {
        self.outbound
            .lock()
            .map(|outbound| outbound.is_some())
            .unwrap_or(false)
    }

    pub async fn request(&self, message: Value) -> Result<Value, String> {
        let request_type = message
            .get("type")
            .and_then(Value::as_str)
            .ok_or_else(|| "桌面请求缺少 type".to_owned())?
            .to_owned();
        let id = Uuid::new_v4().to_string();
        self.store.start_request(&id, &request_type)?;
        let (sender, receiver) = oneshot::channel();
        self.pending
            .lock()
            .map_err(|_| "请求状态锁不可用".to_owned())?
            .insert(id.clone(), sender);

        let envelope = json!({ "kind": "request", "id": id, "payload": message });
        let send_result = self
            .outbound
            .lock()
            .map_err(|_| "宿主连接锁不可用".to_owned())?
            .as_ref()
            .ok_or_else(|| "浏览器伴侣插件尚未连接".to_owned())
            .and_then(|outbound| {
                outbound
                    .send(envelope)
                    .map_err(|_| "浏览器伴侣插件连接已断开".to_owned())
            });
        if let Err(error) = send_result {
            self.pending
                .lock()
                .ok()
                .and_then(|mut pending| pending.remove(&id));
            let result = json!({ "ok": false, "error": error });
            self.store.finish_request(&id, "error", &result);
            return Err(error);
        }

        match tokio::time::timeout(REQUEST_TIMEOUT, receiver).await {
            Ok(Ok(result)) => {
                let state = if result.get("ok").and_then(Value::as_bool) == Some(true) {
                    "done"
                } else {
                    "error"
                };
                self.store.finish_request(&id, state, &result);
                Ok(result)
            }
            Ok(Err(_)) => {
                let error = "插件未返回请求结果".to_owned();
                self.store
                    .finish_request(&id, "error", &json!({ "error": error }));
                Err(error)
            }
            Err(_) => {
                self.pending
                    .lock()
                    .ok()
                    .and_then(|mut pending| pending.remove(&id));
                let error = "插件请求超时，桌面事件日志已保留".to_owned();
                self.store
                    .finish_request(&id, "timeout", &json!({ "error": error }));
                Err(error)
            }
        }
    }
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

fn write_frame<W: Write>(writer: &mut W, payload: &Value) -> io::Result<()> {
    let payload = payload.to_string();
    let length = u32::try_from(payload.len())
        .map_err(|_| io::Error::new(io::ErrorKind::InvalidInput, "消息帧过大"))?;
    writer.write_all(&length.to_le_bytes())?;
    writer.write_all(payload.as_bytes())?;
    writer.flush()
}

fn handle_connection(
    mut stream: TcpStream,
    app: AppHandle,
    pending: PendingRequests,
    outbound: Outbound,
    store: Arc<EventStore>,
    token: String,
) -> io::Result<()> {
    stream.set_nodelay(true)?;
    stream.set_read_timeout(Some(Duration::from_secs(5)))?;
    let hello = read_frame(&mut stream)?
        .ok_or_else(|| io::Error::new(io::ErrorKind::UnexpectedEof, "缺少宿主握手"))?;
    let hello: Value = serde_json::from_slice(&hello)?;
    if hello.get("kind").and_then(Value::as_str) != Some("hello")
        || hello.get("token").and_then(Value::as_str) != Some(token.as_str())
    {
        return Err(io::Error::new(
            io::ErrorKind::PermissionDenied,
            "宿主握手校验失败",
        ));
    }
    stream.set_read_timeout(None)?;

    let (sender, receiver) = mpsc::channel::<Value>();
    {
        let mut active = outbound
            .lock()
            .map_err(|_| io::Error::new(io::ErrorKind::Other, "宿主连接锁不可用"))?;
        if active.is_some() {
            write_frame(
                &mut stream,
                &json!({ "kind": "status", "connected": false, "error": "已有浏览器宿主连接" }),
            )?;
            return Ok(());
        }
        *active = Some(sender);
    }
    let _ = app.emit("aibs-desktop-status", json!({ "connected": true }));

    let writer_stream = stream.try_clone()?;
    let writer = thread::spawn(move || {
        let mut stream = writer_stream;
        for message in receiver {
            if write_frame(&mut stream, &message).is_err() {
                break;
            }
        }
    });

    let read_result = (|| -> io::Result<()> {
        while let Some(frame) = read_frame(&mut stream)? {
            let message: Value = serde_json::from_slice(&frame)?;
            match message.get("kind").and_then(Value::as_str) {
                Some("response") => {
                    if let Some(id) = message.get("id").and_then(Value::as_str) {
                        let result = message
                            .get("result")
                            .cloned()
                            .unwrap_or_else(|| json!({ "ok": false, "error": "插件响应为空" }));
                        let waiter = pending
                            .lock()
                            .ok()
                            .and_then(|mut pending| pending.remove(id));
                        if let Some(waiter) = waiter {
                            let _ = waiter.send(result);
                        }
                    }
                }
                Some("event") => {
                    if let Some(event) = message.get("event") {
                        store.record_event(event);
                        if event.get("type").and_then(Value::as_str) == Some("AIBS_STATE") {
                            let _ = app.emit("aibs-extension-state", event.clone());
                        }
                    }
                }
                Some("status") => {
                    let _ = app.emit("aibs-desktop-status", message.clone());
                }
                _ => {}
            }
        }
        Ok(())
    })();

    outbound
        .lock()
        .ok()
        .and_then(|mut outbound| outbound.take());
    if let Ok(mut pending) = pending.lock() {
        let disconnected: Vec<_> = pending.drain().collect();
        for (id, waiter) in disconnected {
            let result = json!({ "ok": false, "error": "浏览器伴侣插件已断开" });
            store.finish_request(&id, "error", &result);
            let _ = waiter.send(result);
        }
    }
    let _ = app.emit("aibs-desktop-status", json!({ "connected": false }));
    let _ = writer.join();
    read_result
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn event_store_persists_requests_and_events() {
        let root = std::env::temp_dir().join(format!("aibs-store-test-{}", Uuid::new_v4()));
        let store = EventStore::open(&root).unwrap();
        store.start_request("request-1", "AIBS_GET_STATE").unwrap();
        store.finish_request("request-1", "done", &json!({ "ok": true }));
        store.record_event(&json!({ "type": "AIBS_STATE", "topicId": "topic-1" }));
        assert_eq!(store.event_count(), 1);
        let state: String = store
            .connection
            .lock()
            .unwrap()
            .query_row(
                "SELECT state FROM desktop_requests WHERE id = 'request-1'",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(state, "done");
        drop(store);
        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn native_frames_round_trip() {
        let value = json!({ "kind": "request", "id": "request-1", "payload": { "type": "AIBS_GET_STATE" } });
        let mut bytes = Vec::new();
        write_frame(&mut bytes, &value).unwrap();
        let decoded = read_frame(&mut bytes.as_slice()).unwrap().unwrap();
        let decoded: Value = serde_json::from_slice(&decoded).unwrap();
        assert_eq!(decoded, value);
    }
}
