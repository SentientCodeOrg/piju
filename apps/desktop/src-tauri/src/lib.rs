use std::{
    collections::HashMap,
    fs,
    path::{Path, PathBuf},
    sync::{Mutex, atomic::{AtomicBool, AtomicU64, Ordering}},
};

use base64::Engine;
use keyring::{Entry, Error as KeyringError};
use rusqlite::{
    Connection, OpenFlags,
    hooks::{AuthAction, AuthContext, Authorization},
    params_from_iter,
    types::{Value as SqliteValue, ValueRef},
};
use serde::Deserialize;
use tauri::{AppHandle, Manager, State};
mod calendars;
mod release;
mod reminders;
mod reminders_import;
mod spotlight;

#[derive(Default)]
struct DatabaseConnections(Mutex<HashMap<String, Connection>>);

#[derive(Deserialize)]
#[serde(tag = "type", content = "value", rename_all = "snake_case")]
enum BoundValue {
    Text(String),
    Integer(i64),
    Real(f64),
    Null,
    Blob(Vec<u8>),
}

impl From<BoundValue> for SqliteValue {
    fn from(value: BoundValue) -> Self {
        match value {
            BoundValue::Text(value) => Self::Text(value),
            BoundValue::Integer(value) => Self::Integer(value),
            BoundValue::Real(value) => Self::Real(value),
            BoundValue::Null => Self::Null,
            BoundValue::Blob(value) => Self::Blob(value),
        }
    }
}

fn profile_filename(profile_id: &str) -> Result<String, ()> {
    if profile_id.is_empty()
        || profile_id.len() > 128
        || !profile_id
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || byte == b'-' || byte == b'_')
    {
        return Err(());
    }

    Ok(format!("profile-{profile_id}.sqlite3"))
}

fn database_path(app_data: &Path, profile_id: &str) -> Result<PathBuf, ()> {
    let profiles = app_data.join("profiles");
    let database = profiles.join(profile_filename(profile_id)?);

    if database.parent() != Some(profiles.as_path()) || !database.starts_with(app_data) {
        return Err(());
    }

    Ok(database)
}

fn verified_database_path(app_data: &Path, profile_id: &str) -> Result<PathBuf, ()> {
    fs::create_dir_all(app_data).map_err(|_| ())?;
    let app_data = app_data.canonicalize().map_err(|_| ())?;
    make_private(&app_data)?;
    let profiles = app_data.join("profiles");

    match fs::symlink_metadata(&profiles) {
        Ok(metadata) if metadata.file_type().is_symlink() || !metadata.is_dir() => return Err(()),
        Ok(_) => {}
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
            fs::create_dir(&profiles).map_err(|_| ())?;
        }
        Err(_) => return Err(()),
    }

    make_private(&profiles)?;

    let profiles = profiles.canonicalize().map_err(|_| ())?;
    if profiles.parent() != Some(app_data.as_path()) {
        return Err(());
    }

    let database = database_path(&profiles.parent().ok_or(())?, profile_id)?;
    match fs::symlink_metadata(&database) {
        Ok(metadata) if metadata.file_type().is_symlink() => Err(()),
        Ok(_) => {
            let resolved = database.canonicalize().map_err(|_| ())?;
            if resolved.parent() == Some(profiles.as_path()) {
                Ok(database)
            } else {
                Err(())
            }
        }
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(database),
        Err(_) => Err(()),
    }
}

fn make_private(path: &Path) -> Result<(), ()> {
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;

        fs::set_permissions(path, fs::Permissions::from_mode(0o700)).map_err(|_| ())?;
    }

    Ok(())
}

fn protect_connection(connection: &Connection) {
    connection.authorizer(Some(|context: AuthContext<'_>| match context.action {
        AuthAction::Attach { .. } | AuthAction::Detach { .. } => Authorization::Deny,
        AuthAction::Function { function_name }
            if function_name.eq_ignore_ascii_case("load_extension") =>
        {
            Authorization::Deny
        }
        AuthAction::Pragma { pragma_name, .. }
            if matches!(
                pragma_name.to_ascii_lowercase().as_str(),
                "data_store_directory" | "temp_store_directory"
            ) =>
        {
            Authorization::Deny
        }
        _ => Authorization::Allow,
    }));
}

fn app_database<'a, R: tauri::Runtime>(
    connections: &'a mut HashMap<String, Connection>,
    app: &AppHandle<R>,
    profile_id: &str,
) -> Result<&'a mut Connection, ()> {
    if !connections.contains_key(profile_id) {
        let app_data = app.path().app_data_dir().map_err(|_| ())?;
        let database = verified_database_path(&app_data, profile_id)?;
        let connection = Connection::open_with_flags(
            database,
            OpenFlags::SQLITE_OPEN_READ_WRITE
                | OpenFlags::SQLITE_OPEN_CREATE
                | OpenFlags::SQLITE_OPEN_NOFOLLOW,
        )
        .map_err(|_| ())?;
        protect_connection(&connection);
        connections.insert(profile_id.to_owned(), connection);
    }

    connections.get_mut(profile_id).ok_or(())
}

fn json_value(value: ValueRef<'_>) -> Result<serde_json::Value, ()> {
    match value {
        ValueRef::Null => Ok(serde_json::Value::Null),
        ValueRef::Integer(value) => Ok(value.into()),
        ValueRef::Real(value) => serde_json::Number::from_f64(value)
            .map(serde_json::Value::Number)
            .ok_or(()),
        ValueRef::Text(value) => Ok(serde_json::Value::String(
            std::str::from_utf8(value).map_err(|_| ())?.to_owned(),
        )),
        ValueRef::Blob(value) => Ok(serde_json::Value::Array(
            value
                .iter()
                .map(|byte| serde_json::Value::from(*byte))
                .collect(),
        )),
    }
}

fn local_database_error<T>(result: Result<T, ()>) -> Result<T, String> {
    result.map_err(|_| "The local database command could not be completed.".to_owned())
}

/// Off the main thread AND off the async workers. A plain command runs on the
/// macOS main thread, so a read queued behind a sync write on the connection
/// mutex froze WebKit's paint for seconds; `command(async)` only moves it to a
/// tokio worker, which then blocks on that mutex and the SQLite I/O, starving
/// every other async command. The blocking pool is where waiting belongs.
async fn database_work<R: tauri::Runtime, T: Send + 'static>(
    app: AppHandle<R>,
    work: impl FnOnce(&AppHandle<R>, &DatabaseConnections) -> Result<T, ()> + Send + 'static,
) -> Result<T, String> {
    local_database_error(
        tauri::async_runtime::spawn_blocking(move || work(&app, &app.state::<DatabaseConnections>()))
            .await
            .unwrap_or(Err(())),
    )
}

// Generic over the runtime so the capability test can run it on the mock one.
#[tauri::command]
async fn sqlite_execute<R: tauri::Runtime>(
    app: AppHandle<R>,
    profile_id: String,
    sql: String,
    params: Vec<BoundValue>,
) -> Result<Vec<serde_json::Value>, String> {
    database_work(app, move |app, connections| {
        let mut connections = connections.0.lock().map_err(|_| ())?;
        let connection = app_database(&mut connections, app, &profile_id)?;
        let mut statement = connection.prepare(&sql).map_err(|_| ())?;
        let columns = statement
            .column_names()
            .iter()
            .map(|name| (*name).to_owned())
            .collect::<Vec<_>>();
        let values = params
            .into_iter()
            .map(SqliteValue::from)
            .collect::<Vec<_>>();
        let mut rows = statement.query(params_from_iter(values)).map_err(|_| ())?;
        let mut result = Vec::new();

        while let Some(row) = rows.next().map_err(|_| ())? {
            let mut object = serde_json::Map::new();

            for (index, column) in columns.iter().enumerate() {
                object.insert(
                    column.clone(),
                    json_value(row.get_ref(index).map_err(|_| ())?)?,
                );
            }

            result.push(serde_json::Value::Object(object));
        }

        Ok(result)
    })
    .await
}

#[tauri::command]
async fn sqlite_execute_script(app: AppHandle, profile_id: String, sql: String) -> Result<(), String> {
    database_work(app, move |app, connections| {
        let mut connections = connections.0.lock().map_err(|_| ())?;
        app_database(&mut connections, app, &profile_id)?
            .execute_batch(&sql)
            .map_err(|_| ())
    })
    .await
}

#[tauri::command]
async fn sqlite_close(app: AppHandle, profile_id: String) -> Result<(), String> {
    database_work(app, move |_, connections| {
        let mut connections = connections.0.lock().map_err(|_| ())?;

        if let Some(connection) = connections.remove(&profile_id) {
            connection.close().map_err(|_| ())?;
        }

        Ok(())
    })
    .await
}

fn remove_database_files(
    app_data: &Path,
    profile_id: &str,
    connections: &HashMap<String, Connection>,
) -> Result<(), ()> {
    if connections.contains_key(profile_id) {
        return Err(());
    }
    let database = verified_database_path(app_data, profile_id)?;
    let files = [
        database.clone(),
        database.with_extension("sqlite3-wal"),
        database.with_extension("sqlite3-shm"),
    ];
    // Validate every sidecar before removing anything; never follow symlinks
    // or accept a path from JavaScript. The same canonical-parent boundary as
    // database open applies to this one profile's erasure.
    for file in &files {
        match fs::symlink_metadata(file) {
            Ok(metadata) if !metadata.is_file() || metadata.file_type().is_symlink() => {
                return Err(());
            }
            Ok(_) => {}
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
            Err(_) => return Err(()),
        }
    }
    for file in files {
        match fs::remove_file(file) {
            Ok(()) => {}
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
            Err(_) => return Err(()),
        }
    }
    Ok(())
}

#[tauri::command]
async fn sqlite_remove(app: AppHandle, profile_id: String) -> Result<(), String> {
    database_work(app, move |app, connections| {
        let connections = connections.0.lock().map_err(|_| ())?;
        let app_data = app.path().app_data_dir().map_err(|_| ())?;
        remove_database_files(&app_data, &profile_id, &connections)?;
        purge_attachment_cache(&app.path().app_cache_dir().map_err(|_| ())?)
    })
    .await
}

fn credential_entry(service: &str, profile_id: &str) -> Result<Entry, ()> {
    profile_filename(profile_id)?;
    Entry::new(service, profile_id).map_err(|_| ())
}

#[tauri::command]
fn credential_load(app: AppHandle, profile_id: String) -> Result<Option<String>, String> {
    let entry = credential_entry(&app.config().identifier, &profile_id)
        .map_err(|_| "The platform credential vault could not be read.".to_owned())?;

    match entry.get_password() {
        Ok(token) => Ok(Some(token)),
        Err(KeyringError::NoEntry) => Ok(None),
        Err(_) => Err("The platform credential vault could not be read.".to_owned()),
    }
}

#[tauri::command]
fn credential_save(app: AppHandle, profile_id: String, token: String) -> Result<(), String> {
    credential_entry(&app.config().identifier, &profile_id)
        .and_then(|entry| entry.set_password(&token).map_err(|_| ()))
        .map_err(|_| "The platform credential vault could not be updated.".to_owned())
}

#[tauri::command]
fn credential_remove(app: AppHandle, profile_id: String) -> Result<(), String> {
    let entry = credential_entry(&app.config().identifier, &profile_id)
        .map_err(|_| "The platform credential vault could not be updated.".to_owned())?;

    match entry.delete_credential() {
        Ok(()) | Err(KeyringError::NoEntry) => Ok(()),
        Err(_) => Err("The platform credential vault could not be updated.".to_owned()),
    }
}

/// The server's own ceiling (`TaskAttachmentService::validateBasics()`),
/// checked again here so a compromised or buggy renderer cannot make this
/// process hold more than one attachment's worth of a file in memory at once.
const MAX_ATTACHMENT_BYTES: u64 = 25 * 1024 * 1024;

fn attachment_io_error<T>(result: Result<T, ()>) -> Result<T, String> {
    result.map_err(|_| "That file could not be read.".to_owned())
}

/// A single path component, never a traversal.
///
/// ⚠️ SPLIT BY HAND ON BOTH SEPARATORS, NOT `Path::file_name()`. That method
/// only recognises `\` as a separator when THIS BINARY is compiled for
/// Windows — on the macOS build a name forged with `\` would pass through as
/// one long, untouched component. Bundle targets are `dmg` and `nsis`
/// (`tauri.conf.json`), so this one function has to be correct on both, on
/// either host, which `rsplit` on both characters is.
fn sanitize_attachment_name(name: &str) -> String {
    let cleaned: String = name
        .rsplit(['/', '\\'])
        .next()
        .unwrap_or("")
        .chars()
        .filter(|c| *c != '\0')
        .collect();

    if cleaned.is_empty() || cleaned == "." || cleaned == ".." {
        "attachment".to_owned()
    } else {
        cleaned
    }
}

// camelCase to match every other command's JS-facing shape (`sqlite_execute`'s
// `profileId` argument, this file's own convention) — serde does not follow
// `#[tauri::command]`'s own argument renaming, so a return type says so itself.
#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct ReadAttachment {
    name: String,
    contents_base64: String,
}

/**
 * Read one file already resolved to a concrete path, refusing a symlink, a
 * directory, a FIFO or anything over the upload's own ceiling before it is
 * ever read into memory. The checks are made on the OPENED handle (`fstat`),
 * never on the path before it, so nothing can be swapped in between: opened
 * `O_NOFOLLOW` (a symlink fails) and `O_NONBLOCK` (a FIFO opens at once and
 * is then refused, rather than hanging the read), and read through
 * `take(MAX + 1)` so a file that grew after the check is refused too.
 * Blocking: callers run it in `spawn_blocking`. `AppHandle`-free so a unit
 * test can exercise every refusal against a plain temp file, the same split
 * {@see write_attachment_cache} keeps with {@see cache_attachment_bytes}.
 */
fn read_and_encode_attachment(path: &Path) -> Result<ReadAttachment, ()> {
    use std::io::Read;

    let mut options = fs::OpenOptions::new();
    options.read(true);
    #[cfg(target_os = "macos")]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.custom_flags(libc::O_NOFOLLOW | libc::O_NONBLOCK);
    }
    // No O_NOFOLLOW here (`libc` is macOS-only in Cargo.toml): the path is checked first.
    #[cfg(not(target_os = "macos"))]
    {
        if fs::symlink_metadata(path).map_err(|_| ())?.file_type().is_symlink() {
            return Err(());
        }
    }
    let file = options.open(path).map_err(|_| ())?;
    let metadata = file.metadata().map_err(|_| ())?;

    if !metadata.is_file() || metadata.len() > MAX_ATTACHMENT_BYTES {
        return Err(());
    }

    let mut bytes = Vec::new();
    file.take(MAX_ATTACHMENT_BYTES + 1).read_to_end(&mut bytes).map_err(|_| ())?;
    if bytes.len() as u64 > MAX_ATTACHMENT_BYTES {
        return Err(());
    }
    let name = sanitize_attachment_name(
        path.file_name().and_then(|value| value.to_str()).unwrap_or(""),
    );

    Ok(ReadAttachment {
        name,
        contents_base64: base64::engine::general_purpose::STANDARD.encode(bytes),
    })
}

/**
 * Choose a file and read it, both in Rust — a path never crosses into
 * JavaScript at all, which is the point.
 *
 * ⚠️ THE EARLIER SHAPE OF THIS COMMAND TOOK `path: String` FROM THE
 * RENDERER, AND THAT WAS `fs:allow-read` WEARING A DIFFERENT NAME. Rule 7's
 * guard reads `capabilities/` for the permission string; it cannot see that
 * a custom command reading whatever path JavaScript hands it is the same
 * capability under cover — `invoke('read_attachment_file', {path:
 * '/etc/passwd'})` would have answered with the file's bytes, no dialog
 * involved, because nothing bound the argument to a path the dialog had
 * actually returned. Asking Rust to run the dialog closes that: there is no
 * path argument left to forge, and the ACL system never enters into it
 * either way — {@see DialogExt::dialog} is a plain method call on this
 * process's own `AppHandle`, not an IPC command, so `dialog:allow-open`
 * (gating the JS-invokable `open` command `@tauri-apps/plugin-dialog` used
 * to call) is not needed for this and has been removed from
 * `capabilities/default.json`.
 *
 * ⚠️ `async fn`, NOT THE NON-BLOCKING CALLBACK API. `blocking_pick_file`'s
 * own doc says not to call it "when running on the main thread" — an async
 * command runs on the async runtime's own task, never the UI thread Tauri
 * dispatches window events on, which is the plugin's own documented pattern
 * for exactly this call.
 */
#[tauri::command]
async fn pick_attachment(app: AppHandle) -> Result<Option<ReadAttachment>, String> {
    use tauri_plugin_dialog::DialogExt;

    let Some(picked) = app.dialog().file().blocking_pick_file() else {
        return Ok(None);
    };
    let path = picked
        .into_path()
        .map_err(|_| "That file could not be read.".to_owned())?;

    tauri::async_runtime::spawn_blocking(move || read_and_encode_attachment(&path))
        .await
        .map_err(|_| ())
        .and_then(|read| read)
        .map(Some)
        .map_err(|_| "That file could not be read.".to_owned())
}

/**
 * Save bytes the app built (a note's `.md` or zip, plan 2026-09-30 D7) where
 * the person chooses — the native save dialog runs HERE, `pick_attachment`'s
 * rule: no path crosses into JavaScript, so there is none to forge. `name`
 * only seeds the dialog's field, reduced to one segment. `false` = cancelled.
 */
#[tauri::command]
async fn save_file(app: AppHandle, name: String, contents_base64: String) -> Result<bool, String> {
    use tauri_plugin_dialog::DialogExt;

    let bytes = base64::engine::general_purpose::STANDARD
        .decode(contents_base64.as_bytes())
        .map_err(|_| "That file could not be saved.".to_owned())?;
    let Some(picked) = app.dialog().file().set_file_name(sanitize_attachment_name(&name)).blocking_save_file() else {
        return Ok(false);
    };
    let path = picked.into_path().map_err(|_| "That file could not be saved.".to_owned())?;
    fs::write(&path, bytes).map(|_| true).map_err(|_| "That file could not be saved.".to_owned())
}

/**
 * Cache one attachment's bytes under this app's own cache directory and hand
 * back the path, for `openPath` to launch with whatever the OS has for it.
 *
 * ⚠️ NO `fs:` PERMISSION HERE EITHER, FOR THE SAME REASON AS THE READ ABOVE —
 * and the write is narrower still: `attachment_id` prefixes the file so two
 * attachments named alike never collide, `sanitize_attachment_name` reduces
 * the server's `original_name` to one path segment, and the two are joined
 * onto a directory this process created, so the result cannot leave it. A
 * symlink already sitting at that exact name is refused rather than written
 * through, the same rule `remove_database_files` applies to a sidecar file.
 */
#[tauri::command]
fn write_attachment_cache(
    app: AppHandle,
    state: State<'_, Shortcuts>,
    attachment_id: i64,
    name: String,
    contents_base64: String,
) -> Result<String, String> {
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(contents_base64.as_bytes())
        .map_err(|_| "That file could not be opened.".to_owned())?;
    let cache_dir = attachment_io_error(app.path().app_cache_dir().map_err(|_| ()))?;
    let target = attachment_io_error(cache_attachment_bytes(
        &cache_dir,
        attachment_id,
        &name,
        &bytes,
    ))?;

    let limit = state.0.lock().map_err(|_| "That file could not be opened.".to_owned())?.0.attachment_cache_mb;
    attachment_io_error(trim_attachment_cache(&cache_dir, u64::from(limit) * 1024 * 1024, &target))?;

    open_answer(&target)
}

#[derive(serde::Serialize)]
struct CachedAttachment { id: i64, name: String, bytes: u64 }

fn cache_entries(cache_dir: &Path) -> Vec<(PathBuf, fs::Metadata)> {
    let Ok(entries) = fs::read_dir(cache_dir.join("attachments")) else { return Vec::new() };
    entries.flatten().filter_map(|entry| {
        let meta = fs::symlink_metadata(entry.path()).ok()?;
        if meta.is_file() && !meta.file_type().is_symlink() { Some((entry.path(), meta)) } else { None }
    }).collect()
}

fn trim_attachment_cache(cache_dir: &Path, limit: u64, keep: &Path) -> Result<(), ()> {
    let mut entries = cache_entries(cache_dir);
    let mut total: u64 = entries.iter().map(|(_, meta)| meta.len()).sum();
    entries.sort_by_key(|(_, meta)| meta.modified().ok());
    for (path, meta) in entries {
        if total <= limit { break; }
        if path == keep { continue; }
        fs::remove_file(&path).map_err(|_| ())?;
        total = total.saturating_sub(meta.len());
    }
    Ok(())
}

#[tauri::command]
fn attachment_cache_status(app: AppHandle, state: State<'_, Shortcuts>) -> Result<(u32, u64, Vec<CachedAttachment>), String> {
    let dir = app.path().app_cache_dir().map_err(|_| "unavailable".to_owned())?;
    let limit = state.0.lock().map_err(|_| "unavailable".to_owned())?.0.attachment_cache_mb;
    let mut files = Vec::new();
    let mut total = 0;
    for (path, meta) in cache_entries(&dir) {
        let Some((id, name)) = path.file_name().and_then(|n| n.to_str()).and_then(|n| n.split_once('-')) else { continue };
        let Ok(id) = id.parse::<i64>() else { continue };
        total += meta.len();
        files.push(CachedAttachment { id, name: name.to_owned(), bytes: meta.len() });
    }
    Ok((limit, total, files))
}

#[tauri::command]
fn attachment_cache_limit_set(app: AppHandle, mb: u32) -> Result<(), String> {
    if ![100, 250, 500].contains(&mb) { return Err("invalid cache limit".into()); }
    config_set(&app, |config| config.attachment_cache_mb = mb)?;
    let dir = app.path().app_cache_dir().map_err(|_| "unavailable".to_owned())?;
    trim_attachment_cache(&dir, u64::from(mb) * 1024 * 1024, Path::new(""))
        .map_err(|_| "unavailable".to_owned())
}

#[tauri::command]
fn attachment_cache_clear(app: AppHandle) -> Result<(), String> {
    let dir = app.path().app_cache_dir().map_err(|_| "unavailable".to_owned())?;
    purge_attachment_cache(&dir).map_err(|_| "unavailable".to_owned())
}

#[tauri::command]
fn cached_attachment_path(app: AppHandle, attachment_id: i64, name: String) -> Result<String, String> {
    let dir = app.path().app_cache_dir().map_err(|_| "unavailable".to_owned())?;
    let path = dir.join("attachments").join(format!("{attachment_id}-{}", sanitize_attachment_name(&name)));
    let meta = fs::symlink_metadata(&path).map_err(|_| "uncached".to_owned())?;
    if !meta.is_file() || meta.file_type().is_symlink() { return Err("uncached".into()); }
    fs::File::open(&path).and_then(|file| file.set_modified(std::time::SystemTime::now()))
        .map_err(|_| "uncached".to_owned())?;
    open_answer(&path)
}

/// What `openPath` must not be handed: files the OS RUNS rather than shows.
/// A `.command`/`.terminal`/`.tool` opens a shell, a `.fileloc`/`.webloc`/
/// `.inetloc` opens whatever it points at, an `.app`/`.pkg`/`.dmg`/`.workflow`/
/// `.jar` or a script launches or installs, and the Windows set runs as is.
/// They are cached (and quarantined) like any file, but the command answers
/// `NOT_OPENABLE` + the path instead, for the page to reveal it in the folder.
const NOT_OPENED: &[&str] = &[
    "app", "command", "terminal", "tool", "fileloc", "webloc", "inetloc", "jar", "sh", "pkg", "dmg", "scpt",
    "applescript", "workflow", "exe", "bat", "cmd", "com", "ps1", "vbs", "hta", "lnk", "msi", "scr",
];
const NOT_OPENABLE: &str = "not-openable:";

/// The cached file's path for `openPath`, or `NOT_OPENABLE` + it.
fn open_answer(target: &Path) -> Result<String, String> {
    let path = target.to_string_lossy().into_owned();
    // Windows drops trailing dots and spaces: `a.exe. ` runs as `a.exe`.
    let name = target.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    let ext = name.trim_end_matches(['.', ' ']).rsplit_once('.').map(|(_, ext)| ext);
    match ext {
        Some(ext) if NOT_OPENED.iter().any(|no| no.eq_ignore_ascii_case(ext)) => Err(format!("{NOT_OPENABLE}{path}")),
        _ => Ok(path),
    }
}

/// The OS's own "downloaded from the internet" mark, so Gatekeeper (macOS) or
/// the Attachment Manager (Windows) warns before anything in it runs.
#[cfg(target_os = "macos")]
fn mark_downloaded(path: &Path) -> Result<(), ()> {
    use std::os::unix::ffi::OsStrExt;

    let path = std::ffi::CString::new(path.as_os_str().as_bytes()).map_err(|_| ())?;
    let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_err(|_| ())?;
    // flags;time;agent — 0081 is what browsers write for a download.
    let value = format!("0081;{:x};PiJu;", now.as_secs());
    let name = c"com.apple.quarantine";
    let done = unsafe { libc::setxattr(path.as_ptr(), name.as_ptr(), value.as_ptr().cast(), value.len(), 0, 0) };
    if done == 0 { Ok(()) } else { Err(()) }
}

#[cfg(windows)]
fn mark_downloaded(path: &Path) -> Result<(), ()> {
    let mut stream = path.as_os_str().to_owned();
    stream.push(":Zone.Identifier");
    fs::write(stream, "[ZoneTransfer]\r\nZoneId=3\r\n").map_err(|_| ())
}

#[cfg(not(any(target_os = "macos", windows)))]
fn mark_downloaded(_: &Path) -> Result<(), ()> {
    Ok(())
}

/// Sign-out's erasure (`sqlite_remove`) takes every cached attachment with it.
/// `remove_dir_all` removes a symlink, never what it points at.
fn purge_attachment_cache(cache_dir: &Path) -> Result<(), ()> {
    match fs::remove_dir_all(cache_dir.join("attachments")) {
        Ok(()) => Ok(()),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(_) => Err(()),
    }
}

/**
 * The AppHandle-free half of {@see write_attachment_cache}, so a unit test
 * can exercise the join, the id prefix and the symlink refusal against a
 * plain temp directory rather than a running app.
 */
fn cache_attachment_bytes(
    cache_dir: &Path,
    attachment_id: i64,
    name: &str,
    bytes: &[u8],
) -> Result<PathBuf, ()> {
    if bytes.len() as u64 > MAX_ATTACHMENT_BYTES {
        return Err(());
    }

    let target_dir = cache_dir.join("attachments");
    fs::create_dir_all(&target_dir).map_err(|_| ())?;
    let target = target_dir.join(format!("{attachment_id}-{}", sanitize_attachment_name(name)));

    match fs::symlink_metadata(&target) {
        Ok(metadata) if metadata.file_type().is_symlink() => return Err(()),
        Ok(_) | Err(_) => {}
    }

    fs::write(&target, bytes).map_err(|_| ())?;
    // Unmarked, it must not stay to be opened.
    if mark_downloaded(&target).is_err() {
        let _ = fs::remove_file(&target);
        return Err(());
    }

    Ok(target)
}

pub fn is_pane_navigation_allowed(url: &url::Url) -> bool {
    url.scheme() == "https" && url.host_str() == Some("web.piju.app")
}

pub fn is_supported_webview_version(version: &str) -> bool {
    let parse_parts = |v: &str| -> Option<Vec<u64>> {
        v.split('.')
            .map(|part| part.trim().parse::<u64>().ok())
            .collect()
    };

    if let (Some(actual), Some(min)) = (parse_parts(version), parse_parts("101.0.1210.39")) {
        actual >= min
    } else {
        false
    }
}

#[tauri::command]
fn open_pane(app: tauri::AppHandle, url: String) -> Result<(), String> {
    use tauri::Manager;
    use tauri_plugin_opener::OpenerExt;

    let target_url = match url::Url::parse(&url) {
        Ok(u) => u,
        Err(_) => return Err("Invalid URL".to_string()),
    };

    if !is_pane_navigation_allowed(&target_url) {
        let _ = app.opener().open_url(&url, None::<&str>);
        return Ok(());
    }

    #[cfg(windows)]
    {
        if let Ok(version) = tauri::webview_version() {
            if !is_supported_webview_version(&version) {
                let _ = app.opener().open_url(&url, None::<&str>);
                return Ok(());
            }
        }
    }

    if let Some(existing) = app.get_webview_window("pane") {
        let _ = existing.close();
    }

    let app_handle = app.clone();
    let builder = tauri::WebviewWindowBuilder::new(
        &app,
        "pane",
        tauri::WebviewUrl::External(target_url),
    )
    .title("PiJu")
    .inner_size(1000.0, 700.0)
    .min_inner_size(800.0, 500.0)
    .incognito(true)
    .on_navigation(move |nav_url| {
        if is_pane_navigation_allowed(nav_url) {
            true
        } else {
            let _ = app_handle.opener().open_url(nav_url.as_str(), None::<&str>);
            false
        }
    });

    builder.build().map_err(|e| e.to_string())?;

    Ok(())
}

#[tauri::command]
fn close_pane<R: tauri::Runtime>(app: tauri::AppHandle<R>) -> Result<(), String> {
    use tauri::Manager;
    if let Some(existing) = app.get_webview_window("pane") {
        let _ = existing.close();
    }
    Ok(())
}

const POSTIT_MIN_WIDTH: f64 = 280.0;
const POSTIT_MIN_HEIGHT: f64 = 160.0;
const POSTIT_BAR_HEIGHT: f64 = 40.0;

/// A native post-it's window label (D4): `postit-<tenant>-<id>`, the tenant
/// positive. A note made on this device and not yet sent (⌃⌥N offline) has a
/// negative local id, written `n<id>`: the label keeps it after the server's
/// id arrives, and main follows the note. `capabilities/postit.json` matches
/// `postit-*` and grants it `postit_emit` alone.
fn postit_label(tenant: i64, id: i64) -> Option<String> {
    pair_label("postit", tenant, id)
}

/// The pair a post-it window's label names — only a label `postit_label` writes.
fn postit_pair(label: &str) -> Option<(i64, i64)> {
    label_pair("postit", label)
}

/// `<kind>-<tenant>-<id>`, the tenant positive and a local (negative) id
/// written `n<id>` — a post-it's label, and a task window's.
fn pair_label(kind: &str, tenant: i64, id: i64) -> Option<String> {
    match id {
        _ if tenant <= 0 || id == 0 || id == i64::MIN => None,
        id if id < 0 => Some(format!("{kind}-{tenant}-n{}", -id)),
        id => Some(format!("{kind}-{tenant}-{id}")),
    }
}

/// The pair a `<kind>-` label names — only a label `pair_label` writes.
fn label_pair(kind: &str, label: &str) -> Option<(i64, i64)> {
    let (tenant, id) = label.strip_prefix(kind)?.strip_prefix('-')?.split_once('-')?;
    let id = match id.strip_prefix('n') {
        Some(local) => -local.parse::<i64>().ok()?,
        None => id.parse().ok()?,
    };
    let tenant = tenant.parse().ok()?;
    (pair_label(kind, tenant, id)? == label).then_some((tenant, id))
}

/// What a post-it window may tell main (D4). Nothing else — `app:quit` least of all.
const POSTIT_EVENTS: [&str; 8] = [
    "postit:ask",
    "postit:save",
    // P5: its own note's live-room ticket (main asks, after its outbox), and a room store for main to write.
    "postit:ticket",
    "postit:stored",
    "postit:geometry",
    "postit:follow",
    "postit:open",
    "postit:closed",
];

/// A post-it window's only way to main — and to its own window: the pair is
/// stamped from the window's OWN label, so one window can never save (or
/// close) another's note, and `postit:where`/`size`/`top`/`drag`/`close` act on
/// the caller alone (a `core:window` grant could name any window, main
/// included). `postit:closed` is its last word: main hears it, then the window goes.
#[tauri::command]
fn postit_emit<R: tauri::Runtime>(
    window: tauri::WebviewWindow<R>,
    event: String,
    payload: serde_json::Value,
) -> Result<serde_json::Value, String> {
    use tauri::{Emitter, LogicalSize};

    let (tenant, id) = postit_pair(window.label()).ok_or("Not a post-it")?;
    let fail = |e: tauri::Error| e.to_string();
    match event.as_str() {
        // Where it stands, logical: its outer corner and inner size.
        "postit:where" => {
            let (at, size, scale) = (window.outer_position().map_err(fail)?, window.inner_size().map_err(fail)?, window.scale_factor().map_err(fail)?);
            return Ok(serde_json::json!({
                "x": at.x as f64 / scale, "y": at.y as f64 / scale,
                "w": size.width as f64 / scale, "h": size.height as f64 / scale,
            }));
        }
        // Rolled up (`min: false`) to its bar, or unrolled to the size it had — never below the note's floor then.
        "postit:size" => {
            let side = |key: &str| payload.get(key).and_then(serde_json::Value::as_f64).filter(|n| (1.0..=10_000.0).contains(n)).ok_or("Not a size");
            let (w, h) = (side("w")?, side("h")?);
            let min = payload.get("min").and_then(serde_json::Value::as_bool).unwrap_or(true);
            let floor_height = if min { POSTIT_MIN_HEIGHT } else { POSTIT_BAR_HEIGHT };
            window.set_min_size(Some(LogicalSize::new(POSTIT_MIN_WIDTH, floor_height))).map_err(fail)?;
            window.set_size(LogicalSize::new(w.max(POSTIT_MIN_WIDTH), h.max(floor_height))).map_err(fail)?;
            // A rolled-up note is only its bar; dragging an edge must not expose blank paper.
            window.set_resizable(min).map_err(fail)?;
            return Ok(serde_json::Value::Null);
        }
        "postit:top" => {
            let on = payload.get("on").and_then(serde_json::Value::as_bool).unwrap_or(false);
            return window.set_always_on_top(on).map(|_| serde_json::Value::Null).map_err(fail);
        }
        "postit:drag" => return window.start_dragging().map(|_| serde_json::Value::Null).map_err(fail),
        "postit:close" => return window.close().map(|_| serde_json::Value::Null).map_err(fail),
        event if POSTIT_EVENTS.contains(&event) => {}
        _ => return Err("Not a post-it event".into()),
    }
    let mut payload = match payload {
        serde_json::Value::Object(map) => map,
        _ => serde_json::Map::new(),
    };
    payload.insert("tenant".into(), tenant.into());
    payload.insert("id".into(), id.into());
    let sent = window.emit_to("main", &event, payload).map_err(|e| e.to_string());
    // Rust holds a close the window listens for; its last word lets it go, heard or not.
    if event == "postit:closed" {
        window.destroy().map_err(fail)?;
    }
    sent.map(|_| serde_json::Value::Null)
}

/// Where a post-it opens (N4): its stored spot while its bar (a little in from
/// the corner) is on a monitor still there; else main's origin; with no stored
/// spot, wherever the OS puts it.
fn postit_spot(
    monitors: &[(f64, f64, f64, f64)],
    stored: Option<(f64, f64)>,
    main: Option<(f64, f64)>,
) -> Option<(f64, f64)> {
    let (x, y) = stored?;
    if on_a_monitor(monitors, x + 40.0, y + 10.0) { Some((x, y)) } else { main }
}

/// Whether a logical point lies on one of these logical `(x, y, w, h)` monitors.
fn on_a_monitor(monitors: &[(f64, f64, f64, f64)], x: f64, y: f64) -> bool {
    monitors
        .iter()
        .any(|&(mx, my, mw, mh)| x >= mx && y >= my && x < mx + mw && y < my + mh)
}

/// Open one note in a window of its own (N2), or raise the one it is in.
/// `x`/`y`/`w`/`h` are logical; a window with no stored spot opens where the OS puts it.
#[tauri::command]
#[allow(clippy::too_many_arguments)]
fn postit_open(
    app: tauri::AppHandle,
    tenant: i64,
    id: i64,
    x: Option<f64>,
    y: Option<f64>,
    w: f64,
    h: f64,
    on_top: bool,
    focused: Option<bool>,
) -> Result<(), String> {
    use tauri::Manager;

    let label = postit_label(tenant, id).ok_or("Invalid post-it")?;
    if let Some(open) = app.get_webview_window(&label) {
        // A restore that finds it up takes nobody's focus either.
        if focused.unwrap_or(true) {
            open.set_focus().map_err(|e| e.to_string())?;
        }
        return Ok(());
    }
    let mut builder =
        tauri::WebviewWindowBuilder::new(&app, &label, tauri::WebviewUrl::App("postit.html".into()))
            .title("PiJu")
            .inner_size(w.max(POSTIT_MIN_WIDTH), h.max(POSTIT_MIN_HEIGHT))
            .min_inner_size(POSTIT_MIN_WIDTH, POSTIT_MIN_HEIGHT)
            .decorations(false)
            .always_on_top(on_top)
            // The bar's double-click rolls the post-it up, never maximizes it (D5).
            .maximizable(false)
            .skip_taskbar(true)
            .shadow(true)
            .visible_on_all_workspaces(true)
            // A relaunch's restore (N4) takes nobody's focus — main may be hidden at login.
            .focused(focused.unwrap_or(true));
    let monitors: Vec<_> = app
        .available_monitors()
        .unwrap_or_default()
        .iter()
        .map(|m| {
            let (at, size, scale) = (m.position(), m.size(), m.scale_factor());
            (at.x as f64 / scale, at.y as f64 / scale, size.width as f64 / scale, size.height as f64 / scale)
        })
        .collect();
    let main = app.get_webview_window("main").and_then(|main| {
        let (at, scale) = (main.outer_position().ok()?, main.scale_factor().ok()?);
        Some((at.x as f64 / scale, at.y as f64 / scale))
    });
    if let Some((x, y)) = postit_spot(&monitors, x.zip(y), main) {
        builder = builder.position(x, y);
    }
    let window = builder.build().map_err(|e| e.to_string())?;
    // ⌃⌥N's note is typed into at once: a window built while main is hidden is not key on macOS until asked.
    if focused.unwrap_or(true) {
        window.set_focus().map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// What a task window (the drawer's Centred layout) may tell main: its asks,
/// its calls, and that it closed. `capabilities/task.json` grants it `task_emit`.
const TASK_EVENTS: [&str; 3] = ["task:ask", "task:call", "task:closed"];

/// A task window's only way to main — and to its own title and close: the
/// pair is stamped from the window's OWN label, so one window can never write
/// as another's task, and `task:title`/`task:close` act on the caller alone
/// (a `core:window` grant could name any window). `task:closed` is its last
/// word: main hears it, then the window goes.
#[tauri::command]
fn task_emit<R: tauri::Runtime>(
    window: tauri::WebviewWindow<R>,
    event: String,
    payload: serde_json::Value,
) -> Result<(), String> {
    pair_emit(window, "task", &TASK_EVENTS, event, payload)
}

/// What a note window may tell main — the task window's three, as a note's.
/// `capabilities/note.json` grants it `note_emit`.
const NOTE_EVENTS: [&str; 3] = ["note:ask", "note:call", "note:closed"];

/// A note window's only way to main, and to its own title and close — `task_emit`'s rules.
#[tauri::command]
fn note_emit<R: tauri::Runtime>(
    window: tauri::WebviewWindow<R>,
    event: String,
    payload: serde_json::Value,
) -> Result<(), String> {
    pair_emit(window, "note", &NOTE_EVENTS, event, payload)
}

/// `task_emit` and `note_emit`: the pair stamped from the caller's own `<kind>-` label.
fn pair_emit<R: tauri::Runtime>(
    window: tauri::WebviewWindow<R>,
    kind: &str,
    events: &[&str],
    event: String,
    payload: serde_json::Value,
) -> Result<(), String> {
    use tauri::Emitter;

    let (tenant, id) = label_pair(kind, window.label()).ok_or(format!("Not a {kind} window"))?;
    match event.strip_prefix(kind).and_then(|rest| rest.strip_prefix(':')) {
        Some("title") => {
            let title: String = payload.get("title").and_then(|title| title.as_str()).unwrap_or("PiJu").chars().take(200).collect();
            return window.set_title(&title).map_err(|e| e.to_string());
        }
        Some("close") => return window.close().map_err(|e| e.to_string()),
        _ if events.contains(&event.as_str()) => {}
        _ => return Err(format!("Not a {kind} window event")),
    }
    let mut payload = match payload {
        serde_json::Value::Object(map) => map,
        _ => serde_json::Map::new(),
    };
    payload.insert("tenant".into(), tenant.into());
    payload.insert("id".into(), id.into());
    window.emit_to("main", &event, payload).map_err(|e| e.to_string())?;
    if event == format!("{kind}:closed") {
        window.destroy().map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// Files dropped on a task window, read here from the drop's own paths — the
/// webview names none — by the upload's own rules, at most `SERVICE_FILES` of
/// them (the rest refused by name). Main hears names and bytes, never a path.
fn task_dropped(paths: &[PathBuf]) -> serde_json::Value {
    let mut read = ReadService::default();
    for (at, path) in paths.iter().enumerate() {
        match (at < SERVICE_FILES).then(|| read_and_encode_attachment(path)) {
            Some(Ok(file)) => read.files.push(file),
            _ => read.refused.push(service_name(path)),
        }
    }
    serde_json::to_value(read).unwrap_or_default()
}

/// Open one task in a window of its own (`task-<tenant>-<id>`), or raise the one it is in.
/// Main asks; the window titles itself from what main then pushes it.
#[tauri::command]
fn task_open<R: tauri::Runtime>(app: tauri::AppHandle<R>, tenant: i64, id: i64) -> Result<(), String> {
    pair_open(app, "task", tenant, id, (680.0, 760.0), |builder| builder)
}

/// Open one note in a window of its own (`note-<tenant>-<id>`), or raise the one it is in —
/// a note link's "Open", so main never leaves what it shows. Main pushes the note.
#[tauri::command]
fn note_open<R: tauri::Runtime>(app: tauri::AppHandle<R>, tenant: i64, id: i64) -> Result<(), String> {
    // The rich editor's own drop (an image into the note), as in main: no native drop handler.
    pair_open(app, "note", tenant, id, (640.0, 720.0), |builder| builder.disable_drag_drop_handler())
}

/// `task_open` and `note_open`: `<kind>.html` labelled by its pair, or the one already up raised.
fn pair_open<R: tauri::Runtime>(
    app: tauri::AppHandle<R>,
    kind: &str,
    tenant: i64,
    id: i64,
    (w, h): (f64, f64),
    tune: impl FnOnce(tauri::WebviewWindowBuilder<'_, R, tauri::AppHandle<R>>) -> tauri::WebviewWindowBuilder<'_, R, tauri::AppHandle<R>>,
) -> Result<(), String> {
    use tauri::Manager;

    let label = pair_label(kind, tenant, id).ok_or(format!("Invalid {kind}"))?;
    if let Some(open) = app.get_webview_window(&label) {
        return open.set_focus().map_err(|e| e.to_string());
    }
    let builder = tauri::WebviewWindowBuilder::new(&app, &label, tauri::WebviewUrl::App(format!("{kind}.html").into()))
        .title("PiJu")
        .inner_size(w, h)
        .min_inner_size(420.0, 360.0);
    let window = tune(builder).build().map_err(|e| e.to_string())?;
    window.set_focus().map_err(|e| e.to_string())
}

/// What the About window may tell main: its install guard, that the install is over, what its check found, and that it is about to restart.
/// It owns the updater itself (`release_*`); main only holds sync while an install runs.
const ABOUT_EVENTS: [&str; 4] = ["about:hold", "about:installed", "about:checked", "about:restart"];

/// The About window's only way to main — and to its own title and close, which act on the caller alone.
#[tauri::command]
fn about_emit<R: tauri::Runtime>(
    window: tauri::WebviewWindow<R>,
    event: String,
    payload: serde_json::Value,
) -> Result<(), String> {
    use tauri::Emitter;

    if window.label() != "about" {
        return Err("Not the About window".into());
    }
    match event.as_str() {
        "about:title" => {
            let title: String = payload.get("title").and_then(|title| title.as_str()).unwrap_or("PiJu").chars().take(200).collect();
            window.set_title(&title).map_err(|e| e.to_string())
        }
        "about:close" => window.close().map_err(|e| e.to_string()),
        event if ABOUT_EVENTS.contains(&event) => window.emit_to("main", event, payload).map_err(|e| e.to_string()),
        _ => Err("Not an About window event".into()),
    }
}

/// Open the About window (`about`) — small, fixed, centred on the main window's monitor — or raise it.
/// `update`: the window also asks to confirm the update (`about:update` / `?update=1`).
/// `check`: the window starts a check of its own — by event when it is already
/// open, by `?check=1` when this call builds it (no event can beat its listener).
#[tauri::command]
fn about_open<R: tauri::Runtime>(app: tauri::AppHandle<R>, check: Option<bool>, update: Option<bool>) -> Result<(), String> {
    use tauri::{Emitter, Manager};

    // `update` (an update was found: confirm it) implies a check.
    let update = update.unwrap_or(false);
    let check = check.unwrap_or(false) || update;
    if let Some(open) = app.get_webview_window("about") {
        if update || check {
            let _ = open.emit(if update { "about:update" } else { "about:check" }, ());
        }
        let _ = open.unminimize();
        return open.set_focus().map_err(|e| e.to_string());
    }
    let (w, h) = (380.0, 600.0);
    let window = tauri::WebviewWindowBuilder::new(&app, "about", tauri::WebviewUrl::App(if update { "about.html?update=1" } else if check { "about.html?check=1" } else { "about.html" }.into()))
        .title("About PiJu")
        .inner_size(w, h)
        .resizable(false)
        .maximizable(false)
        .minimizable(false)
        .build()
        .map_err(|e| e.to_string())?;
    let screen = app.get_webview_window("main").and_then(|main| main.current_monitor().ok().flatten());
    let _ = match screen {
        Some(m) => {
            let (at, size, scale) = (m.position(), m.size(), m.scale_factor());
            window.set_position(tauri::PhysicalPosition::new(
                at.x as f64 + (size.width as f64 - w * scale) / 2.0,
                at.y as f64 + (size.height as f64 - h * scale) / 2.0,
            ))
        }
        None => window.center(),
    };
    window.set_focus().map_err(|e| e.to_string())
}

/// The quick-add windows (Q1, Q2). `capabilities/quick.json` grants them `quick_emit` alone.
const QUICK_TASK: &str = "quick-task";

/// Which quick window: its label, its page and its logical size.
fn quick_window(which: &str) -> Option<(&'static str, &'static str, f64, f64)> {
    match which {
        // ⌃⌥T starts one box tall; `quick.tsx` then fits the window to its card.
        "task" => Some((QUICK_TASK, "quick.html", 600.0, 160.0)),
        _ => None,
    }
}

/// A quick window's only way to main: its calls, stamped with its OWN label (D4).
#[tauri::command]
fn quick_emit<R: tauri::Runtime>(
    window: tauri::WebviewWindow<R>,
    payload: serde_json::Value,
) -> Result<(), String> {
    use tauri::Emitter;

    let label = window.label();
    if label != QUICK_TASK {
        return Err("Not a quick window".into());
    }
    let mut payload = match payload {
        serde_json::Value::Object(map) => map,
        _ => serde_json::Map::new(),
    };
    payload.insert("label".into(), label.into());
    window.emit_to("main", "quick:call", payload).map_err(|e| e.to_string())
}

/// Open a quick window (`task` or `note`) on the cursor's monitor, or raise
/// it. Main asks (it knows whether anyone is signed in) and is never shown by this.
#[tauri::command]
fn quick_open<R: tauri::Runtime>(app: tauri::AppHandle<R>, which: String) -> Result<(), String> {
    use tauri::Manager;

    let (label, page, w, h) = quick_window(&which).ok_or("Not a quick window")?;
    if let Some(open) = app.get_webview_window(label) {
        return open.set_focus().map_err(|e| e.to_string());
    }
    // Built hidden and placed in the cursor monitor's own pixels, so a
    // monitor of another scale than the primary gets it centred too.
    let builder =
        tauri::WebviewWindowBuilder::new(&app, label, tauri::WebviewUrl::App(page.into()))
            .title("PiJu")
            .inner_size(w, h)
            .decorations(false)
            .always_on_top(true)
            .skip_taskbar(true)
            .resizable(false)
            .maximizable(false)
            .visible(false);
    // ⌃⌥T is a rounded card on a transparent window, carrying its own border
    // and shadow (`quick.css`), so the OS draws none. On macOS that needs
    // `macos-private-api` (Cargo.toml, `macOSPrivateApi`; owner, 2026-09-24).
    let builder = builder.transparent(label == QUICK_TASK).shadow(label != QUICK_TASK);
    let window = builder.build().map_err(|e| e.to_string())?;
    #[cfg(target_os = "macos")]
    {
        let panel = window.clone();
        let _ = app.run_on_main_thread(move || make_panel(&panel));
    }
    let screen = app
        .cursor_position()
        .ok()
        .and_then(|at| app.monitor_from_point(at.x, at.y).ok().flatten());
    let _ = match screen {
        Some(m) => {
            let (at, size, scale) = (m.position(), m.size(), m.scale_factor());
            window.set_position(tauri::PhysicalPosition::new(
                at.x as f64 + (size.width as f64 - w * scale) / 2.0,
                at.y as f64 + (size.height as f64 - h * scale) / 3.0,
            ))
        }
        None => window.center(),
    };
    // Shown (and focused: a window built while main is hidden is not key on
    // macOS until asked) by `quick.tsx` once its card is drawn and fitted — a
    // transparent, always-on-top window must never sit on screen empty. If
    // the page never gets that far, it is shown anyway, `quick.css`'s opaque
    // stand-in background still on.
    std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_secs(2));
        if matches!(window.is_visible(), Ok(false)) {
            let _ = window.show();
            let _ = window.set_focus();
        }
    });
    Ok(())
}

/// ⌃⌥T types where it opens, Spotlight's way, over whatever app is in front.
/// macOS 14+ activates apps cooperatively (`NSApplication.activate`: "does not
/// guarantee that the app will be activated at all"): the `activate` wry sends
/// at build and tao's `set_focus` sends are refused for a background PiJu, and
/// a window of an inactive app is never key — so keys stayed with the other app.
/// A non-activating panel becomes key without the app activating, so tao's
/// window is re-classed to an `NSPanel` subclass while it is open.
///
/// It gets its own class back before it closes. AppKit and WebKit
/// key-value-observe the window (its class is really the generated
/// `NSKVONotifying_TaoWindow`), and KVO finds an observation by the class it
/// was made under: closing the panel as `PijuQuickPanel` threw NSRangeException
/// ("Cannot remove an observer <WKWindowVisibilityObserver> for the key path
/// contentLayoutRect … because it is not registered as an observer") as wry
/// took the webview out, which aborted the app. `CloseRequested` runs before
/// the webview is dropped (tauri-runtime-wry's `on_close_requested`); the quick
/// window is only ever closed, never destroyed, and quitting drops no window.
#[cfg(target_os = "macos")]
fn make_panel<R: tauri::Runtime>(window: &tauri::WebviewWindow<R>) {
    use objc2::runtime::{AnyClass, AnyObject, Bool, ClassBuilder, Sel};
    use objc2::{class, msg_send, sel};
    use std::sync::OnceLock;

    // A borderless panel refuses key status unless told otherwise.
    extern "C-unwind" fn yes(_: &AnyObject, _: Sel) -> Bool {
        Bool::YES
    }
    static PANEL: OnceLock<&'static AnyClass> = OnceLock::new();
    // Re-classing is sound only while a panel adds no storage to a window.
    if class!(NSPanel).instance_size() != class!(NSWindow).instance_size() {
        return;
    }
    let Ok(ns_window) = window.ns_window() else { return };
    let ns_window = unsafe { &*(ns_window as *const AnyObject) };
    // tao's window, observed or not; anything else stays as it is.
    let original = ns_window.class();
    let tao = AnyClass::get(c"TaoWindow");
    if tao.is_none() || (Some(original) != tao && original.superclass() != tao) {
        return;
    }
    let panel = PANEL.get_or_init(|| {
        let mut panel = ClassBuilder::new(c"PijuQuickPanel", class!(NSPanel)).unwrap();
        unsafe { panel.add_method(sel!(canBecomeKeyWindow), yes as extern "C-unwind" fn(_, _) -> _) };
        // tao's one ivar, at the same offset: tao reads it by name.
        panel.add_ivar::<Bool>(c"focusable");
        panel.register()
    });
    let at = ns_window as *const AnyObject as usize;
    window.on_window_event(move |event| {
        if let tauri::WindowEvent::CloseRequested { .. } = event {
            unsafe { AnyObject::set_class(&*(at as *const AnyObject), original) };
        }
    });
    unsafe {
        AnyObject::set_class(ns_window, panel);
        let mask: usize = msg_send![ns_window, styleMask];
        // NSWindowStyleMaskNonactivatingPanel; set after the re-class, since
        // only NSPanel's setter tells the window server.
        let _: () = msg_send![ns_window, setStyleMask: mask | (1 << 7)];
        // A panel hides when its app deactivates, and tao's `set_focus` skips
        // a hidden window: ⌃⌥T again would then raise nothing.
        let _: () = msg_send![ns_window, setHidesOnDeactivate: false];
    }
}

/// The app's own config, whoever is signed in (`shortcuts.json`, named for
/// what it first held): the global shortcuts (Q2), as canonical accelerators
/// (`control+alt+KeyT`, what `Shortcut::into_string` writes; `""` is turned
/// off), and whether a focus phase's end is said, and which were (Q3).
#[derive(Clone, PartialEq, Debug, serde::Serialize, Deserialize)]
#[serde(default)]
struct Config {
    task: String,
    note: String,
    /// S3a: "Quick add from clipboard" (⌃⌥V) — Rust reads the pasteboard on
    /// the press alone, `install_shortcuts`'s clipboard branch.
    clipboard: String,
    focus_alerts: bool,
    /// Q3: the run token + phase ends already said (the last twenty), so a
    /// relaunch never says one again.
    focus_told: Vec<String>,
    /// S2a: "Remind me on this Mac", and the reminders it rang (`reminders::due`).
    reminders: bool,
    reminders_told: Vec<String>,
    /// The Dock's overdue count and the task panel's Today rows.
    badge: bool,
    tray_today: bool,
    /// The menu bar (system tray) icon itself, kept on this device.
    /// The menu bar's Today priority, kept on this device.
    tray_priority: String,
    /// The task panel's selected list, kept on this device.
    tray_scope: String,
    /// S1a: "Mac calendars", per profile id: the switch and the calendars
    /// chosen (`calendars.rs`). Off by default; sign-out takes the entry out.
    local_calendars: std::collections::BTreeMap<String, LocalPick>,
    attachment_cache_mb: u32,
}

/// S3a's clipboard shortcut, unbound by default on Windows — ⌃⌥V there is
/// Microsoft Office's own Paste Special, and PiJu taking it globally would
/// fight every Office app for the same keys. macOS has no such clash. The
/// reader may still bind it by hand on Windows, from this same row.
fn default_clipboard_binding() -> String {
    if cfg!(target_os = "windows") { String::new() } else { "control+alt+KeyV".into() }
}

/// One profile's Mac calendars: shown or not, and which.
#[derive(Clone, PartialEq, Debug, Default, serde::Serialize, Deserialize)]
#[serde(default)]
struct LocalPick {
    on: bool,
    ids: Vec<String>,
}

impl Default for Config {
    /// ⌃⌥T, ⌃⌥N and (macOS only — see `default_clipboard_binding`) ⌃⌥V;
    /// Ctrl+Alt+T/N on Windows; focus alerts, reminders, the badge and Today on.
    fn default() -> Self {
        Self {
            task: "control+alt+KeyT".into(), note: "control+alt+KeyN".into(), clipboard: default_clipboard_binding(),
            focus_alerts: true, focus_told: Vec::new(),
            reminders: true, reminders_told: Vec::new(), badge: true, tray_today: true, tray_priority: "all".into(), tray_scope: "needs".into(), local_calendars: Default::default(), attachment_cache_mb: 250,
        }
    }
}

impl Config {
    fn get(&self, which: &str) -> Option<&String> {
        match which {
            "task" => Some(&self.task),
            "note" => Some(&self.note),
            "clipboard" => Some(&self.clipboard),
            _ => None,
        }
    }

    fn set(&mut self, which: &str, keys: String) {
        match which {
            "task" => self.task = keys,
            "note" => self.note = keys,
            _ => self.clipboard = keys,
        }
    }

    /// What is stored, or the defaults where nothing (or nothing readable) is.
    fn read(path: &Path) -> Self {
        fs::read(path).ok().and_then(|bytes| serde_json::from_slice(&bytes).ok()).unwrap_or_default()
    }

    /// Written whole or not at all: a temporary file, then a rename over the old one.
    fn write(&self, dir: &Path) -> Result<(), String> {
        let json = serde_json::to_vec(self).map_err(|e| e.to_string())?;
        fs::create_dir_all(dir).map_err(|e| e.to_string())?;
        let temporary = dir.join("shortcuts.json.tmp");
        fs::write(&temporary, json).map_err(|e| e.to_string())?;
        fs::rename(&temporary, dir.join("shortcuts.json")).map_err(|e| e.to_string())
    }
}

/// The bindings, and why any of them is not working: `taken` (another app
/// holds the keys), `invalid` (a stored binding that cannot be used) or
/// `unavailable` (no global shortcuts on this machine).
type ShortcutsNow = (Config, HashMap<String, &'static str>);

#[derive(Default)]
struct Shortcuts(Mutex<ShortcutsNow>);

/// The three rebindable global shortcuts, in the order every row and every
/// loop over them uses: Q2's task/note, then S3a's clipboard capture.
const SHORTCUT_KINDS: [&str; 3] = ["task", "note", "clipboard"];

/// The app menu's own accelerators, which a global shortcut would take from it.
const RESERVED: [&str; 14] = [
    "CmdOrCtrl+N", "CmdOrCtrl+Shift+N", "CmdOrCtrl+Q", "CmdOrCtrl+F", "CmdOrCtrl+Z", "CmdOrCtrl+Shift+Z", "CmdOrCtrl+X",
    "CmdOrCtrl+C", "CmdOrCtrl+V", "CmdOrCtrl+A", "CmdOrCtrl+M", "CmdOrCtrl+W", "Super+H", "Super+Alt+H",
];

/// The reader's keys as one canonical accelerator, or refused: `invalid`,
/// `modifier` (a global shortcut needs two of ⌃ ⌥ ⌘, or one with ⇧ — anything
/// less takes an everyday key from every app) or `reserved` (the menu's own).
fn canonical(keys: &str) -> Result<String, &'static str> {
    use tauri_plugin_global_shortcut::{Modifiers, Shortcut};

    if keys.is_empty() {
        return Ok(String::new());
    }
    let parsed: Shortcut = keys.parse().map_err(|_| "invalid")?;
    let held = [Modifiers::CONTROL, Modifiers::ALT, Modifiers::SUPER]
        .into_iter()
        .filter(|one| parsed.mods.contains(*one))
        .count();
    if held < 2 && !(held == 1 && parsed.mods.contains(Modifiers::SHIFT)) {
        return Err("modifier");
    }
    if RESERVED.iter().copied().chain(FORMAT.iter().map(|(_, _, shortcut)| *shortcut))
        .any(|menu| menu.parse::<Shortcut>().ok() == Some(parsed)) {
        return Err("reserved");
    }
    Ok(parsed.into_string())
}

/// Change (or, with `""`, turn off) one shortcut. The new keys are registered
/// FIRST, so keys another app holds leave the old binding working; they are
/// written to disk before anything is let go (and let go again if that
/// fails); only then is the old binding released. Refused with `invalid`,
/// `modifier`, `reserved`, `same` (the other shortcut's keys), `taken` or
/// `unsaved`; a refusal keeps the binding there was.
fn set_shortcut(
    state: &Mutex<ShortcutsNow>,
    which: &str,
    keys: &str,
    register: impl FnOnce(&str) -> Result<(), String>,
    unregister: impl Fn(&str) -> Result<(), String>,
    persist: impl FnOnce(&Config) -> Result<(), String>,
) -> Result<(), &'static str> {
    let keys = canonical(keys)?;
    let (old, held, others, mut next) = {
        let now = state.lock().unwrap();
        let old = now.0.get(which).ok_or("invalid")?.clone();
        let others: Vec<String> = SHORTCUT_KINDS
            .iter()
            .filter(|kind| **kind != which)
            .filter_map(|kind| now.0.get(kind).cloned())
            .collect();
        let held = !old.is_empty() && !now.1.contains_key(which);
        (old, held, others, now.0.clone())
    };
    if !keys.is_empty() && others.iter().any(|other| other == &keys) {
        return Err("same");
    }
    if keys == old && held {
        return Ok(());
    }
    if !keys.is_empty() {
        register(&keys).map_err(|_| "taken")?;
    }
    next.set(which, keys.clone());
    if let Err(error) = persist(&next) {
        eprintln!("PiJu: the {which} shortcut could not be saved: {error}");
        if !keys.is_empty() {
            let _ = unregister(&keys);
        }
        return Err("unsaved");
    }
    let mut stuck = false;
    if held && old != keys {
        if let Err(error) = unregister(&old) {
            eprintln!("PiJu: the old {which} shortcut {old} could not be let go: {error}");
            stuck = true;
        }
    }
    let mut now = state.lock().unwrap();
    now.0.set(which, keys);
    if stuck {
        now.1.insert(which.into(), "taken");
    } else {
        now.1.remove(which);
    }
    Ok(())
}

#[derive(serde::Serialize)]
struct ShortcutRow {
    which: &'static str,
    keys: String,
    problem: Option<&'static str>,
}

/// Each shortcut, its keys and why it is not working, if it is not.
#[tauri::command]
fn shortcuts(state: tauri::State<'_, Shortcuts>) -> Vec<ShortcutRow> {
    let now = state.0.lock().unwrap();
    SHORTCUT_KINDS
        .into_iter()
        .map(|which| ShortcutRow {
            which,
            keys: now.0.get(which).cloned().unwrap_or_default(),
            problem: now.1.get(which).copied(),
        })
        .collect()
}

/// `set_shortcut` against the real plugin and the app's config, at once:
/// `unavailable` when this machine has no global shortcuts.
#[tauri::command]
fn shortcut_set(app: tauri::AppHandle, which: String, keys: String) -> Result<(), String> {
    use tauri::Manager;

    let Some(shortcuts) = app.try_state::<tauri_plugin_global_shortcut::GlobalShortcut<tauri::Wry>>() else {
        return Err("unavailable".into());
    };
    let dir = app.path().app_config_dir().map_err(|_| "unsaved".to_string())?;
    set_shortcut(
        &app.state::<Shortcuts>().0,
        &which,
        &keys,
        |new| shortcuts.register(new).map_err(|e| e.to_string()),
        |gone| shortcuts.unregister(gone).map_err(|e| e.to_string()),
        |bindings| bindings.write(&dir),
    )
    .map_err(String::from)
}

/// Q3: whether a focus or break phase's end is said.
#[tauri::command]
fn focus_alerts(state: tauri::State<'_, Shortcuts>) -> bool {
    state.0.lock().unwrap().0.focus_alerts
}

/// Turn the phase-end notification on or off. Saved with the config held, so
/// a shortcut saved at the same moment cannot write the old switch back. (The
/// desktop plugin asks no permission; the OS may still block PiJu's
/// notifications in its own settings, which the row says.)
#[tauri::command]
fn focus_alerts_set(app: tauri::AppHandle, on: bool) -> Result<(), String> {
    use tauri::Manager;

    let dir = app.path().app_config_dir().map_err(|_| "unsaved".to_string())?;
    let state = app.state::<Shortcuts>();
    let mut now = state.0.lock().unwrap();
    let mut next = now.0.clone();
    next.focus_alerts = on;
    next.write(&dir).map_err(|_| "unsaved".to_string())?;
    now.0 = next;
    Ok(())
}

/// S2a: whether this computer rings task reminders itself.
#[tauri::command]
fn reminders_on(state: tauri::State<'_, Shortcuts>) -> (bool, bool) {
    (state.0.lock().unwrap().0.reminders, reminders::blocked())
}

/// One change to the stored config, written first: an unwritable one changes nothing.
fn config_set(app: &tauri::AppHandle, change: impl FnOnce(&mut Config)) -> Result<(), String> {
    use tauri::Manager;

    let dir = app.path().app_config_dir().map_err(|_| "unsaved".to_string())?;
    let state = app.state::<Shortcuts>();
    let mut now = state.0.lock().unwrap();
    let mut next = now.0.clone();
    change(&mut next);
    next.write(&dir).map_err(|_| "unsaved".to_string())?;
    now.0 = next;
    Ok(())
}

/// `focus_alerts_set`'s twin, for "Remind me on this Mac". On macOS the
/// notification centre follows at once: off takes back everything pending.
#[tauri::command]
fn reminders_on_set(app: tauri::AppHandle, on: bool) -> Result<(), String> {
    config_set(&app, |config| config.reminders = on)?;
    #[cfg(target_os = "macos")]
    reminders::mac::sync();
    Ok(())
}

/// S1a: this profile's Mac calendars — off, and none chosen, until it opts in.
#[tauri::command]
fn local_pick(state: tauri::State<'_, Shortcuts>, profile_id: String) -> LocalPick {
    state.0.lock().unwrap().0.local_calendars.get(&profile_id).cloned().unwrap_or_default()
}

/// Save this profile's Mac calendars. Off with none chosen (sign-out) removes the entry.
#[tauri::command]
fn local_pick_set(app: tauri::AppHandle, profile_id: String, on: bool, ids: Vec<String>) -> Result<(), String> {
    config_set(&app, |config| {
        if on || !ids.is_empty() {
            config.local_calendars.insert(profile_id, LocalPick { on, ids });
        } else {
            config.local_calendars.remove(&profile_id);
        }
    })
}

/// The Dock's overdue count and the task panel's Today rows, as main last
/// described them (`chrome/glance.ts`) — `null` signed out.
#[derive(Clone, Debug, Default, PartialEq, Deserialize, serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct Glance {
    overdue: i64,
    today: String,
    /// "Today", in main's language.
    heading: String,
    open_label: String,
    complete_label: String,
    priority_label: String,
    all_label: String,
    urgent_label: String,
    high_label: String,
    medium_label: String,
    low_label: String,
    empty_label: String,
    rows: Vec<TodayRow>,
    needs_rows: Vec<TodayRow>,
    tomorrow_rows: Vec<TodayRow>,
    week_rows: Vec<TodayRow>,
    assigned_rows: Vec<TodayRow>,
}

#[derive(Clone, Debug, PartialEq, Deserialize, serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct TodayRow {
    tenant_id: i64,
    task_id: i64,
    title: String,
    priority: String,
    space_name: Option<String>,
    workspace_name: Option<String>,
    is_personal: bool,
    open_subtasks: i64,
    due_date: Option<String>,
}

/// The glance and its generation: a later send always wins, so an old
/// profile's late send cannot put its tasks back after the sign-out's `null`.
#[derive(Default)]
struct GlanceState(Mutex<(Option<Glance>, u64)>);

static KEEP_TRAY_ON_NEXT_BLUR: AtomicBool = AtomicBool::new(false);
#[cfg(desktop)]
static TRAY_VISIBILITY_EPOCH: AtomicU64 = AtomicU64::new(0);

#[cfg(desktop)]
fn hide_tray_animated(window: tauri::WebviewWindow) {
    use tauri::Emitter;
    let epoch = TRAY_VISIBILITY_EPOCH.fetch_add(1, Ordering::Relaxed) + 1;
    let _ = window.emit("tray://closing", ());
    std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_millis(150));
        if TRAY_VISIBILITY_EPOCH.load(Ordering::Relaxed) == epoch { let _ = window.hide(); }
    });
}

fn hide_tray_on_blur() -> bool {
    !KEEP_TRAY_ON_NEXT_BLUR.swap(false, Ordering::Relaxed)
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct TraySnapshot {
    glance: Option<Glance>,
    priority: String,
    scope: String,
    open_at_login: bool,
    focus_active: bool,
    timer_active: bool,
}

#[tauri::command]
fn tray_snapshot(app: tauri::AppHandle) -> TraySnapshot {
    let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH)
        .map(|since| since.as_millis() as u64).unwrap_or_default();
    let focus_active = app.state::<FocusTray>().0.lock().unwrap().0.as_ref()
        .is_some_and(|run| run.break_ends_at > now);
    let config = app.state::<Shortcuts>();
    let config = config.0.lock().unwrap();
    let glance = app.state::<GlanceState>();
    let glance = glance.0.lock().unwrap().0.clone();
    let timer_active = app.state::<TaskTimerTray>().0.lock().unwrap().0.is_some();
    TraySnapshot { focus_active, timer_active, glance: glance.filter(|_| config.0.tray_today), priority: config.0.tray_priority.clone(), scope: config.0.tray_scope.clone(), open_at_login: autostart_enabled(&app) }
}

const TRAY_SCOPES: [&str; 5] = ["needs", "today", "tomorrow", "week", "assigned"];

#[tauri::command]
fn tray_scope_set(app: tauri::AppHandle, scope: String) -> Result<TraySnapshot, String> {
    if !TRAY_SCOPES.contains(&scope.as_str()) { return Err("Invalid task list".into()); }
    config_set(&app, |config| config.tray_scope = scope)?;
    Ok(tray_snapshot(app))
}

#[tauri::command]
fn tray_priority_set(app: tauri::AppHandle, priority: String) -> Result<TraySnapshot, String> {
    if !TODAY_PRIORITIES.contains(&priority.as_str()) { return Err("Invalid priority".into()); }
    config_set(&app, |config| config.tray_priority = priority)?;
    #[cfg(target_os = "macos")]
    show_glance(&app);
    Ok(tray_snapshot(app))
}

#[tauri::command]
fn tray_task(app: tauri::AppHandle, tenant_id: i64, task_id: i64, action: String, target_id: Option<i64>, include_subtasks: Option<bool>) -> Result<(), String> {
    use tauri::Emitter;
    let glance = app.state::<GlanceState>();
    let allowed = glance.0.lock().unwrap().0.as_ref().is_some_and(|glance|
        [&glance.rows, &glance.needs_rows, &glance.tomorrow_rows, &glance.week_rows, &glance.assigned_rows]
            .into_iter().flatten().any(|row| row.tenant_id == tenant_id && row.task_id == task_id));
    // Search also opens tasks outside the glance; main verifies that the local row still exists.
    if !allowed && !matches!(action.as_str(), "open" | "app" | "complete" | "reopen" | "focus") { return Err("Task is no longer in the panel".into()); }
    if tenant_id <= 0 || task_id == 0 { return Err("Invalid task".into()); }
    let event = match action.as_str() {
        "open" | "app" => "menu://task",
        "complete" | "reopen" => "menu://task-complete",
        "focus" => "menu://tray-focus",
        "context" => "menu://task-context",
        "duplicate" | "follow-up" | "convert-task" | "convert-milestone" | "convert-approval"
        | "convert-note" | "convert-space" | "convert-subtask" | "link-space"
        | "delete" | "delete-promote" => "menu://task-action",
        _ => return Err("Invalid task action".into()),
    };
    if matches!(action.as_str(), "convert-subtask" | "link-space") && target_id.filter(|id| *id > 0).is_none() {
        return Err("Missing task action target".into());
    }
    if action == "open" { KEEP_TRAY_ON_NEXT_BLUR.store(true, Ordering::Relaxed); }
    if let Err(error) = app.emit_to("main", event, serde_json::json!({ "tenantId": tenant_id, "taskId": task_id, "action": action, "targetId": target_id, "includeSubtasks": include_subtasks })) {
        if action == "open" { KEEP_TRAY_ON_NEXT_BLUR.store(false, Ordering::Relaxed); }
        return Err(error.to_string());
    }
    if action == "app" {
        show_main(&app);
        if let Some(tray) = app.get_webview_window("tray") { hide_tray_animated(tray); }
    }
    Ok(())
}

#[tauri::command]
fn tray_today_request(app: tauri::AppHandle) -> Result<(), String> {
    use tauri::Emitter;
    app.emit_to("main", "menu://today-request", ()).map_err(|error| error.to_string())
}

#[tauri::command]
fn tray_block(app: tauri::AppHandle, tenant_id: i64, block_id: i64, done: bool) -> Result<(), String> {
    use tauri::Emitter;
    if tenant_id <= 0 || block_id <= 0 { return Err("Invalid time block".into()); }
    app.emit_to("main", "menu://block-complete", serde_json::json!({ "tenantId": tenant_id, "blockId": block_id, "done": done }))
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn tray_search(app: tauri::AppHandle, query: String) -> Result<(), String> {
    use tauri::Emitter;
    app.emit_to("main", "menu://search-request", query).map_err(|error| error.to_string())
}

#[tauri::command]
fn tray_focus(app: tauri::AppHandle, action: String, step_id: Option<i64>, done: Option<bool>, tenant_id: Option<i64>, task_id: Option<i64>, minutes: Option<i64>) -> Result<(), String> {
    use tauri::Emitter;
    if !matches!(action.as_str(), "request" | "resume" | "start" | "stop" | "done" | "another" | "previous" | "step" | "tick" | "app") {
        return Err("Invalid focus action".into());
    }
    app.emit_to("main", "menu://tray-focus", serde_json::json!({ "action": action, "stepId": step_id, "done": done, "tenantId": tenant_id, "taskId": task_id, "minutes": minutes }))
        .map_err(|error| error.to_string())?;
    if action == "app" {
        show_main(&app);
        if let Some(tray) = app.get_webview_window("tray") { hide_tray_animated(tray); }
    }
    Ok(())
}

#[tauri::command]
fn tray_timer(app: tauri::AppHandle, action: String, task_id: Option<i64>) -> Result<(), String> {
    use tauri::Emitter;
    if !matches!(action.as_str(), "request" | "stop" | "pause" | "app" | "start" | "remove" | "clear") {
        return Err("Invalid timer action".into());
    }
    app.emit_to("main", "menu://tray-timer", serde_json::json!({ "action": action, "taskId": task_id })).map_err(|error| error.to_string())?;
    if action == "app" {
        show_main(&app);
        if let Some(tray) = app.get_webview_window("tray") { hide_tray_animated(tray); }
    }
    Ok(())
}

#[tauri::command]
fn tray_notes(app: tauri::AppHandle, query: String) -> Result<(), String> {
    use tauri::Emitter;
    app.emit_to("main", "menu://notes-request", query).map_err(|error| error.to_string())
}

#[tauri::command]
fn tray_note_open(app: tauri::AppHandle, tenant_id: i64, note_id: i64, action: Option<String>, query: Option<String>) -> Result<(), String> {
    use tauri::Emitter;
    if tenant_id <= 0 || note_id == 0 { return Err("Invalid note".into()); }
    let action = action.as_deref().unwrap_or("postit");
    if !matches!(action, "postit" | "app" | "window" | "pin" | "unpin" | "delete") { return Err("Invalid note action".into()); }
    if action == "postit" { KEEP_TRAY_ON_NEXT_BLUR.store(true, Ordering::Relaxed); }
    app.emit_to("main", "menu://note-open", serde_json::json!({ "tenantId": tenant_id, "noteId": note_id, "action": action, "query": query.unwrap_or_default() }))
        .map_err(|error| { if action == "postit" { KEEP_TRAY_ON_NEXT_BLUR.store(false, Ordering::Relaxed); } error.to_string() })?;
    if action == "app" { show_main(&app); }
    Ok(())
}

#[tauri::command]
fn tray_action(app: tauri::AppHandle, action: String) -> Result<(), String> {
    use tauri::Emitter;
    match action.as_str() {
        "task" | "note" => app.emit_to("main", "quick:open", action).map_err(|error| error.to_string())?,
        "focus" => { app.emit_to("main", "menu://focus", ()).map_err(|error| error.to_string())?; show_main(&app); },
        "plan" => { app.emit_to("main", "menu://go", "plan").map_err(|error| error.to_string())?; show_main(&app); },
        "journal" => { app.emit_to("main", "menu://journal", ()).map_err(|error| error.to_string())?; show_main(&app); },
        "open" => show_main(&app),
        "settings" => { app.emit_to("main", "menu://settings", ()).map_err(|error| error.to_string())?; show_main(&app); },
        "autostart" => {
            let enabled = autostart_enabled(&app);
            set_autostart(&app, !enabled);
            sync_autostart_items(&app);
            if autostart_enabled(&app) == enabled { return Err("Open at Login did not change".into()); }
            return Ok(());
        }
        "quit" => {
            app.emit("app:quit", ()).map_err(|error| error.to_string())?;
            let app = app.clone();
            std::thread::spawn(move || {
                std::thread::sleep(std::time::Duration::from_secs(QUIT_BACKSTOP_SECS));
                app.exit(0);
            });
        }
        _ => return Err("Invalid tray action".into()),
    }
    if let Some(tray) = app.get_webview_window("tray") { hide_tray_animated(tray); }
    Ok(())
}

const TODAY_PRIORITIES: [&str; 5] = ["all", "urgent", "high", "medium", "low"];

/// Refresh the Dock badge from the most recent glance.
#[cfg(target_os = "macos")]
fn show_glance(app: &tauri::AppHandle) {
    use tauri::Manager;
    let badge = app.state::<Shortcuts>().0.lock().unwrap().0.badge;
    let count = app.state::<GlanceState>().0.lock().unwrap().0.as_ref()
        .and_then(|glance| (badge && glance.overdue > 0).then_some(glance.overdue));
    // Without the centre's Badges permission macOS draws no label at all.
    if count.is_some() { reminders::mac::badge(); }
    if let Some(main) = app.get_webview_window("main") {
        let _ = main.set_badge_count(count);
    }
}

/// Main's glance, on every revision, on focus and at midnight; `null` on sign-out.
#[tauri::command]
fn glance_set(app: tauri::AppHandle, glance: Option<Glance>, generation: u64) {
    use tauri::{Emitter, Manager};

    {
        let state = app.state::<GlanceState>();
        let mut now = state.0.lock().unwrap();
        if generation < now.1 {
            return;
        }
        *now = (glance, generation);
    }
    #[cfg(target_os = "macos")]
    show_glance(&app);
    let _ = app.emit_to("tray", "tray://changed", ());
}

/// "Show overdue count on the Dock" and "Today in the task panel", per device.
#[tauri::command]
fn glance_on(state: tauri::State<'_, Shortcuts>) -> (bool, bool) {
    let config = &state.0.lock().unwrap().0;
    (config.badge, config.tray_today)
}

#[tauri::command]
fn glance_on_set(app: tauri::AppHandle, badge: bool, tray: bool) -> Result<(), String> {
    use tauri::Emitter;
    config_set(&app, |config| {
        config.badge = badge;
        config.tray_today = tray;
    })?;
    // "Task panel in the menu bar" off removes the icon itself.
    #[cfg(desktop)]
    if let Some(icon) = app.tray_by_id("piju") {
        icon.set_visible(tray).map_err(|e| e.to_string())?;
    }
    #[cfg(target_os = "macos")]
    show_glance(&app);
    let _ = app.emit_to("tray", "tray://changed", ());
    Ok(())
}

/// A focus run as main last described it (Q3): its token, its two deadlines
/// (epoch ms) and the words to say them in. Rust owns the tick from here, so
/// a hidden (throttled) main never stalls the countdown or a phase's end.
#[derive(Clone, Debug, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase")]
struct FocusSchedule {
    token: String,
    focus_ends_at: u64,
    break_ends_at: u64,
    /// "Focus", "Break": the tray's phase words.
    focus_word: String,
    break_word: String,
    /// The notification's title, and its two bodies.
    title: String,
    focus_done: String,
    break_over: String,
}

/// The run main last sent, the generation it was sent under (a later one
/// always wins, so an old profile's late send cannot land after a sign-out's
/// clear), and the title on the tray now.
#[derive(Default)]
struct FocusTray(Mutex<(Option<FocusSchedule>, u64, String)>);

/// Main's run, or `null` when none is up. Sent on start, stop, settle, db
/// open, window focus and every revision; one older than the last is dropped.
#[tauri::command]
fn focus_schedule(state: tauri::State<'_, FocusTray>, schedule: Option<FocusSchedule>, generation: u64) {
    let mut now = state.0.lock().unwrap();
    if generation >= now.1 {
        now.0 = schedule;
        now.1 = generation;
    }
}

/// An elapsed task clock is independent of Focus's countdown and break alerts.
#[derive(Clone, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct TaskTimerSchedule {
    observed_at: u64,
    elapsed_seconds: u64,
    paused: bool,
    title: String,
}
#[derive(Default)]
struct TaskTimerTray(Mutex<(Option<TaskTimerSchedule>, u64)>);

#[tauri::command]
fn timer_schedule(state: tauri::State<'_, TaskTimerTray>, schedule: Option<TaskTimerSchedule>, generation: u64) {
    let mut now = state.0.lock().unwrap();
    if generation >= now.1 { now.0 = schedule; now.1 = generation; }
}

fn task_timer_title(run: &TaskTimerSchedule, at: u64) -> String {
    let elapsed = run.elapsed_seconds.saturating_mul(1000)
        .saturating_add(if run.paused { 0 } else { at.saturating_sub(run.observed_at) });
    format!("{} {}{}", run.title, if run.paused { "⏸ " } else { "" }, countdown(elapsed))
}

/// How long after its deadline a phase's end is still worth saying: a
/// relaunch (or a sleep) long after it stays silent.
const FRESH_MS: u64 = 60_000;

/// `countdownLabel`'s own shape (`packages/core/when/format.ts`): `24:13`.
fn countdown(ms: u64) -> String {
    let whole = (ms + 500) / 1000;
    format!("{}:{:02}", whole / 60, whole % 60)
}

/// One second of the focus tray: the title to show, and — once per run token
/// and phase, recorded in `told` — the phase that ended, with what to say
/// about it (`None` when it ended too long ago, or when alerts are off).
fn focus_tick(
    schedule: Option<&FocusSchedule>,
    told: &mut Vec<String>,
    alerts: bool,
    at: u64,
) -> (String, Option<Option<(String, String)>>) {
    let Some(run) = schedule else {
        return (String::new(), None);
    };
    let title = if at < run.focus_ends_at {
        format!("{} {}", run.focus_word, countdown(run.focus_ends_at - at))
    } else if at < run.break_ends_at {
        format!("{} {}", run.break_word, countdown(run.break_ends_at - at))
    } else {
        String::new()
    };
    // A break's end answers for the focus's too; no break (or one that
    // collapses onto the run's end) is one end, the focus's — the phone's rule.
    let (phase, ended_at, body) = if run.break_ends_at > run.focus_ends_at && at >= run.break_ends_at {
        ("break", run.break_ends_at, &run.break_over)
    } else if at >= run.focus_ends_at {
        ("focus", run.focus_ends_at, &run.focus_done)
    } else {
        return (title, None);
    };
    let key = format!("{}:{phase}", run.token);
    if told.contains(&key) {
        return (title, None);
    }
    told.push(format!("{}:focus", run.token));
    told.push(key);
    let excess = told.len().saturating_sub(20);
    told.drain(..excess);
    let say = (alerts && at - ended_at < FRESH_MS).then(|| (run.title.clone(), body.clone()));
    (title, Some(say))
}

/// Q3's tick, once a second for the app's life: the tray's title, and each
/// phase's end said once (and remembered on disk, so a relaunch after it is
/// quiet). Main is told (`focus:phase-ended`) so it settles the run even while
/// hidden.
#[cfg(desktop)]
fn start_focus_tick(app: tauri::AppHandle) {
    use tauri::{Emitter, Manager};

    std::thread::spawn(move || loop {
        let at = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|since| since.as_millis() as u64)
            .unwrap_or_default();
        let timer_title = app.state::<TaskTimerTray>().0.lock().unwrap().0.as_ref().map(|run| task_timer_title(run, at));
        let tray = app.state::<FocusTray>();
        let config = app.state::<Shortcuts>();
        let (title, ended, changed) = {
            let mut shown = tray.0.lock().unwrap();
            let mut settings = config.0.lock().unwrap();
            let alerts = settings.0.focus_alerts;
            let (title, ended) = focus_tick(shown.0.as_ref(), &mut settings.0.focus_told, alerts, at);
            if ended.is_some() {
                if let Ok(dir) = app.path().app_config_dir() {
                    let _ = settings.0.write(&dir);
                }
            }
            let title = timer_title.unwrap_or(title);
            let changed = shown.2 != title;
            shown.2 = title.clone();
            (title, ended, changed)
        };
        if changed {
            if let Some(icon) = app.tray_by_id("piju") {
                let (text, tooltip) = tray_text(&title);
                let _ = icon.set_title(text);
                let _ = icon.set_tooltip(Some(tooltip));
            }
        }
        // S2a: the reminders due now, each once (`reminders::tick`). On macOS
        // (S2b) the notification centre holds every future one already —
        // told once it accepted each — so this rings only what was never
        // handed over in time: a launch's catch-up, a late sync. Blocked, nothing.
        #[cfg(any(windows, target_os = "macos"))]
        {
            let (schedule, ring) = {
                let held = app.state::<reminders::Reminders>();
                let held = held.0.lock().unwrap();
                let mut settings = config.0.lock().unwrap();
                let on = settings.0.reminders;
                let (ring, changed) = reminders::tick(&held.0.items, &mut settings.0.reminders_told, on, at);
                if changed {
                    if let Ok(dir) = app.path().app_config_dir() {
                        let _ = settings.0.write(&dir);
                    }
                }
                (if ring.is_empty() { None } else { Some(held.0.clone()) }, ring)
            };
            if let Some(schedule) = schedule {
                for item in &ring {
                    reminders::ring(&app, &schedule, item);
                }
                // Main's nearest-60 list just lost these — resend so anything past
                // the 60th (or a snooze that has since fallen due) reaches Rust.
                let _ = app.emit_to("main", "reminder:rung", ());
            }
        }
        if let Some(say) = ended {
            let _ = app.emit_to("main", "focus:phase-ended", ());
            if let (Some((title, body)), Some(notes)) =
                (say, app.try_state::<tauri_plugin_notification::Notification<tauri::Wry>>())
            {
                let _ = notes.builder().title(title).body(body).show();
            }
        }
        std::thread::sleep(std::time::Duration::from_secs(1));
    });
}

/// A run's countdown beside the tray icon (macOS) and in its tooltip
/// (Windows, which draws no title); Some("") clears the macOS title, None leaves it unchanged.
fn tray_text(text: &str) -> (Option<String>, String) {
    if text.is_empty() {
        (Some(String::new()), "PiJu".into())
    } else {
        (Some(text.into()), format!("PiJu · {text}"))
    }
}

/// D7: closing main hides it (to the tray); only Quit ends the app. The Dock
/// icon brings it back.
fn on_run_event<R: tauri::Runtime>(app: &tauri::AppHandle<R>, event: &tauri::RunEvent) {
    match event {
        tauri::RunEvent::WindowEvent { label, event: tauri::WindowEvent::CloseRequested { api, .. }, .. }
            if label == "main" =>
        {
            api.prevent_close();
            if let Some(main) = app.get_webview_window("main") {
                let _ = main.hide();
            }
        }
        // The ring itself: a task window has `dragDropEnabled: true` (Tauri's
        // own default — only `main` turns it off), so the webview's own
        // `dragenter`/`dragleave` never fire there and `DesktopTaskPanel`'s
        // existing hint (bound to those DOM events) stays dark. Forwarded to
        // the CALLING window's own label alone — never `main`, never every
        // task window — so a drag over one task's window cannot paint another's.
        tauri::RunEvent::WindowEvent { label, event: tauri::WindowEvent::DragDrop(tauri::DragDropEvent::Enter { .. }), .. }
            if label.starts_with("task-") =>
        {
            use tauri::Emitter;
            let _ = app.emit_to(label.as_str(), "task:dragenter", ());
        }
        tauri::RunEvent::WindowEvent { label, event: tauri::WindowEvent::DragDrop(tauri::DragDropEvent::Leave), .. }
            if label.starts_with("task-") =>
        {
            use tauri::Emitter;
            let _ = app.emit_to(label.as_str(), "task:dragleave", ());
        }
        tauri::RunEvent::WindowEvent { label, event: tauri::WindowEvent::DragDrop(tauri::DragDropEvent::Drop { paths, .. }), .. }
            if label.starts_with("task-") =>
        {
            use tauri::Emitter;
            let Some((tenant, id)) = label_pair("task", label) else { return };
            let _ = app.emit_to(label.as_str(), "task:dragleave", ());
            let (app, paths) = (app.clone(), paths.clone());
            tauri::async_runtime::spawn(async move {
                let mut read = tauri::async_runtime::spawn_blocking(move || task_dropped(&paths)).await.unwrap_or_default();
                if let Some(map) = read.as_object_mut() {
                    map.insert("tenant".into(), tenant.into());
                    map.insert("id".into(), id.into());
                }
                let _ = app.emit_to("main", "task:dropped", read);
            });
        }
        // A window gone mid-install (closed, crashed) never reports: lift main's
        // hold unless the update is installed (then sync stays held till the restart).
        tauri::RunEvent::WindowEvent { label, event: tauri::WindowEvent::Destroyed, .. } if label == "about" => {
            use tauri::Emitter;
            let app = app.clone();
            tauri::async_runtime::spawn(async move {
                let installed = release::installed(&app.state::<release::ReleaseState>()).await;
                let _ = app.emit_to("main", "about:installed", serde_json::json!({"installed": installed, "token": null}));
            });
        }
        #[cfg(target_os = "macos")]
        tauri::RunEvent::Reopen { .. } => show_main(app),
        // With nothing of PiJu's left on screen, the app steps back and macOS
        // gives focus to the app the quick window was called over.
        #[cfg(target_os = "macos")]
        tauri::RunEvent::WindowEvent { label, event: tauri::WindowEvent::Destroyed, .. }
            // ⌃⌥N's note is a post-it window: closing the last of them hands focus back too.
            if label == QUICK_TASK || label.starts_with("postit-") || label.starts_with("task-") || label.starts_with("note-") =>
        {
            let shown = app
                .webview_windows()
                .iter()
                .any(|(other, window)| other != label && window.is_visible().unwrap_or(false));
            if !shown {
                let _ = app.hide();
            }
        }
        _ => {}
    }
}

fn show_main<R: tauri::Runtime>(app: &tauri::AppHandle<R>) {
    use tauri::Manager;

    if let Some(main) = app.get_webview_window("main") {
        let _ = main.show();
        let _ = main.unminimize();
        let _ = main.set_focus();
    }
}

/// "Open at Login" in the app menu, kept in `AutostartItems` so
/// a toggle re-checks it. Default is OFF — nothing here enables it on first
/// run; `tauri_plugin_autostart` (macOS Launch Agent, Windows registry) is
/// driven from Rust only, no JS permission granted.
#[cfg(desktop)]
const AUTOSTART_ID: &str = "piju-autostart";
#[cfg(desktop)]
const AUTOSTART_LABEL: &str = "Open at Login";

#[cfg(desktop)]
#[derive(Default)]
struct AutostartItems(Mutex<Vec<tauri::menu::CheckMenuItem<tauri::Wry>>>);

/// The current state, read straight from the plugin — never cached.
#[cfg(desktop)]
fn autostart_enabled(app: &tauri::AppHandle) -> bool {
    use tauri_plugin_autostart::ManagerExt;

    app.autolaunch().is_enabled().unwrap_or(false)
}

/// Re-checks the app menu item from `is_enabled()`,
/// after a toggle or whenever the caller wants them fresh.
#[cfg(desktop)]
fn sync_autostart_items(app: &tauri::AppHandle) {
    use tauri::Manager;

    let enabled = autostart_enabled(app);
    for item in app.state::<AutostartItems>().0.lock().unwrap().iter() {
        let _ = item.set_checked(enabled);
    }
}

/// The one switch: the panel action, the app menu item, and Settings' own row
/// (`autostart_set`). Main hears the new state, so an open Settings follows.
#[cfg(desktop)]
fn set_autostart(app: &tauri::AppHandle, on: bool) {
    use tauri::Emitter;
    use tauri_plugin_autostart::ManagerExt;

    let autostart = app.autolaunch();
    let _ = if on { autostart.enable() } else { autostart.disable() };
    let _ = app.emit_to("main", "autostart:changed", autostart_enabled(app));
}

/// Settings › Appearance's app icon (per device): the Dock's icon now. `default`
/// is the bundle's own (nil puts it back); the tray keeps its template glyph.
#[tauri::command]
fn app_icon_set(app: tauri::AppHandle, variant: String) -> Result<(), String> {
    if variant != "default" && variant != "mono" {
        return Err("unknown".into());
    }
    #[cfg(target_os = "macos")]
    {
        app.run_on_main_thread(move || dock_icon(variant == "mono")).map_err(|error| error.to_string())
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = app;
        Err("unsupported".into())
    }
}

#[cfg(target_os = "macos")]
fn dock_icon(mono: bool) {
    use objc2::runtime::AnyObject;
    use objc2::{class, msg_send};
    static MONO: &[u8] = include_bytes!("../../../../public/app-icon-mono-1024.png");
    unsafe {
        let ns_app: *mut AnyObject = msg_send![class!(NSApplication), sharedApplication];
        if !mono {
            let none: *mut AnyObject = std::ptr::null_mut();
            let _: () = msg_send![ns_app, setApplicationIconImage: none];
            return;
        }
        let data: *mut AnyObject = msg_send![class!(NSData), dataWithBytes: MONO.as_ptr().cast::<std::ffi::c_void>(), length: MONO.len()];
        let image: *mut AnyObject = msg_send![class!(NSImage), alloc];
        let image: *mut AnyObject = msg_send![image, initWithData: data];
        if image.is_null() {
            return;
        }
        let _: () = msg_send![ns_app, setApplicationIconImage: image];
        let _: () = msg_send![image, release];
    }
}

/// Settings › Desktop app: whether PiJu opens at login, read from the plugin.
#[tauri::command]
fn autostart_get(app: tauri::AppHandle) -> bool {
    #[cfg(desktop)]
    return autostart_enabled(&app);
    #[cfg(not(desktop))]
    {
        let _ = app;
        false
    }
}

/// Settings › Desktop app's switch — the menu's own toggle. The OS refusing
/// it (the plugin's errors are swallowed by the toggle) is an `Err`, read back
/// from the state it left, so the row can say so.
#[tauri::command]
fn autostart_set(app: tauri::AppHandle, on: bool) -> Result<bool, String> {
    #[cfg(desktop)]
    {
        set_autostart(&app, on);
        sync_autostart_items(&app);
        return if autostart_enabled(&app) == on { Ok(on) } else { Err("unchanged".into()) };
    }
    #[cfg(not(desktop))]
    {
        let _ = (app, on);
        Err("unsupported".into())
    }
}

#[cfg(desktop)]
fn install_tray(app: &tauri::AppHandle) -> tauri::Result<()> {
    use tauri::{menu::{MenuBuilder, MenuItemBuilder}, Manager};
    let open = MenuItemBuilder::with_id("piju-tray-open", "Open Main Window").build(app)?;
    let quit = MenuItemBuilder::with_id(QUIT_ID, "Quit PiJu").build(app)?;
    let menu = MenuBuilder::new(app).item(&open).item(&quit).build()?;
    let context_menu = menu.clone();
    let mut tray = tauri::tray::TrayIconBuilder::with_id("piju").tooltip("PiJu")
        .on_tray_icon_event(move |tray, event| {
            let popup = || {
                // A menu attached for the tray's lifetime makes AppKit consume
                // the primary click too. Attach it only while this popup runs.
                #[cfg(target_os = "macos")]
                if tray.set_menu(Some(context_menu.clone())).is_ok() {
                    let _ = tray.with_inner_tray_icon(|icon| icon.show_menu());
                    let _ = tray.set_menu::<tauri::menu::Menu<tauri::Wry>>(None);
                }
                #[cfg(not(target_os = "macos"))]
                { let _ = tray.with_inner_tray_icon(|icon| icon.show_menu()); }
            };
            match event {
                tauri::tray::TrayIconEvent::Click { rect, button: tauri::tray::MouseButton::Left,
                    button_state: tauri::tray::MouseButtonState::Up, .. } => {
                    let _ = show_tray_popover(tray.app_handle(), rect);
                }
                #[cfg(target_os = "macos")]
                tauri::tray::TrayIconEvent::Click { button: tauri::tray::MouseButton::Right,
                    button_state: tauri::tray::MouseButtonState::Down, .. } => popup(),
                _ => {}
            }
        });
    #[cfg(not(target_os = "macos"))]
    { tray = tray.menu(&menu).show_menu_on_left_click(false); }
    #[cfg(target_os = "macos")]
    {
        tray = tray.icon(tauri::image::Image::from_bytes(include_bytes!("../../../../public/tray-template.png"))?)
            .icon_as_template(true);
    }
    #[cfg(not(target_os = "macos"))]
    if let Some(icon) = app.default_window_icon() {
        tray = tray.icon(icon.clone());
    }
    let icon = tray.build(app)?;
    // Read from the file: `Shortcuts` is filled after this runs.
    let shown = app.path().app_config_dir()
        .map(|dir| Config::read(&dir.join("shortcuts.json")).tray_today).unwrap_or(true);
    if !shown { icon.set_visible(false)?; }
    Ok(())
}

#[cfg(desktop)]
fn physical_monitor_contains(point: tauri::PhysicalPosition<f64>, position: tauri::PhysicalPosition<i32>, size: tauri::PhysicalSize<u32>) -> bool {
    point.x >= position.x as f64 && point.x < position.x as f64 + size.width as f64
        && point.y >= position.y as f64 && point.y < position.y as f64 + size.height as f64
}

#[cfg(desktop)]
fn tray_panel_position(icon: tauri::Rect, monitor_at: tauri::PhysicalPosition<i32>, monitor_size: tauri::PhysicalSize<u32>, width: f64, height: f64) -> tauri::PhysicalPosition<f64> {
    let at = icon.position.to_physical::<f64>(1.0);
    let size = icon.size.to_physical::<f64>(1.0);
    let left = monitor_at.x as f64;
    let top = monitor_at.y as f64;
    let right = left + monitor_size.width as f64;
    let bottom = top + monitor_size.height as f64;
    let center_x = at.x + size.width / 2.0;
    let center_y = at.y + size.height / 2.0;
    let distances = [center_y - top, bottom - center_y, center_x - left, right - center_x];
    let edge = distances.iter().enumerate().min_by(|a, b| a.1.total_cmp(b.1)).map(|(i, _)| i).unwrap_or(0);
    let (x, y) = match edge {
        1 => (center_x - width / 2.0, at.y - height),
        2 => (at.x + size.width, center_y - height / 2.0),
        3 => (at.x - width, center_y - height / 2.0),
        _ => (center_x - width / 2.0, at.y + size.height),
    };
    tauri::PhysicalPosition::new(x.clamp(left, (right - width).max(left)), y.clamp(top, (bottom - height).max(top)))
}

#[cfg(desktop)]
fn show_tray_popover(app: &tauri::AppHandle, icon: tauri::Rect) -> tauri::Result<()> {
    use tauri::Manager;
    let window = if let Some(window) = app.get_webview_window("tray") {
        if window.is_visible()? { hide_tray_animated(window); return Ok(()); }
        window
    } else {
        let window = tauri::WebviewWindowBuilder::new(app, "tray", tauri::WebviewUrl::App("tray.html".into()))
            .title("PiJu Today")
            .inner_size(390.0, 520.0)
            .decorations(false)
            .always_on_top(true)
            .skip_taskbar(true)
            .resizable(false)
            .transparent(true)
            .shadow(false)
            .visible(false)
            .build()?;
        let blur_window = window.clone();
        window.on_window_event(move |event| {
            if matches!(event, tauri::WindowEvent::Focused(false)) && hide_tray_on_blur() { hide_tray_animated(blur_window.clone()); }
        });
        window
    };
    let icon_at = icon.position.to_physical::<f64>(1.0);
    let icon_size = icon.size.to_physical::<f64>(1.0);
    let center = tauri::PhysicalPosition::new(icon_at.x + icon_size.width / 2.0, icon_at.y + icon_size.height / 2.0);
    // monitor_from_point compares logical CoreGraphics bounds on macOS, but
    // tray events report physical pixels. Match against physical monitor bounds.
    let monitor = app.available_monitors()?.into_iter().find(|monitor|
        physical_monitor_contains(center, *monitor.position(), *monitor.size()));
    let monitor = if let Some(monitor) = monitor { Some(monitor) } else { app.primary_monitor()? };
    if let Some(monitor) = monitor {
        let scale = monitor.scale_factor();
        window.set_position(tray_panel_position(icon, *monitor.position(), *monitor.size(), 390.0 * scale, 520.0 * scale))?;
    }
    KEEP_TRAY_ON_NEXT_BLUR.store(false, Ordering::Relaxed);
    TRAY_VISIBILITY_EPOCH.fetch_add(1, Ordering::Relaxed);
    window.show()?;
    use tauri::Emitter;
    let _ = window.emit("tray://opening", ());
    window.set_focus()?;
    Ok(())
}

/// S3a: the pasteboard, capped at 64 KB — a title lives in the first line or
/// two, and a multi-megabyte clipboard (a log pasted by mistake, a whole
/// document) is not read wholesale into a quick-add draft. Cut on a char
/// boundary, never mid-codepoint.
const CLIPBOARD_CAP: usize = 64 * 1024;

fn clip_capped(text: String) -> String {
    if text.len() <= CLIPBOARD_CAP {
        return text;
    }

    let mut end = CLIPBOARD_CAP;
    while end > 0 && !text.is_char_boundary(end) {
        end -= 1;
    }

    text[..end].to_string()
}

/// S3b: what a Services "Add to PiJu" handed over — the selection's text,
/// its link, or the files chosen in Finder — held in memory until main takes
/// it (`quickRelay.ts`), never stored. Held rather than only emitted because
/// a service can LAUNCH PiJu: its message arrives before main listens, and
/// main takes it once someone is signed in — within {@link SERVICE_TTL} of
/// the service, or never: a selection nobody signed in for is not opened
/// hours later. Files stay PATHS here — only their names reach the webview
/// (`pick_attachment`'s rule) — and are read only once the reader has seen
/// them in the box and saved it (`quick_service_files`).
#[derive(Default)]
struct Service {
    text: Option<String>,
    url: Option<String>,
    files: Vec<PathBuf>,
    /// How many files past {@link SERVICE_FILES} were dropped.
    extra: usize,
    /// "New PiJu Note" rather than "Add to PiJu": a note, made at once.
    note: bool,
}

static SERVICE: Mutex<Option<(Service, std::time::Instant)>> = Mutex::new(None);
/// The paths behind the names the box shows, from the take until its create
/// reads them or the box is dismissed or the reader signs out.
static SERVICE_PATHS: Mutex<Vec<PathBuf>> = Mutex::new(Vec::new());
/// What one service may attach in all: the rest are said, not read.
const SERVICE_TOTAL: u64 = 50 * 1024 * 1024;
const SERVICE_TTL: std::time::Duration = std::time::Duration::from_secs(5 * 60);
/// ponytail: at most this many Finder files per service, each under the
/// upload's own ceiling — ten 25 MB reads is the memory bound. Raise it with a streamed upload.
const SERVICE_FILES: usize = 10;

fn fresh<T>(held: Option<(T, std::time::Instant)>, now: std::time::Instant) -> Option<T> {
    held.filter(|(_, at)| now.saturating_duration_since(*at) <= SERVICE_TTL).map(|(held, _)| held)
}

/// An `http(s)` address and nothing else, or `None`.
fn web_url(text: &str) -> Option<String> {
    let text = text.trim();
    (text.starts_with("https://") || text.starts_with("http://")).then(|| text.to_owned()).filter(|url| !url.contains(char::is_whitespace))
}

/// The first `http(s)` link in a selection's HTML.
fn href_in(html: &str) -> Option<String> {
    html.match_indices("href=").find_map(|(at, _)| {
        let rest = &html[at + 5..];
        let quote = rest.chars().next().filter(|c| *c == '"' || *c == '\'')?;
        let value = &rest[1..rest[1..].find(quote)? + 1];
        web_url(&value.replace("&amp;", "&"))
    })
}

fn service_name(path: &Path) -> String {
    sanitize_attachment_name(path.file_name().and_then(|name| name.to_str()).unwrap_or(""))
}

#[derive(serde::Serialize, Default)]
#[serde(rename_all = "camelCase")]
struct TakenService {
    text: Option<String>,
    url: Option<String>,
    /// NAMES only: the box shows them; the paths stay in {@link SERVICE_PATHS}.
    files: Vec<String>,
    /// Refused at a glance: a directory, a symlink, a FIFO, over 25 MB, gone.
    refused: Vec<String>,
    /// Past {@link SERVICE_TOTAL}.
    over: Vec<String>,
    /// Past {@link SERVICE_FILES}, uncounted and unnamed.
    extra: usize,
    note: bool,
}

/// The names to show, and the paths behind them — nothing read yet.
fn listed(service: Service) -> (TakenService, Vec<PathBuf>) {
    let mut taken = TakenService { text: service.text, url: service.url, extra: service.extra, note: service.note, ..Default::default() };
    let (mut paths, mut total) = (Vec::new(), 0);
    for path in service.files {
        let name = service_name(&path);
        match fs::symlink_metadata(&path) {
            Ok(meta) if meta.is_file() && meta.len() <= MAX_ATTACHMENT_BYTES => {
                if total + meta.len() > SERVICE_TOTAL {
                    taken.over.push(name);
                } else {
                    total += meta.len();
                    taken.files.push(name);
                    paths.push(path);
                }
            }
            _ => taken.refused.push(name),
        }
    }
    (taken, paths)
}

#[tauri::command]
fn quick_service_take() -> Option<TakenService> {
    let held = SERVICE.lock().ok()?.take();
    let (taken, paths) = listed(fresh(held, std::time::Instant::now())?);
    if let Ok(mut held) = SERVICE_PATHS.lock() {
        *held = paths;
    }
    Some(taken)
}

#[derive(serde::Serialize, Default)]
#[serde(rename_all = "camelCase")]
struct ReadService {
    files: Vec<ReadAttachment>,
    refused: Vec<String>,
}

/// The files the reader kept, read by the upload's own rules; the rest never are.
fn read_kept(paths: Vec<PathBuf>, keep: &[String]) -> ReadService {
    let (mut keep, mut read) = (keep.to_vec(), ReadService::default());
    for path in paths {
        let name = service_name(&path);
        let Some(at) = keep.iter().position(|kept| *kept == name) else { continue };
        keep.remove(at);
        match read_and_encode_attachment(&path) {
            Ok(file) => read.files.push(file),
            Err(()) => read.refused.push(name),
        }
    }
    read
}

/// Main's create, saved: the kept files, read once — off the main thread.
#[tauri::command]
async fn quick_service_files(keep: Vec<String>) -> ReadService {
    let paths = SERVICE_PATHS.lock().map(|mut held| std::mem::take(&mut *held)).unwrap_or_default();
    tauri::async_runtime::spawn_blocking(move || read_kept(paths, &keep)).await.unwrap_or_default()
}

/// A dismissed box, or a sign-out: whatever a service left, dropped unread.
#[tauri::command]
fn quick_service_forget() {
    if let Ok(mut held) = SERVICE.lock() {
        *held = None;
    }
    if let Ok(mut held) = SERVICE_PATHS.lock() {
        held.clear();
    }
}

/// S3b: the Services provider (Info.plist's `NSServices`, message
/// `addToPiju`). It reads the pasteboard the service PASSES — never the
/// general one — capped as S3a's, and asks main for quick add prefilled.
#[cfg(target_os = "macos")]
mod services {
    use objc2::rc::Retained;
    use objc2::runtime::{AnyClass, AnyObject, Bool, NSObject};
    use objc2::{class, define_class, msg_send, ClassType};
    use objc2_foundation::{NSArray, NSString};
    use std::sync::OnceLock;
    use tauri::Emitter;

    static APP: OnceLock<tauri::AppHandle> = OnceLock::new();

    /// Info.plist's `NSPortName`: the provider is registered under it by
    /// name, not under the process's own (`piju-desktop`).
    pub(super) const PORT: &str = "PiJu";

    #[link(name = "AppKit", kind = "framework")]
    unsafe extern "C" {
        fn NSRegisterServicesProvider(provider: &AnyObject, name: &NSString);
        fn NSUpdateDynamicServices();
        static NSPasteboardURLReadingFileURLsOnlyKey: &'static NSString;
    }

    define_class!(
        #[unsafe(super(NSObject))]
        #[name = "PijuServicesProvider"]
        struct Provider;

        impl Provider {
            /// `-(void)addToPiju:(NSPasteboard*)pboard userData:(NSString*)data error:(NSString**)error`
            #[unsafe(method(addToPiju:userData:error:))]
            fn add_to_piju(&self, pboard: &AnyObject, _data: Option<&NSString>, _error: *mut *mut NSString) {
                // A panic here would cross into AppKit, and an ObjC exception is no panic: both held.
                crate::reminders::contained(|| {
                    let _ = objc2::exception::catch(std::panic::AssertUnwindSafe(|| received(pboard, false)));
                });
            }

            /// "New PiJu Note": the selection's text as a note (`newPijuNote`).
            #[unsafe(method(newPijuNote:userData:error:))]
            fn new_piju_note(&self, pboard: &AnyObject, _data: Option<&NSString>, _error: *mut *mut NSString) {
                crate::reminders::contained(|| {
                    let _ = objc2::exception::catch(std::panic::AssertUnwindSafe(|| received(pboard, true)));
                });
            }
        }
    );

    /// One type off an object that answers `stringForType:` — the passed
    /// pasteboard, or one of its items.
    fn string(from: &AnyObject, kind: &str) -> Option<String> {
        let kind = NSString::from_str(kind);
        let text: Option<Retained<NSString>> = unsafe { msg_send![from, stringForType: &*kind] };
        text.map(|text| text.to_string())
    }

    /// A file URL — a reference one included — as the path it names now.
    pub(super) fn resolved(url: &AnyObject) -> Option<std::path::PathBuf> {
        let path_url: Option<Retained<AnyObject>> = unsafe { msg_send![url, filePathURL] };
        let path: Option<Retained<NSString>> = unsafe { msg_send![&*path_url?, path] };
        Some(path?.to_string().into())
    }

    fn received(pboard: &AnyObject, note: bool) {
        let Some(app) = APP.get() else { return };
        let text = string(pboard, "public.utf8-plain-text").map(super::clip_capped).filter(|text| !text.trim().is_empty());
        // A note is words: no link lookup, no files.
        if note {
            let Some(text) = text else { return };
            if let Ok(mut held) = super::SERVICE.lock() {
                *held = Some((super::Service { text: Some(text), note: true, ..Default::default() }, std::time::Instant::now()));
            }
            let _ = app.emit_to("main", "quick:open", serde_json::json!({ "which": "note", "service": true }));
            return;
        }
        // The link itself first (a link's own Services), else the selection's
        // first href. An address past the cap is refused, never cut short.
        let url = string(pboard, "public.url")
            .filter(|url| url.len() <= super::CLIPBOARD_CAP)
            .and_then(|url| super::web_url(&url))
            .or_else(|| string(pboard, "public.html").and_then(|html| super::href_in(&super::clip_capped(html))));
        // Finder's files, as NSURLs (legacy NSFilenamesPboardType is bridged
        // to the same) — FILE REFERENCE URLs (`file:///.file/id=…`), each
        // resolved to its path before anything reads or names it.
        let only_files: Retained<AnyObject> = unsafe {
            let yes: Retained<AnyObject> = msg_send![class!(NSNumber), numberWithBool: Bool::YES];
            msg_send![class!(NSDictionary), dictionaryWithObject: &*yes, forKey: NSPasteboardURLReadingFileURLsOnlyKey]
        };
        let url_class = unsafe { &*(class!(NSURL) as *const AnyClass as *const AnyObject) };
        let classes: Retained<AnyObject> = unsafe { msg_send![class!(NSArray), arrayWithObject: url_class] };
        let urls: Option<Retained<NSArray<AnyObject>>> = unsafe { msg_send![pboard, readObjectsForClasses: &*classes, options: &*only_files] };
        let mut files: Vec<_> = urls.map(|urls| urls.iter().filter_map(|url| resolved(&url)).collect()).unwrap_or_default();
        let extra = files.len().saturating_sub(super::SERVICE_FILES);
        files.truncate(super::SERVICE_FILES);
        if text.is_none() && url.is_none() && files.is_empty() {
            return;
        }
        if let Ok(mut held) = super::SERVICE.lock() {
            *held = Some((super::Service { text, url, files, extra, note: false }, std::time::Instant::now()));
        }
        let _ = app.emit_to("main", "quick:open", serde_json::json!({ "which": "task", "service": true }));
    }

    /// Once, from `setup` — on the main thread, inside launch's end, so a
    /// service that launched PiJu is served. The provider lives as long as
    /// the app.
    pub fn install(app: &tauri::AppHandle) {
        use tauri::Manager;

        if APP.set(app.clone()).is_err() {
            return;
        }
        // A rescan, so a fresh install's service shows without a logout —
        // once per version and install place: `services-version` in the
        // config dir says which, written only once the rescan went through.
        let marker = app.path().app_config_dir().ok().map(|dir| dir.join("services-version"));
        let exe = std::env::current_exe().map(|exe| exe.to_string_lossy().into_owned()).unwrap_or_default();
        let version = format!("{}\n{exe}", app.package_info().version);
        let rescan = marker.as_ref().is_some_and(|marker| std::fs::read_to_string(marker).ok().as_deref() != Some(version.as_str()));
        let mut done = false;
        crate::reminders::contained(|| {
            done = objc2::exception::catch(std::panic::AssertUnwindSafe(|| {
                let provider: Retained<Provider> = unsafe { msg_send![Provider::class(), new] };
                let port = if app.config().identifier == "com.piju.desktop.dev" { "PiJu Dev" } else { PORT };
                unsafe { NSRegisterServicesProvider(&provider, &NSString::from_str(port)) };
                std::mem::forget(provider);
                if rescan {
                    unsafe { NSUpdateDynamicServices() };
                }
            }))
            .is_ok();
        });
        if let Some(marker) = marker.filter(|_| rescan && done) {
            let _ = marker.parent().map(std::fs::create_dir_all);
            let _ = std::fs::write(marker, version);
        }
    }
}

/// The stored shortcuts, registered: each asks main for its quick window. A
/// key another app holds — or a plugin that would not start — is kept for
/// main to say; the app starts regardless.
#[cfg(desktop)]
fn install_shortcuts(app: &tauri::AppHandle) {
    use tauri::{Emitter, Manager};
    use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState};

    let mut bindings: Config = app
        .path()
        .app_config_dir()
        .map(|dir| Config::read(&dir.join("shortcuts.json")))
        .unwrap_or_default();
    let plugin = app.plugin(
        tauri_plugin_global_shortcut::Builder::new()
            .with_handler(|app, pressed, event| {
                if event.state != ShortcutState::Pressed {
                    return;
                }
                let which = {
                    let now = app.state::<Shortcuts>();
                    let now = now.0.lock().unwrap();
                    SHORTCUT_KINDS.into_iter().find(|which| {
                        now.0.get(which).and_then(|keys| keys.parse::<Shortcut>().ok()).as_ref() == Some(pressed)
                    })
                };
                match which {
                    // ⚠️ S3a: THE PASTEBOARD IS READ HERE, ON THE PRESS, AND
                    // NOWHERE ELSE — the whole of the feature's privacy rule.
                    // A failed read (nothing on it, an image rather than
                    // text) is not an error worth surfacing: quick add opens
                    // empty, the same as an ordinary ⌃⌥T.
                    Some("clipboard") => {
                        use tauri_plugin_clipboard_manager::ClipboardExt;

                        let prefill = app.clipboard().read_text().ok().map(|text| clip_capped(text));
                        let payload = serde_json::json!({ "which": "task", "prefill": prefill });
                        let _ = app.emit_to("main", "quick:open", payload);
                    }
                    Some(which) => {
                        let _ = app.emit_to("main", "quick:open", which);
                    }
                    None => {}
                }
            })
            .build(),
    );
    let started = plugin.is_ok();
    if let Err(error) = plugin {
        eprintln!("PiJu: global shortcuts are not available: {error}");
    }
    let mut problems = HashMap::new();
    // ⚠️ SO A DEFAULT DOES NOT REPORT `taken` AGAINST ITS OWN SIBLING. A
    // reader who long ago rebound "task" onto what is now the clipboard
    // shortcut's OWN default would otherwise see ⌃⌥V registered a second time
    // — `register()` answers `Err` for keys ALREADY held by this app's own
    // earlier-installed binding, which is not "another app holds these" at
    // all. Seen in iteration order, so a later kind sharing an earlier one's
    // keys is the one left unbound, silently: `SHORTCUT_KINDS` puts task and
    // note (customisable since Q2, so any collision is deliberate on the
    // reader's part) ahead of clipboard (new, and never the reader's doing).
    let mut claimed: HashMap<String, &'static str> = HashMap::new();
    for which in SHORTCUT_KINDS {
        let stored = bindings.get(which).cloned().unwrap_or_default();
        // A binding written by hand (or by an older build) that cannot be used is said as such.
        let Ok(keys) = canonical(&stored) else {
            eprintln!("PiJu: the stored {which} shortcut {stored} cannot be used");
            problems.insert(which.to_string(), "invalid");
            continue;
        };
        if !keys.is_empty() {
            if let Some(earlier) = claimed.get(&keys) {
                eprintln!("PiJu: the {which} shortcut {keys} already belongs to {earlier}; left unbound");
                bindings.set(which, String::new());
                continue;
            }
            claimed.insert(keys.clone(), which);
        }
        bindings.set(which, keys.clone());
        if keys.is_empty() {
            continue;
        }
        if !started {
            problems.insert(which.to_string(), "unavailable");
        } else if app.global_shortcut().register(keys.as_str()).is_err() {
            eprintln!("PiJu: the {which} shortcut {keys} is not registered");
            problems.insert(which.to_string(), "taken");
        }
    }
    *app.state::<Shortcuts>().0.lock().unwrap() = (bindings, problems);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_postit_label_names_a_real_note_and_nothing_else() {
        assert_eq!(postit_label(1, 700).as_deref(), Some("postit-1-700"));
        assert_eq!(postit_label(0, 700), None);
        assert_eq!(postit_label(1, 0), None);
        assert_eq!(postit_label(-1, 700), None);
        assert_eq!(postit_label(1, -5).as_deref(), Some("postit-1-n5"));
        assert_eq!(postit_label(1, i64::MIN), None);
        assert_eq!(postit_pair("postit-1-700"), Some((1, 700)));
        assert_eq!(postit_pair("postit-1-n5"), Some((1, -5)));
        for label in ["main", "pane", "postit-0-700", "postit-01-700", "postit-1-700-2", "postit-1-", "postit--1-700", "postit-1-x", "postit-1--5", "postit-1-n0", "postit-1-n05", "postit-1-n-5"] {
            assert_eq!(postit_pair(label), None, "{label}");
        }
    }

    #[test]
    fn a_stored_spot_counts_only_on_a_monitor_still_there() {
        let screens = [(0.0, 0.0, 1440.0, 900.0), (1440.0, -200.0, 1920.0, 1080.0)];
        assert!(on_a_monitor(&screens, 100.0, 100.0));
        assert!(on_a_monitor(&screens, 2000.0, -100.0));
        assert!(!on_a_monitor(&screens, 3400.0, 100.0));
        assert!(!on_a_monitor(&screens, 100.0, 950.0));
        assert!(!on_a_monitor(&[], 100.0, 100.0));
        // A monitor since removed: main's origin. No stored spot: the OS's choice.
        assert_eq!(postit_spot(&screens, Some((100.0, 100.0)), Some((5.0, 6.0))), Some((100.0, 100.0)));
        assert_eq!(postit_spot(&screens, Some((3400.0, 100.0)), Some((5.0, 6.0))), Some((5.0, 6.0)));
        assert_eq!(postit_spot(&screens, None, Some((5.0, 6.0))), None);
    }

    /// D4: main owns the database. A post-it window reaches no app command,
    /// the database least of all; main reaches every one the host registers.
    #[test]
    fn a_postit_window_is_refused_the_database_and_main_is_not() {
        use tauri::{Listener, Manager};

        let app = tauri::test::mock_builder()
            .manage(DatabaseConnections::default())
            .invoke_handler(tauri::generate_handler![sqlite_execute, close_pane, postit_emit])
            .build(tauri::generate_context!(test = true))
            .expect("mock app");
        let heard = std::sync::Arc::new(std::sync::Mutex::new(Vec::<String>::new()));
        let into = heard.clone();
        app.listen_any("postit:save", move |event| into.lock().unwrap().push(event.payload().to_owned()));
        let call = |label: &str, cmd: &str, body: serde_json::Value| {
            let webview = app.get_webview_window(label).unwrap_or_else(|| {
                tauri::WebviewWindowBuilder::new(&app, label, Default::default())
                    .build()
                    .unwrap()
            });
            tauri::test::get_ipc_response(
                &webview,
                tauri::webview::InvokeRequest {
                    cmd: cmd.into(),
                    callback: tauri::ipc::CallbackFn(0),
                    error: tauri::ipc::CallbackFn(1),
                    url: "tauri://localhost".parse().unwrap(),
                    body: tauri::ipc::InvokeBody::Json(body),
                    headers: Default::default(),
                    invoke_key: tauri::test::INVOKE_KEY.to_string(),
                },
            )
        };
        let none = serde_json::json!({});
        let refused = format!("{:?}", call("postit-1-700", "sqlite_execute", none.clone()).unwrap_err());
        assert!(refused.contains("not allowed"), "{refused}");
        let refused = format!("{:?}", call("postit-1-700", "close_pane", none.clone()).unwrap_err());
        assert!(refused.contains("not allowed"), "{refused}");
        let main = call("main", "close_pane", none.clone());
        assert!(main.is_ok(), "{main:?}");
        // Main reaches the database: what fails is the empty body, not the ACL.
        let main = format!("{:?}", call("main", "sqlite_execute", none.clone()).unwrap_err());
        assert!(!main.contains("not allowed"), "{main}");

        // A post-it speaks only for its own pair, and only in post-it events.
        let spoof = serde_json::json!({ "event": "postit:save", "payload": { "tenant": 2, "id": 9, "nonce": 1 } });
        let sent = call("postit-1-700", "postit_emit", spoof);
        assert!(sent.is_ok(), "{sent:?}");
        let heard_now = heard.lock().unwrap().clone();
        assert_eq!(heard_now.len(), 1);
        let payload: serde_json::Value = serde_json::from_str(&heard_now[0]).unwrap();
        assert_eq!((payload["tenant"].as_i64(), payload["id"].as_i64(), payload["nonce"].as_i64()), (Some(1), Some(700), Some(1)));
        let quit = serde_json::json!({ "event": "app:quit", "payload": {} });
        let refused = format!("{:?}", call("postit-1-700", "postit_emit", quit).unwrap_err());
        assert!(refused.contains("Not a post-it event"), "{refused}");
        let refused = format!("{:?}", call("main", "postit_emit", serde_json::json!({ "event": "postit:save", "payload": {} })).unwrap_err());
        assert!(refused.contains("not allowed"), "{refused}");
        // Its own window, and only its own: sized, pinned, read — never through a `core:window` grant.
        for (event, payload) in [
            ("postit:size", serde_json::json!({ "w": 320.0, "h": 32.0, "min": false })),
            ("postit:top", serde_json::json!({ "on": true })),
            ("postit:where", serde_json::json!({})),
        ] {
            let done = call("postit-1-700", "postit_emit", serde_json::json!({ "event": event, "payload": payload }));
            assert!(done.is_ok(), "{event}: {done:?}");
        }
        let refused = format!("{:?}", call("postit-1-700", "postit_emit", serde_json::json!({ "event": "postit:size", "payload": { "w": 1e9, "h": 32.0 } })).unwrap_err());
        assert!(refused.contains("Not a size"), "{refused}");
    }

    /// S3b: Services "Add to PiJu" — the plist names it, the provider answers
    /// its selector from the PASSED pasteboard (never the general one), capped
    /// as S3a's, and is installed from `setup`.
    #[cfg(target_os = "macos")]
    #[test]
    fn s3b_the_services_provider_reads_only_the_passed_pasteboard_capped() {
        let plist = include_str!("../Info.plist");
        let entry = &plist[plist.find("<key>NSServices</key>").expect("Info.plist has NSServices")..];
        for needed in [
            "<string>addToPiju</string>", "<string>Add to PiJu</string>", "<string>NSStringPboardType</string>", "<string>public.utf8-plain-text</string>",
            "<string>public.url</string>", "<string>NSURLPboardType</string>", "<string>public.html</string>",
            "<string>public.file-url</string>", "<string>NSFilenamesPboardType</string>", "<key>NSRequiredContext</key>",
        ] {
            assert!(entry.contains(needed), "NSServices lacks {needed}");
        }

        let lib = include_str!("lib.rs");
        let code = &lib[..lib.find("#[cfg(test)]\nmod tests").unwrap()];
        let provider = &code[code.find("mod services {").unwrap()..code.find("fn install_shortcuts(").unwrap()];
        assert!(provider.contains("#[unsafe(method(addToPiju:userData:error:))]"));
        // "New PiJu Note": its own item and selector, text only.
        assert!(entry.contains("<string>newPijuNote</string>") && entry.contains("<string>New PiJu Note</string>"));
        assert!(provider.contains("#[unsafe(method(newPijuNote:userData:error:))]") && provider.contains("received(pboard, true)"));
        assert!(include_str!("../Info.dev.plist").contains("<key>NSMessage</key><string>newPijuNote</string>"));
        assert!(provider.contains("fn add_to_piju(&self, pboard: &AnyObject, _data: Option<&NSString>, _error: *mut *mut NSString)"));
        assert!(provider.contains("msg_send![from, stringForType:") && provider.contains("string(pboard, \"public.utf8-plain-text\")"), "reads the pasteboard it was passed");
        assert!(provider.contains("string(pboard, \"public.url\")") && provider.contains("string(pboard, \"public.html\")"), "a link as a link");
        assert!(provider.contains("msg_send![pboard, readObjectsForClasses:") && provider.contains("NSPasteboardURLReadingFileURLsOnlyKey"), "Finder's files");
        assert!(provider.contains("filter_map(|url| resolved(&url))") && provider.contains("msg_send![url, filePathURL]"), "reference URLs resolved to paths");
        assert!(!provider.contains("generalPasteboard"), "never the general pasteboard");
        assert!(provider.contains("map(super::clip_capped)"), "capped at S3a's 64 KB");
        assert!(provider.contains(".filter(|url| url.len() <= super::CLIPBOARD_CAP)"), "L2: a capped address refused");
        assert!(provider.contains("filter(|_| rescan && done)"), "L5: the marker only once the rescan went through");
        assert!(provider.contains("files.truncate(super::SERVICE_FILES)") && provider.contains("let extra ="));
        assert!(provider.contains("objc2::exception::catch") && provider.contains("contained("), "exceptions and panics held");
        assert!(provider.contains("std::mem::forget(provider)"), "the provider lives as long as the app");
        // H1: registered under the plist's port, never NSApp's process name.
        assert!(provider.contains("NSRegisterServicesProvider(&provider, &NSString::from_str(port))"));
        assert!(!provider.contains("setServicesProvider"));
        let port = &entry[entry.find("<key>NSPortName</key>").unwrap()..];
        let port = &port[port.find("<string>").unwrap() + 8..port.find("</string>").unwrap()];
        assert_eq!(port, services::PORT);
        let dev_plist = include_str!("../Info.dev.plist");
        assert!(dev_plist.contains("<key>NSPortName</key><string>PiJu Dev</string>"));
        assert!(provider.contains("if rescan {"), "L4: the rescan once per version");
        assert!(lib[lib.rfind(".setup(|app| {").unwrap()..].contains("services::install(app.handle());"));
        assert_eq!(CLIPBOARD_CAP, 64 * 1024);
        // L5: the menu item in Italian and Spanish, bundled per lproj.
        let conf = include_str!("../tauri.conf.json");
        assert!(conf.contains(r#""Resources/it.lproj/ServicesMenu.strings": "lproj/it.lproj/ServicesMenu.strings""#));
        assert!(conf.contains(r#""Resources/es.lproj/ServicesMenu.strings": "lproj/es.lproj/ServicesMenu.strings""#));
        assert!(include_str!("../lproj/it.lproj/ServicesMenu.strings").contains(r#""Add to PiJu" = "Aggiungi a PiJu";"#));
        assert!(include_str!("../lproj/es.lproj/ServicesMenu.strings").contains(r#""Add to PiJu" = "Añadir a PiJu";"#));
        assert!(include_str!("../lproj/it.lproj/ServicesMenu.strings").contains(r#""New PiJu Note" = "Nuova nota PiJu";"#));
        assert!(include_str!("../lproj/es.lproj/ServicesMenu.strings").contains(r#""New PiJu Note" = "Nueva nota de PiJu";"#));
    }

    /// S3b M2: held Services text older than five minutes is never handed over.
    #[test]
    fn s3b_held_service_text_expires_after_five_minutes() {
        use std::time::{Duration, Instant};

        let at = Instant::now();
        let held = || Some(("Call the plumber".to_string(), at));
        assert_eq!(fresh(held(), at).as_deref(), Some("Call the plumber"));
        assert_eq!(fresh(held(), at + SERVICE_TTL).as_deref(), Some("Call the plumber"));
        assert_eq!(fresh(held(), at + SERVICE_TTL + Duration::from_secs(1)), None);
        assert_eq!(fresh::<String>(None, at), None);
        assert_eq!(SERVICE_TTL, Duration::from_secs(300));
    }

    /// S3b: a link arrives as a link — the URL type itself, or a selection's first href.
    #[test]
    fn s3b_a_services_link_is_an_http_address_or_the_first_href() {
        assert_eq!(web_url(" https://example.com/a?b=1 ").as_deref(), Some("https://example.com/a?b=1"));
        assert_eq!(web_url("file:///etc/passwd"), None);
        assert_eq!(web_url("javascript:alert(1)"), None);
        assert_eq!(web_url("https://example.com/a b"), None);
        assert_eq!(
            href_in(r#"<p>Read <a href="mailto:x@y.z">me</a> and <a class="x" href="https://example.com/?a=1&amp;b=2">this</a></p>"#).as_deref(),
            Some("https://example.com/?a=1&b=2"),
        );
        assert_eq!(href_in("<a href='http://example.com/'>x</a>").as_deref(), Some("http://example.com/"));
        assert_eq!(href_in("<p>no link</p>"), None);
        assert_eq!(href_in("<a href=\"https://broken"), None);
    }

    /// S3b: Finder hands over FILE REFERENCE URLs (`file:///.file/id=…`);
    /// `services::resolved` turns one back into the file's own path.
    #[cfg(target_os = "macos")]
    #[test]
    fn s3b_a_finder_reference_url_resolves_to_its_path() {
        use objc2::rc::Retained;
        use objc2::runtime::AnyObject;
        use objc2::{class, msg_send};
        use objc2_foundation::NSString;

        let root = std::env::temp_dir().join(format!("piju-s3b-ref-{}", std::process::id()));
        fs::create_dir_all(&root).unwrap();
        fs::write(root.join("plan.pdf"), b"%PDF-1.4").unwrap();
        let file = root.join("plan.pdf").canonicalize().unwrap();
        let path = NSString::from_str(file.to_str().unwrap());
        let url: Retained<AnyObject> = unsafe { msg_send![class!(NSURL), fileURLWithPath: &*path] };
        let reference: Retained<AnyObject> = unsafe { msg_send![&*url, fileReferenceURL] };
        let described: Retained<NSString> = unsafe { msg_send![&*reference, absoluteString] };
        assert!(described.to_string().starts_with("file:///.file/id="), "{described}");
        // The bug: that string read as a path names `/.file/id=…`, not the file.
        assert!(url::Url::parse(&described.to_string()).unwrap().to_file_path().unwrap().starts_with("/.file"));
        assert_eq!(services::resolved(&reference), Some(file.clone()));
        assert_eq!(services::resolved(&url), Some(file));
        fs::remove_dir_all(&root).unwrap();
    }

    /// S3b: Finder's files — only NAMES leave at the take, refused ones
    /// named, the 50 MB total kept; only the kept ones are read, later.
    #[test]
    fn s3b_finder_files_are_named_then_only_the_kept_ones_read() {
        let root = std::env::temp_dir().join(format!("piju-s3b-{}", std::process::id()));
        fs::create_dir_all(root.join("folder")).unwrap();
        fs::write(root.join("plan.pdf"), b"%PDF-1.4").unwrap();
        fs::write(root.join("notes.txt"), b"notes").unwrap();
        // Sparse: 20 MB each without writing them. Two fit the 50 MB, the third does not.
        for name in ["a.mov", "b.mov", "c.mov"] {
            fs::File::create(root.join(name)).unwrap().set_len(20 * 1024 * 1024).unwrap();
        }
        let paths = ["plan.pdf", "folder", "missing.txt", "notes.txt", "a.mov", "b.mov", "c.mov"].map(|name| root.join(name));

        let (taken, kept) = listed(Service { text: None, url: None, files: paths.to_vec(), extra: 3, note: false });
        assert_eq!(taken.files, ["plan.pdf", "notes.txt", "a.mov", "b.mov"]);
        assert_eq!(taken.refused, ["folder", "missing.txt"]);
        assert_eq!(taken.over, ["c.mov"]);
        assert_eq!(taken.extra, 3);
        let json = serde_json::to_string(&taken).unwrap();
        assert!(!json.contains(root.to_str().unwrap()), "no path reaches the webview: {json}");

        // The reader removed notes.txt and the films: only plan.pdf is read.
        let read = read_kept(kept, &["plan.pdf".to_string()]);
        assert_eq!(read.files.len(), 1);
        assert_eq!(read.files[0].name, "plan.pdf");
        assert!(read.refused.is_empty());
        fs::remove_dir_all(&root).unwrap();
        assert_eq!((SERVICE_FILES, SERVICE_TOTAL), (10, 50 * 1024 * 1024));
    }

    /// M3: a FIFO is refused at once — opened non-blocking, refused on `fstat` — never read.
    #[cfg(target_os = "macos")]
    #[test]
    fn an_attachment_read_refuses_a_fifo_without_blocking() {
        let root = std::env::temp_dir().join(format!("piju-fifo-{}", std::process::id()));
        fs::create_dir_all(&root).unwrap();
        let fifo = root.join("pipe.pdf");
        let c_path = std::ffi::CString::new(fifo.to_str().unwrap()).unwrap();
        assert_eq!(unsafe { libc::mkfifo(c_path.as_ptr(), 0o600) }, 0);
        let (sent, heard) = std::sync::mpsc::channel();
        let reading = fifo.clone();
        std::thread::spawn(move || { let _ = sent.send(read_and_encode_attachment(&reading).is_err()); });
        assert_eq!(heard.recv_timeout(std::time::Duration::from_secs(2)), Ok(true), "refused, and at once");
        fs::remove_dir_all(&root).unwrap();
    }

    /// A capability file tauri.conf.json does not list is never applied: its window gets no permissions at all.
    #[test]
    fn every_capability_file_is_enabled() {
        let root = Path::new(env!("CARGO_MANIFEST_DIR"));
        let conf = fs::read_to_string(root.join("tauri.conf.json")).unwrap();
        for entry in fs::read_dir(root.join("capabilities")).unwrap() {
            let name = entry.unwrap().file_name().into_string().unwrap();
            let Some(id) = name.strip_suffix(".json") else { continue };
            assert!(conf.contains(&format!("\"{id}\"")), "capabilities/{name} is not in tauri.conf.json's list");
        }
    }

    /// Every command `run()` registers is in the manifest and granted only to its window.
    #[test]
    fn main_is_granted_every_registered_command() {
        let root = Path::new(env!("CARGO_MANIFEST_DIR"));
        let lib = fs::read_to_string(root.join("src/lib.rs")).unwrap();
        let build = fs::read_to_string(root.join("build.rs")).unwrap();
        let main = fs::read_to_string(root.join("capabilities/default.json")).unwrap();
        let tray = fs::read_to_string(root.join("capabilities/tray.json")).unwrap();
        let from = lib.find("generate_handler![\n            release::").expect("run()'s handler list");
        let list = &lib[from..from + lib[from..].find(']').unwrap()];
        let names: Vec<&str> = list
            .split(|c: char| c == '[' || c == ',' || c.is_whitespace())
            .map(|name| {
                name.trim_start_matches("release::")
                    .trim_start_matches("reminders_import::")
                    .trim_start_matches("reminders::")
                    .trim_start_matches("calendars::")
                    .trim_start_matches("spotlight::")
            })
            .filter(|name| !name.is_empty() && *name != "generate_handler!")
            .collect();
        assert_eq!(names.len(), 78, "{names:?}");
        let about = fs::read_to_string(root.join("capabilities/about.json")).unwrap();
        for name in names {
            assert!(build.contains(&format!("\"{name}\"")), "{name} is not in build.rs's manifest");
            // Emit commands, the tray commands and the About window's updater are their windows' alone:
            // main only reads the metadata and peeks at the feed.
            let about_only = name.starts_with("release_") && name != "release_metadata" && name != "release_peek";
            let granted = main.contains(&format!("\"allow-{}\"", name.replace('_', "-")));
            assert_eq!(granted, !name.ends_with("_emit") && !name.starts_with("tray_") && !about_only, "main's grant of {name}");
            if about_only {
                assert!(about.contains(&format!("\"allow-{}\"", name.replace('_', "-"))), "the About window's grant of {name}");
            }
            if name.starts_with("tray_") {
                assert!(tray.contains(&format!("\"allow-{}\"", name.replace('_', "-"))), "tray's grant of {name}");
            }
        }
        // `window.print()` is Tauri's shim for `plugin:webview|print` on macOS (D7's Print).
        assert!(main.contains("\"core:webview:allow-print\""), "main may print");
        // An unscoped `opener:allow-open-path` allows NO path: every open was refused.
        assert!(
            main.contains(r#"{ "identifier": "opener:allow-open-path", "allow": [{ "path": "$APPCACHE/attachments/**" }] }"#),
            "open_path must be scoped to the attachment cache",
        );
        // S1a: the Calendars privacy pane, by its exact URL and nothing wider.
        assert!(main.contains(r#"{ "url": "x-apple.systempreferences:com.apple.preference.security?Privacy_Calendars" }"#));
        let postit = fs::read_to_string(root.join("capabilities/postit.json")).unwrap();
        assert_eq!(postit.matches("\"allow-").count(), 1, "a post-it window is granted an app command");
        assert!(postit.contains("\"allow-postit-emit\""));
        assert!(!postit.contains("core:event:allow-emit"), "a post-it window may reach main only through postit_emit");
        assert!(!postit.contains("core:window"), "a core:window grant could name any window: a post-it sizes, pins, drags and closes itself through postit_emit");
        assert!(!main.contains("postit-*"), "main's capability names no post-it window");
        let quick = fs::read_to_string(root.join("capabilities/quick.json")).unwrap();
        assert_eq!(quick.matches("\"allow-").count(), 1, "the quick window is granted an app command");
        assert!(quick.contains("\"allow-quick-emit\""));
        assert!(!quick.contains("core:event:allow-emit"), "the quick window may reach main only through quick_emit");
        let task = fs::read_to_string(root.join("capabilities/task.json")).unwrap();
        assert_eq!(task.matches("\"allow-").count(), 1, "a task window is granted an app command");
        assert!(task.contains("\"allow-task-emit\""));
        assert!(!task.contains("core:event:allow-emit"), "a task window may reach main only through task_emit");
        assert!(!task.contains("opener:default") && !task.contains("open-path") && !task.contains("reveal"), "a task window opens web links, never paths");
        assert!(!task.contains("core:window"), "a core:window grant could name any window: a task window titles and closes itself through task_emit");
        assert!(!main.contains("task-*"), "main's capability names no task window");
        let note = fs::read_to_string(root.join("capabilities/note.json")).unwrap();
        assert_eq!(note.matches("\"allow-").count(), 1, "a note window is granted an app command");
        assert!(note.contains("\"allow-note-emit\""));
        assert!(!note.contains("core:event:allow-emit") && !note.contains("core:window"), "a note window reaches main only through note_emit");
        assert!(!note.contains("opener:default") && !note.contains("open-path") && !note.contains("reveal"), "a note window opens web links, never paths");
        assert!(!main.contains("note-*"), "main's capability names no note window");
        assert_eq!(about.matches("\"allow-").count(), 7, "the About window is granted its emit and the release commands, nothing more");
        assert!(about.contains("\"allow-about-emit\""));
        assert!(about.contains("\"allow-release-check\"") && about.contains("\"allow-release-restart\""), "the About window runs the updater itself");
        assert!(!about.contains("core:event:allow-emit") && !about.contains("core:window"), "the About window reaches main only through about_emit");
    }

    /// Centred's task window: labelled by its pair like a post-it, never mistaken for one.
    #[test]
    fn a_task_window_label_names_a_real_task_and_nothing_else() {
        assert_eq!(pair_label("task", 1, 700).as_deref(), Some("task-1-700"));
        assert_eq!(pair_label("task", 1, -5).as_deref(), Some("task-1-n5"));
        assert_eq!(pair_label("task", 0, 700), None);
        assert_eq!(label_pair("task", "task-1-700"), Some((1, 700)));
        assert_eq!(label_pair("task", "task-1-n5"), Some((1, -5)));
        for label in ["main", "postit-1-700", QUICK_TASK, "taskx-1-700", "task-1-", "task-01-700", "task-1-700-2"] {
            assert_eq!(label_pair("task", label), None, "{label}");
        }
        assert_eq!(label_pair("postit", "task-1-700"), None);
    }

    /// A task window reaches no app command, the database least of all, and
    /// speaks to main only through `task_emit`, as its own pair.
    #[test]
    fn a_task_window_is_refused_the_database_and_speaks_only_as_itself() {
        use tauri::{Listener, Manager};

        let app = tauri::test::mock_builder()
            .manage(DatabaseConnections::default())
            .invoke_handler(tauri::generate_handler![sqlite_execute, task_open, postit_emit, quick_emit, task_emit, note_open, note_emit])
            .build(tauri::generate_context!(test = true))
            .expect("mock app");
        let heard = std::sync::Arc::new(std::sync::Mutex::new(Vec::<String>::new()));
        let into = heard.clone();
        app.listen_any("task:call", move |event| into.lock().unwrap().push(event.payload().to_owned()));
        let call = |label: &str, cmd: &str, body: serde_json::Value| {
            let webview = app.get_webview_window(label).unwrap_or_else(|| {
                tauri::WebviewWindowBuilder::new(&app, label, Default::default())
                    .build()
                    .unwrap()
            });
            tauri::test::get_ipc_response(
                &webview,
                tauri::webview::InvokeRequest {
                    cmd: cmd.into(),
                    callback: tauri::ipc::CallbackFn(0),
                    error: tauri::ipc::CallbackFn(1),
                    url: "tauri://localhost".parse().unwrap(),
                    body: tauri::ipc::InvokeBody::Json(body),
                    headers: Default::default(),
                    invoke_key: tauri::test::INVOKE_KEY.to_string(),
                },
            )
        };
        let none = serde_json::json!({});
        for cmd in ["sqlite_execute", "task_open", "postit_emit", "quick_emit"] {
            let refused = format!("{:?}", call("task-1-700", cmd, none.clone()).unwrap_err());
            assert!(refused.contains("not allowed"), "{cmd}: {refused}");
        }
        let spoof = serde_json::json!({ "event": "task:call", "payload": { "tenant": 2, "id": 9, "nonce": 4 } });
        let sent = call("task-1-700", "task_emit", spoof.clone());
        assert!(sent.is_ok(), "{sent:?}");
        let heard_now = heard.lock().unwrap().clone();
        assert_eq!(heard_now.len(), 1);
        let payload: serde_json::Value = serde_json::from_str(&heard_now[0]).unwrap();
        assert_eq!((payload["tenant"].as_i64(), payload["id"].as_i64(), payload["nonce"].as_i64()), (Some(1), Some(700), Some(4)));
        let quit = serde_json::json!({ "event": "app:quit", "payload": {} });
        let refused = format!("{:?}", call("task-1-700", "task_emit", quit).unwrap_err());
        assert!(refused.contains("Not a task window event"), "{refused}");
        for label in ["main", "postit-1-700"] {
            let refused = format!("{:?}", call(label, "task_emit", spoof.clone()).unwrap_err());
            assert!(refused.contains("not allowed"), "{label}: {refused}");
        }

        // Its title and its end are its own: another task window is untouched.
        let other = call("task-1-701", "task_emit", serde_json::json!({ "event": "task:title", "payload": { "title": "Other" } }));
        assert!(other.is_ok(), "{other:?}");
        let titled = call("task-1-700", "task_emit", serde_json::json!({ "event": "task:title", "payload": { "title": "Run it twice" } }));
        assert!(titled.is_ok(), "{titled:?}");
        // (The mock runtime keeps no title to read back; `task_emit` sets it on `window`, the caller.)
        let closed = call("task-1-700", "task_emit", serde_json::json!({ "event": "task:closed", "payload": {} }));
        assert!(closed.is_ok(), "{closed:?}");
        assert!(app.get_webview_window("task-1-701").is_some(), "one window's close took another");

        // A note window: the same rules under its own kind, and neither speaks as the other.
        app.listen_any("note:call", {
            let into = heard.clone();
            move |event| into.lock().unwrap().push(event.payload().to_owned())
        });
        for cmd in ["sqlite_execute", "note_open", "task_emit"] {
            let refused = format!("{:?}", call("note-1-9", cmd, none.clone()).unwrap_err());
            assert!(refused.contains("not allowed"), "{cmd}: {refused}");
        }
        let asked = call("note-1-9", "note_emit", serde_json::json!({ "event": "note:call", "payload": { "tenant": 2, "id": 3 } }));
        assert!(asked.is_ok(), "{asked:?}");
        let payload: serde_json::Value = serde_json::from_str(heard.lock().unwrap().last().unwrap()).unwrap();
        assert_eq!((payload["tenant"].as_i64(), payload["id"].as_i64()), (Some(1), Some(9)));
        let refused = format!("{:?}", call("note-1-9", "note_emit", spoof.clone()).unwrap_err());
        assert!(refused.contains("Not a note window event"), "{refused}");
        let refused = format!("{:?}", call("task-1-701", "note_emit", serde_json::json!({ "event": "note:call", "payload": {} })).unwrap_err());
        assert!(refused.contains("not allowed"), "{refused}");
    }

    /// A drop on a task window: read by the upload's own rules, never more than
    /// `SERVICE_FILES`, and what is not read is named, never pathed.
    #[test]
    fn a_task_window_drop_is_read_by_rust_and_names_no_path() {
        let root = std::env::temp_dir().join(format!("piju-task-drop-{}", std::process::id()));
        fs::create_dir_all(&root).unwrap();
        let good = root.join("notes.txt");
        fs::write(&good, b"hello").unwrap();
        let mut paths = vec![good.clone(), root.join("gone.pdf")];
        paths.extend((0..SERVICE_FILES).map(|_| good.clone()));
        let read = task_dropped(&paths);
        let files = read["files"].as_array().unwrap();
        assert_eq!(files.len(), SERVICE_FILES - 1);
        assert_eq!((files[0]["name"].as_str(), files[0]["contentsBase64"].as_str()), (Some("notes.txt"), Some("aGVsbG8=")));
        let refused: Vec<&str> = read["refused"].as_array().unwrap().iter().map(|name| name.as_str().unwrap()).collect();
        assert_eq!(refused.len(), 3);
        assert_eq!(refused[0], "gone.pdf");
        assert!(!read.to_string().contains(root.to_str().unwrap()), "a path reached main");
        fs::remove_dir_all(&root).unwrap();
    }

    /// Defect 2: the drag ring Rust forwards for a task window's own
    /// `dragenter`/`dragleave` must go to `label` — the window the drag is
    /// actually over — and never to `"main"` or every open task window,
    /// or a drag over one task would paint another's ring (or nobody's).
    #[test]
    fn task_window_drag_ring_events_are_emitted_to_the_calling_window_only() {
        let root = Path::new(env!("CARGO_MANIFEST_DIR"));
        let lib = fs::read_to_string(root.join("src/lib.rs")).unwrap();
        for (variant, event) in [("DragDropEvent::Enter", "task:dragenter"), ("DragDropEvent::Leave", "task:dragleave")] {
            let arm = lib.find(variant).unwrap_or_else(|| panic!("no {variant} arm in on_run_event"));
            let body = &lib[arm..arm + 400.min(lib.len() - arm)];
            assert!(body.contains(&format!("emit_to(label.as_str(), \"{event}\"")), "{variant} must emit_to(label…): {body}");
            assert!(!body.contains("emit_to(\"main\""), "{variant} must not go to main: {body}");
        }
    }

    /// Q1: the quick window reaches no app command, the database least of all,
    /// and speaks to main only through `quick_emit`, under its own label.
    #[test]
    fn the_quick_window_is_refused_the_database_and_speaks_only_as_itself() {
        use tauri::{Listener, Manager};

        let app = tauri::test::mock_builder()
            .manage(DatabaseConnections::default())
            .invoke_handler(tauri::generate_handler![sqlite_execute, quick_open, postit_emit, quick_emit])
            .build(tauri::generate_context!(test = true))
            .expect("mock app");
        let heard = std::sync::Arc::new(std::sync::Mutex::new(Vec::<String>::new()));
        let into = heard.clone();
        app.listen_any("quick:call", move |event| into.lock().unwrap().push(event.payload().to_owned()));
        let call = |label: &str, cmd: &str, body: serde_json::Value| {
            let webview = app.get_webview_window(label).unwrap_or_else(|| {
                tauri::WebviewWindowBuilder::new(&app, label, Default::default())
                    .build()
                    .unwrap()
            });
            tauri::test::get_ipc_response(
                &webview,
                tauri::webview::InvokeRequest {
                    cmd: cmd.into(),
                    callback: tauri::ipc::CallbackFn(0),
                    error: tauri::ipc::CallbackFn(1),
                    url: "tauri://localhost".parse().unwrap(),
                    body: tauri::ipc::InvokeBody::Json(body),
                    headers: Default::default(),
                    invoke_key: tauri::test::INVOKE_KEY.to_string(),
                },
            )
        };
        let none = serde_json::json!({});
        for cmd in ["sqlite_execute", "quick_open", "postit_emit"] {
            let refused = format!("{:?}", call(QUICK_TASK, cmd, none.clone()).unwrap_err());
            assert!(refused.contains("not allowed"), "{cmd}: {refused}");
        }
        let spoof = serde_json::json!({ "payload": { "label": "main", "method": "create", "nonce": 3 } });
        let sent = call(QUICK_TASK, "quick_emit", spoof.clone());
        assert!(sent.is_ok(), "{sent:?}");
        let heard_now = heard.lock().unwrap().clone();
        assert_eq!(heard_now.len(), 1);
        let payload: serde_json::Value = serde_json::from_str(&heard_now[0]).unwrap();
        assert_eq!((payload["label"].as_str(), payload["nonce"].as_i64()), (Some(QUICK_TASK), Some(3)));
        for label in ["main", "postit-1-700"] {
            let refused = format!("{:?}", call(label, "quick_emit", spoof.clone()).unwrap_err());
            assert!(refused.contains("not allowed"), "{label}: {refused}");
        }
        // `quick-*` is granted the command; only the task window may speak (⌃⌥N opens a post-it).
        let refused = format!("{:?}", call("quick-other", "quick_emit", spoof).unwrap_err());
        assert!(refused.contains("Not a quick window"), "{refused}");
    }

    #[test]
    fn the_only_quick_window_is_the_tasks() {
        assert_eq!(quick_window("task").map(|w| (w.0, w.1)), Some((QUICK_TASK, "quick.html")));
        assert_eq!(quick_window("note"), None);
        assert_eq!(quick_window("pane"), None);
    }

    /// Q2: `shortcut_set`'s core, over a fake plugin and a fake disk.
    #[test]
    fn a_shortcut_moves_only_once_the_new_keys_are_held_and_saved() {
        use std::cell::RefCell;

        let log = RefCell::new(Vec::<String>::new());
        let fresh = |problems: &[(&str, &'static str)]| {
            Mutex::new((
                Config::default(),
                problems.iter().map(|(which, why)| (which.to_string(), *why)).collect::<HashMap<_, _>>(),
            ))
        };
        let run = |state: &Mutex<ShortcutsNow>, which: &str, keys: &str, free: bool, saves: bool, lets_go: bool| {
            log.borrow_mut().clear();
            let answer = set_shortcut(
                state,
                which,
                keys,
                |new| {
                    log.borrow_mut().push(format!("+{new}"));
                    if free { Ok(()) } else { Err("held".into()) }
                },
                |gone| {
                    log.borrow_mut().push(format!("-{gone}"));
                    if lets_go { Ok(()) } else { Err("stuck".into()) }
                },
                |bindings| {
                    log.borrow_mut().push(format!("save {}", bindings.note));
                    if saves { Ok(()) } else { Err("disk full".into()) }
                },
            );
            (answer, log.borrow().clone())
        };
        let s = |all: &[&str]| all.iter().map(|one| one.to_string()).collect::<Vec<_>>();

        // A rebind: new keys held, saved, then the old ones let go — in that order.
        let state = fresh(&[]);
        assert_eq!(
            run(&state, "note", "Ctrl+Alt+M", true, true, true),
            (Ok(()), s(&["+control+alt+KeyM", "save control+alt+KeyM", "-control+alt+KeyN"]))
        );
        assert_eq!(state.lock().unwrap().0.note, "control+alt+KeyM");
        // The keys it already has, however they are spelled: nothing to do.
        assert_eq!(run(&state, "note", "Alt+Control+KeyM", true, true, true), (Ok(()), s(&[])));
        // Another PiJu shortcut's keys, however spelled.
        assert_eq!(run(&state, "note", "Ctrl+Alt+T", true, true, true), (Err("same"), s(&[])));

        // S3a LOW-3: task moved onto the clipboard shortcut's own default —
        // refused the same way, not registered a second time.
        let state = fresh(&[]);
        assert_eq!(run(&state, "task", "Ctrl+Alt+V", true, true, true), (Err("same"), s(&[])));

        // Re-recording the default, spelled the way the settings row records it.
        let state = fresh(&[]);
        assert_eq!(run(&state, "task", "Ctrl+Alt+KeyT", true, true, true), (Ok(()), s(&[])));

        // Taken: nothing saved, the old binding stays.
        assert_eq!(run(&state, "note", "Ctrl+Alt+M", false, true, true), (Err("taken"), s(&["+control+alt+KeyM"])));
        assert_eq!(state.lock().unwrap().0.note, "control+alt+KeyN");

        // Not saved: the new keys are let go again, the old binding stays.
        assert_eq!(
            run(&state, "note", "Ctrl+Alt+M", true, false, true),
            (Err("unsaved"), s(&["+control+alt+KeyM", "save control+alt+KeyM", "-control+alt+KeyM"]))
        );
        assert_eq!(state.lock().unwrap().0.note, "control+alt+KeyN");

        // Turned off.
        assert_eq!(run(&state, "note", "", true, true, true), (Ok(()), s(&["save ", "-control+alt+KeyN"])));
        assert_eq!(state.lock().unwrap().0.note, "");

        // Keys another app held at launch: tried again, nothing of ours to let go, and no longer said.
        let state = fresh(&[("note", "taken")]);
        assert_eq!(
            run(&state, "note", "Ctrl+Alt+N", true, true, true),
            (Ok(()), s(&["+control+alt+KeyN", "save control+alt+KeyN"]))
        );
        assert!(state.lock().unwrap().1.is_empty());

        // Old keys that will not let go: said, and kept as a problem.
        let state = fresh(&[]);
        assert_eq!(run(&state, "note", "Ctrl+Alt+M", true, true, false).0, Ok(()));
        assert_eq!(state.lock().unwrap().1.get("note"), Some(&"taken"));
    }

    #[test]
    fn keys_need_two_modifiers_and_never_the_menus() {
        assert_eq!(canonical(""), Ok(String::new()));
        assert_eq!(canonical("Ctrl+Alt+N"), Ok("control+alt+KeyN".into()));
        assert_eq!(canonical("Super+Shift+KeyK"), Ok("shift+super+KeyK".into()));
        for everyday in ["KeyN", "Shift+KeyN", "Super+KeyC", "Ctrl+KeyV", "Alt+KeyE"] {
            assert_eq!(canonical(everyday), Err("modifier"), "{everyday}");
        }
        for menu in ["CmdOrCtrl+Shift+Z", "CmdOrCtrl+Shift+N", "CmdOrCtrl+Shift+H", "Super+Alt+H"] {
            assert_eq!(canonical(menu), Err("reserved"), "{menu}");
        }
        assert_eq!(canonical("Ctrl+Nope"), Err("invalid"));
        // The defaults are stored the way a recorded key is.
        let defaults = Config::default();
        assert_eq!(canonical(&defaults.task), Ok(defaults.task.clone()));
        assert_eq!(canonical(&defaults.note), Ok(defaults.note.clone()));
    }

    #[test]
    fn the_stored_shortcuts_fall_back_to_the_defaults() {
        let dir = std::env::temp_dir().join(format!("piju-shortcuts-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let file = dir.join("shortcuts.json");
        assert_eq!(Config::read(&file), Config::default());
        fs::write(&file, r#"{"note":""}"#).unwrap();
        assert_eq!(Config::read(&file), Config { note: "".into(), ..Config::default() });
        // Q3: the focus alerts, on unless turned off.
        assert!(Config::default().focus_alerts);
        fs::write(&file, r#"{"focus_alerts":false}"#).unwrap();
        assert_eq!(Config::read(&file), Config { focus_alerts: false, ..Config::default() });
        fs::write(&file, "not json").unwrap();
        assert_eq!(Config::read(&file), Config::default());
        // Written whole, and read back as written.
        let mine = Config { task: "shift+super+KeyK".into(), note: "".into(), focus_alerts: false, ..Config::default() };
        mine.write(&dir).unwrap();
        assert_eq!(Config::read(&file), mine);
        assert!(!dir.join("shortcuts.json.tmp").exists());
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn s3a_the_clipboard_is_capped_at_64kb_on_a_char_boundary() {
        let short = "hello".to_string();
        assert_eq!(clip_capped(short.clone()), short);

        // Exactly at the cap: untouched.
        let exact = "x".repeat(CLIPBOARD_CAP);
        assert_eq!(clip_capped(exact.clone()).len(), CLIPBOARD_CAP);

        // Past it: cut down TO the cap, in bytes.
        let long = "x".repeat(CLIPBOARD_CAP + 500);
        assert_eq!(clip_capped(long).len(), CLIPBOARD_CAP);

        // A multi-byte character sitting on the cut point is never split —
        // the result is always valid UTF-8, and no longer than the cap.
        let multibyte = "é".repeat(CLIPBOARD_CAP); // 2 bytes each: well past the cap
        let cut = clip_capped(multibyte);
        assert!(cut.len() <= CLIPBOARD_CAP);
        assert!(cut.is_char_boundary(cut.len()));
        assert!(cut.chars().all(|c| c == 'é'));
    }

    #[test]
    fn the_tray_says_the_countdown_and_nothing_once_it_ends() {
        assert_eq!(tray_text("Focus 24:13"), (Some("Focus 24:13".into()), "PiJu · Focus 24:13".into()));
        assert_eq!(tray_text(""), (Some(String::new()), "PiJu".into()));
    }

    /// Q3: Rust's tick — the title follows it; each phase's end is said once,
    /// never when turned off, never long after the fact, and never again after
    /// a relaunch (its keys are what `Config` keeps on disk).
    #[test]
    fn a_phase_end_is_said_once_fresh_and_only_when_wanted() {
        const MIN: u64 = 60_000;
        let t0 = 1_800_000_000_000;
        let run = FocusSchedule {
            token: "tok".into(),
            focus_ends_at: t0 + 25 * MIN,
            break_ends_at: t0 + 30 * MIN,
            focus_word: "Focus".into(),
            break_word: "Break".into(),
            title: "Focus".into(),
            focus_done: "Run finished.".into(),
            break_over: "Break over.".into(),
        };
        let said = |text: &str| Some(Some(("Focus".to_string(), text.to_string())));
        let mut told = Vec::new();

        assert_eq!(focus_tick(Some(&run), &mut told, true, t0 + 1_000), ("Focus 24:59".into(), None));
        assert_eq!(focus_tick(None, &mut told, true, t0), (String::new(), None));
        // The focus deadline: said once.
        assert_eq!(focus_tick(Some(&run), &mut told, true, t0 + 25 * MIN + 400), ("Break 5:00".into(), said("Run finished.")));
        assert_eq!(focus_tick(Some(&run), &mut told, true, t0 + 25 * MIN + 1_400).1, None);
        // The break's end: said once, and the title clears.
        assert_eq!(focus_tick(Some(&run), &mut told, true, t0 + 30 * MIN + 10), (String::new(), said("Break over.")));
        assert_eq!(focus_tick(Some(&run), &mut told, true, t0 + 30 * MIN + 1_000).1, None);

        // No break: one end, the focus's.
        let short = FocusSchedule { token: "short".into(), break_ends_at: run.focus_ends_at, ..run.clone() };
        let mut once = Vec::new();
        assert_eq!(focus_tick(Some(&short), &mut once, true, t0 + 25 * MIN + 400).1, said("Run finished."));
        assert_eq!(focus_tick(Some(&short), &mut once, true, t0 + 26 * MIN).1, None);

        // Stopped before its end: main sends no schedule, and the deadline passes unsaid.
        let mut stopped = Vec::new();
        assert_eq!(focus_tick(None, &mut stopped, true, t0 + 25 * MIN + 400), (String::new(), None));
        assert!(stopped.is_empty());

        // Turned off: remembered, never said.
        let mut quiet = Vec::new();
        assert_eq!(focus_tick(Some(&run), &mut quiet, false, t0 + 25 * MIN + 400).1, Some(None));
        assert_eq!(focus_tick(Some(&run), &mut quiet, false, t0 + 25 * MIN + 1_400).1, None);

        // Long after the deadline (a relaunch, a sleep): remembered, not said.
        let mut late = Vec::new();
        assert_eq!(focus_tick(Some(&run), &mut late, true, t0 + 31 * MIN + 30_000).1, Some(None));
        assert_eq!(late, vec!["tok:focus".to_string(), "tok:break".to_string()]);

        // After a relaunch: the keys come back from disk, and it stays quiet.
        let dir = std::env::temp_dir().join(format!("piju-told-{}", std::process::id()));
        Config { focus_told: told.clone(), ..Config::default() }.write(&dir).unwrap();
        let mut again = Config::read(&dir.join("shortcuts.json")).focus_told;
        assert_eq!(focus_tick(Some(&run), &mut again, true, t0 + 30 * MIN + 2_000).1, None);
        fs::remove_dir_all(&dir).unwrap();
    }

    /// S2a: a reminder rung before a relaunch stays rung after it — its
    /// identifier comes back from disk — and the toggle is on unless turned off.
    #[test]
    fn a_rung_reminder_stays_rung_across_a_relaunch() {
        let item = reminders::Reminder {
            identifier: "piju.r.i12.1800000000".into(), at: 1_800_000_000_000, body: "Call Anna".into(), task_id: 12, client_token: None,
        };
        let mut told = Vec::new();
        assert_eq!(reminders::due(&[item.clone()], &mut told, true, item.at + 1_000).0, vec![item.clone()]);
        let dir = std::env::temp_dir().join(format!("piju-reminders-{}", std::process::id()));
        Config { reminders_told: told, ..Config::default() }.write(&dir).unwrap();
        let file = dir.join("shortcuts.json");
        let mut again = Config::read(&file).reminders_told;
        assert_eq!(reminders::due(&[item.clone()], &mut again, true, item.at + 2_000).0, vec![]);
        assert!(Config::default().reminders);
        fs::write(&file, r#"{"reminders":false}"#).unwrap();
        assert!(!Config::read(&file).reminders);
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn tray_filters_are_the_panel_choices() {
        assert_eq!(TODAY_PRIORITIES, ["all", "urgent", "high", "medium", "low"]);
        assert_eq!(TRAY_SCOPES, ["needs", "today", "tomorrow", "week", "assigned"]);
        assert_eq!(Config::default().tray_scope, "needs");
        assert!(Config::default().badge && Config::default().tray_today);
    }

    /// Q3: a later schedule wins, so an old profile's late send cannot land after a sign-out's clear.
    #[test]
    fn a_late_schedule_never_lands_after_the_clear() {
        use tauri::Manager;

        let app = tauri::test::mock_builder()
            .manage(FocusTray::default())
            .build(tauri::generate_context!(test = true))
            .expect("mock app");
        let state = app.state::<FocusTray>();
        let run = FocusSchedule {
            token: "old".into(), focus_ends_at: 1, break_ends_at: 2, focus_word: String::new(), break_word: String::new(),
            title: String::new(), focus_done: String::new(), break_over: String::new(),
        };
        focus_schedule(state.clone(), None, 20);
        focus_schedule(state.clone(), Some(run.clone()), 10);
        assert_eq!(state.0.lock().unwrap().0, None);
        focus_schedule(state.clone(), Some(run.clone()), 21);
        assert_eq!(state.0.lock().unwrap().0, Some(run));
    }

    #[test]
    fn task_timer_ticks_while_hidden_and_freezes_while_paused() {
        let mut run = TaskTimerSchedule { observed_at: 100_000, elapsed_seconds: 90, paused: false, title: "Timer".into() };
        assert_eq!(task_timer_title(&run, 160_000), "Timer 2:30");
        assert_eq!(task_timer_title(&run, 99_000), "Timer 1:30");
        run.paused = true;
        assert_eq!(task_timer_title(&run, 160_000), "Timer ⏸ 1:30");
    }

    #[test]
    fn task_timer_clear_rejects_a_previous_profiles_late_schedule() {
        use tauri::Manager;
        let app = tauri::test::mock_builder().manage(TaskTimerTray::default())
            .build(tauri::generate_context!(test = true)).expect("mock app");
        let state = app.state::<TaskTimerTray>();
        timer_schedule(state.clone(), None, 20);
        timer_schedule(state.clone(), Some(TaskTimerSchedule { observed_at: 0, elapsed_seconds: 0, paused: false, title: "Timer".into() }), 10);
        assert!(state.0.lock().unwrap().0.is_none());
    }

    /// D7: closing main hides it; the app is still running afterwards.
    #[test]
    fn closing_main_hides_it_and_the_app_stays_up() {
        use std::sync::atomic::{AtomicBool, Ordering};
        use tauri::Manager;

        let app = tauri::test::mock_builder()
            .build(tauri::generate_context!(test = true))
            .expect("mock app");
        let survived = std::sync::Arc::new(AtomicBool::new(false));
        let seen = survived.clone();
        let mut closed = false;
        // Main (the config's only window) is closed once setup has built it. A
        // close that went through empties the app, which exits straight away;
        // a held one leaves the loop turning until main is destroyed here.
        app.run_return(move |app, event| {
            on_run_event(app, &event);
            match event {
                tauri::RunEvent::Ready => app.get_webview_window("main").unwrap().close().unwrap(),
                tauri::RunEvent::WindowEvent { event: tauri::WindowEvent::CloseRequested { .. }, .. } => closed = true,
                tauri::RunEvent::MainEventsCleared if closed && !seen.swap(true, Ordering::SeqCst) => {
                    app.get_webview_window("main").unwrap().destroy().unwrap();
                }
                _ => {}
            }
        });
        assert!(survived.load(Ordering::SeqCst), "closing main ended the app");
    }
    use std::path::Path;

    /// The Rust backstop must outlast `platform/quitSync.ts`'s own 20 s cap
    /// (`QUIT_SYNC_CAP_MS`) plus room for the flushers ahead of it — a dead
    /// webview still gets killed, but never before the JS side has had its
    /// full, honest chance to drain the queue or hear "Quit now".
    #[cfg(desktop)]
    #[test]
    fn quit_backstop_outlasts_the_sync_wait_cap() {
        // Read from the JS itself: the flushers' window wait (task windows,
        // `WINDOW_WAIT_MS`) beside main's own last writes (`ROOMS_WAIT_MS` then `TYPING_WAIT_MS`), then the sync guard's cap (`QUIT_SYNC_CAP_MS`), run one after the other.
        let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("..");
        let millis = |file: &str, name: &str| -> u64 {
            let source = fs::read_to_string(root.join(file)).unwrap();
            let from = source.find(&format!("{name} = ")).unwrap_or_else(|| panic!("{name} in {file}")) + name.len() + 3;
            source[from..].split(';').next().unwrap().replace('_', "").trim().parse().unwrap()
        };
        let typing = millis("src/live/room.ts", "ROOMS_WAIT_MS") + millis("src/session/runtime.ts", "TYPING_WAIT_MS");
        let window_secs = millis("src/chrome/taskWindows.ts", "WINDOW_WAIT_MS").max(typing).div_ceil(1000);
        let sync_secs = millis("src/platform/quitSync.ts", "QUIT_SYNC_CAP_MS").div_ceil(1000);
        assert!(
            QUIT_BACKSTOP_SECS > window_secs + sync_secs,
            "the backstop ({QUIT_BACKSTOP_SECS}s) must outlast the windows' wait ({window_secs}s) and the JS sync wait ({sync_secs}s)"
        );
    }

    #[cfg(desktop)]
    #[test]
    fn quit_is_the_hosts_own_item_so_main_can_flush_first() {
        assert_eq!(menu_event_channel(QUIT_ID), Some("app:quit"));
        assert!(!menu_shows_main(QUIT_ID));
        for id in ["piju-about", "piju-new-task", "piju-find", "piju-shortcuts", "piju-export-diagnostics"] {
            assert!(menu_shows_main(id), "{id}");
        }
    }

    #[cfg(desktop)]
    #[test]
    fn open_at_login_is_in_the_app_menu() {
        let root = Path::new(env!("CARGO_MANIFEST_DIR"));
        let lib = fs::read_to_string(root.join("src/lib.rs")).unwrap();
        let menu_from = lib.find("\nfn install_menu(").unwrap();
        let menu_body = &lib[menu_from..menu_from + lib[menu_from..].find("\n}\n").unwrap()];
        assert!(menu_body.contains("CheckMenuItemBuilder::with_id(AUTOSTART_ID, AUTOSTART_LABEL)"));
        assert!(menu_body.find(".item(&settings)").unwrap() < menu_body.find(".item(&autostart)").unwrap());
        assert!(!menu_shows_main(AUTOSTART_ID));
        let from = lib.find("builder.on_menu_event(").unwrap();
        let routing = &lib[from..from + lib[from..].find("\n        });").unwrap()];
        assert!(routing.contains("if event.id().0 == AUTOSTART_ID {") && routing.contains("sync_autostart_items(app);"));
        assert!(lib.contains("tauri_plugin_autostart::MacosLauncher::LaunchAgent"));
    }

    #[cfg(desktop)]
    #[test]
    fn tray_uses_the_panel_on_left_click_and_a_native_menu_on_right_click() {
        let lib = fs::read_to_string(Path::new(env!("CARGO_MANIFEST_DIR")).join("src/lib.rs")).unwrap();
        let from = lib.find("\nfn install_tray(").unwrap();
        let body = &lib[from..from + lib[from..].find("\n}\n").unwrap()];
        assert!(body.contains("tray.set_menu(Some(context_menu.clone()))"));
        assert!(body.contains("tray.set_menu::<tauri::menu::Menu<tauri::Wry>>(None)"));
        assert!(body.contains("MouseButton::Left") && body.contains("show_tray_popover"));
        assert!(!body.contains("tray_panel_on"), "the icon exists only while the panel is on");
    }

    /// "Task panel in the menu bar" off removes the icon: at startup from the file, live from the setter.
    #[cfg(desktop)]
    #[test]
    fn the_tray_icon_follows_the_panel_toggle() {
        let lib = fs::read_to_string(Path::new(env!("CARGO_MANIFEST_DIR")).join("src/lib.rs")).unwrap();
        let from = lib.find("\nfn install_tray(").unwrap();
        let install = &lib[from..from + lib[from..].find("\n}\n").unwrap()];
        assert!(install.contains(".tray_today)") && install.contains("icon.set_visible(false)"));
        let from = lib.find("\nfn glance_on_set(").unwrap();
        let setter = &lib[from..from + lib[from..].find("\n}\n").unwrap()];
        assert!(setter.contains("icon.set_visible(tray)"));
    }

    #[cfg(desktop)]
    #[test]
    fn opening_a_task_skips_only_the_next_tray_blur() {
        KEEP_TRAY_ON_NEXT_BLUR.store(true, Ordering::Relaxed);
        assert!(!hide_tray_on_blur());
        assert!(hide_tray_on_blur());
    }

    #[cfg(desktop)]
    #[test]
    fn tray_anchor_uses_physical_monitor_bounds() {
        let origin = tauri::PhysicalPosition::new(1000, 0);
        let size = tauri::PhysicalSize::new(2000, 1600);
        assert!(physical_monitor_contains(tauri::PhysicalPosition::new(2940.0, 30.0), origin, size));
        assert!(!physical_monitor_contains(tauri::PhysicalPosition::new(3010.0, 30.0), origin, size));
        let icon = |x, y| tauri::Rect {
            position: tauri::Position::Physical(tauri::PhysicalPosition::new(x, y)),
            size: tauri::Size::Physical(tauri::PhysicalSize::new(40, 20)),
        };
        let top = tray_panel_position(icon(2900, 5), tauri::PhysicalPosition::new(0, 0), tauri::PhysicalSize::new(3000, 1600), 780.0, 1040.0);
        assert_eq!((top.x, top.y), (2220.0, 25.0));
        let right = tray_panel_position(icon(2960, 800), tauri::PhysicalPosition::new(0, 0), tauri::PhysicalSize::new(3000, 1600), 780.0, 1040.0);
        assert_eq!((right.x, right.y), (2180.0, 290.0));
        let bottom = tray_panel_position(icon(2800, 1540), tauri::PhysicalPosition::new(0, 0), tauri::PhysicalSize::new(3000, 1600), 780.0, 1040.0);
        assert_eq!(bottom.y, 500.0);
    }

    /// ⌘, ⌘[ ⌘] ⌘1… and the host's own ⌘W: in the menu, each on its key, each routed.
    #[cfg(desktop)]
    #[test]
    fn the_menu_carries_settings_go_and_its_own_close_window() {
        use tauri_plugin_global_shortcut::Shortcut;

        // ⚠️ READ FROM THE SOURCE: muda builds a menu on the main thread only, and a test runs on another.
        let lib = fs::read_to_string(Path::new(env!("CARGO_MANIFEST_DIR")).join("src/lib.rs")).unwrap();
        let from = lib.find("\nfn install_menu(").unwrap();
        let body = &lib[from..from + lib[from..].find("\n}\n").unwrap()];
        for built in ["keyed(SETTINGS_ID, \"Settings…\")", "keyed(BACK_ID, \"Back\")", "keyed(FORWARD_ID, \"Forward\")",
            "keyed(CLOSE_ID, \"Close Window\")", "for (key, label) in GO", "keyed(&format!(\"piju-go-{key}\"), label)",
            ".item(&settings)", ".item(&close)", "&edit_menu, &format_menu, &go_menu, &window_menu"] {
            assert!(body.contains(built), "install_menu lacks {built}");
        }
        // The host's own Close Window, not the predefined one it replaces.
        assert!(!body.contains(".close_window()"));
        let go: Vec<String> = GO.iter().map(|(key, _)| format!("piju-go-{key}")).collect();

        let keys: Vec<(String, String)> = [SETTINGS_ID, BACK_ID, FORWARD_ID, CLOSE_ID].into_iter().map(String::from).chain(go.iter().cloned())
            .map(|id| (accelerator(&id).unwrap_or_else(|| panic!("{id} has no key")), id)).collect();
        assert_eq!(keys.iter().map(|(key, _)| key.as_str()).collect::<Vec<_>>(),
            ["CmdOrCtrl+,", "CmdOrCtrl+[", "CmdOrCtrl+]", "CmdOrCtrl+W", "CmdOrCtrl+1", "CmdOrCtrl+2", "CmdOrCtrl+3", "CmdOrCtrl+4", "CmdOrCtrl+5", "CmdOrCtrl+6", "CmdOrCtrl+7"]);
        for (key, id) in &keys {
            assert!(key.parse::<Shortcut>().is_ok(), "{id}: {key}");
        }

        assert_eq!(menu_event_channel(SETTINGS_ID), Some("menu://settings"));
        assert_eq!((menu_event_channel(BACK_ID), menu_event_channel(FORWARD_ID)), (Some("menu://back"), Some("menu://forward")));
        assert_eq!((go_key("piju-go-home"), go_key("piju-go-habits"), go_key("piju-go-search"), go_key("home")), (Some("home"), Some("habits"), None, None));
        for id in [SETTINGS_ID, BACK_ID, FORWARD_ID, "piju-go-notes"] {
            assert!(menu_shows_main(id), "{id}");
        }
    }

    #[cfg(desktop)]
    #[test]
    fn format_menu_targets_the_focused_window_with_the_editors_actions() {
        use tauri_plugin_global_shortcut::Shortcut;

        let lib = fs::read_to_string(Path::new(env!("CARGO_MANIFEST_DIR")).join("src/lib.rs")).unwrap();
        let menu = &lib[lib.find("\nfn install_menu(").unwrap()..];
        assert!(menu.contains("SubmenuBuilder::with_id(app, \"piju-menu-format\", \"Format\")"));
        assert!(menu.contains("&edit_menu, &format_menu, &go_menu"));
        let route = &lib[lib.find("builder.on_menu_event(").unwrap()..];
        assert!(route.contains("app.emit_to(window.label(), \"menu://format\", key)"));
        for (key, _, shortcut) in FORMAT {
            assert_eq!(format_key(&format!("piju-format-{key}")), Some(key));
            assert!(!menu_shows_main(&format!("piju-format-{key}")));
            if !shortcut.is_empty() { assert!(shortcut.parse::<Shortcut>().is_ok(), "{key}: {shortcut}"); }
        }
        assert_eq!(format_key("piju-format-no-such-action"), None);
    }

    #[cfg(desktop)]
    #[test]
    fn new_note_and_shortcuts_menu_items_reuse_their_desktop_paths() {
        assert_eq!(menu_event_channel("piju-new-note"), Some("menu://new-note"));
        assert!(!menu_shows_main("piju-new-note"));
        assert_eq!(menu_event_channel("piju-shortcuts"), Some("menu://shortcuts"));
        assert!(menu_shows_main("piju-shortcuts"));
        let lib = fs::read_to_string(Path::new(env!("CARGO_MANIFEST_DIR")).join("src/lib.rs")).unwrap();
        let menu = &lib[lib.find("\nfn install_menu(").unwrap()..];
        assert!(menu.contains(".accelerator(\"CmdOrCtrl+Shift+N\")"));
        assert!(menu.contains(".item(&new_note)"));
        assert!(menu.contains("MenuItemBuilder::with_id(\"piju-shortcuts\", \"Keyboard Shortcuts\")"));
    }

    /// ⌘W on main asks the page (a drawer, a menu, a dialog closes first) and
    /// never shows main; on a post-it or the quick window it closes that window.
    #[cfg(desktop)]
    #[test]
    fn close_window_asks_mains_page_first() {
        assert!(asks_page_first("main"));
        assert!(!asks_page_first("postit-3") && !asks_page_first(QUICK_TASK));
        assert!(!menu_shows_main(CLOSE_ID));
        assert_eq!(menu_event_channel(CLOSE_ID), None, "routed by close_focused, never broadcast");

        // ⚠️ READ FROM THE SOURCE, as the menu test above: `on_menu_event` routes the Go items and Close.
        let root = Path::new(env!("CARGO_MANIFEST_DIR"));
        let lib = fs::read_to_string(root.join("src/lib.rs")).unwrap();
        let from = lib.find("builder.on_menu_event(").unwrap();
        let routing = &lib[from..from + lib[from..].find("\n        });").unwrap()];
        for routed in ["if let Some(key) = go_key(&event.id().0) {\n                let _ = app.emit_to(\"main\", \"menu://go\", key);",
            "if event.id().0 == CLOSE_ID {\n                close_focused(app);"] {
            assert!(routing.contains(routed), "on_menu_event lacks {routed}");
        }
        // Main's page closes main when nothing is open over it (`chrome/shortcuts.ts`'s `closeMain`).
        let main = fs::read_to_string(root.join("capabilities/default.json")).unwrap();
        assert!(main.contains("\"core:window:allow-close\""), "main may not close itself");
    }

    /// B3: main's table relabels an item it names, with a non-empty text, and nothing else.
    #[test]
    fn a_menu_label_is_mains_non_empty_text_for_that_id() {
        let labels: std::collections::HashMap<String, String> =
            [("piju-quit", "Esci da PiJu"), ("piju-find", "  "), ("piju-menu-go", " Vai ")].into_iter().map(|(k, v)| (k.into(), v.into())).collect();
        assert_eq!(menu_label(&labels, "piju-quit"), Some("Esci da PiJu"));
        assert_eq!(menu_label(&labels, "piju-menu-go"), Some("Vai"));
        assert_eq!(menu_label(&labels, "piju-find"), None, "an empty text keeps the English");
        assert_eq!(menu_label(&labels, "piju-about"), None, "an id main did not send keeps its label");
    }

    /// B3: every native app menu item the host consumes is translated by
    /// main (`platform/menuLabels.ts`), with no stray id.
    /// ⚠️ READ FROM THE SOURCE, as the other menu tests: muda builds on the main thread only.
    #[cfg(desktop)]
    #[test]
    fn main_translates_every_labelled_app_menu_item() {
        let root = Path::new(env!("CARGO_MANIFEST_DIR"));
        let lib = fs::read_to_string(root.join("src/lib.rs")).unwrap();
        let sent = fs::read_to_string(root.join("../src/platform/menuLabels.ts")).unwrap();
        let mut ids: Vec<String> = ["piju-about", "piju-check-updates", "piju-export-diagnostics", "piju-new-task", "piju-new-note", "piju-find", "piju-shortcuts", "piju-guide",
            QUIT_ID, SETTINGS_ID, CLOSE_ID, AUTOSTART_ID, BACK_ID, FORWARD_ID]
            .into_iter().map(String::from).collect();
        ids.extend(["file", "edit", "format", "go", "window", "help"].map(|menu| format!("piju-menu-{menu}")));
        ids.extend(FORMAT.iter().map(|(key, _, _)| format!("piju-format-{key}")));
        ids.extend(GO.iter().map(|(key, _)| format!("piju-go-{key}")));
        let predefined = ["undo", "redo", "cut", "copy", "paste", "select-all", "minimize", "hide", "hide-others", "show-all"];
        ids.extend(predefined.map(|key| format!("piju-{key}")));
        for id in &ids {
            assert!(sent.contains(&format!("'{id}':")), "main never translates {id}");
        }
        assert_eq!(sent.matches("'piju-").count(), ids.len(), "main sends an id the host does not build");
        for menu in ["file", "edit", "format", "go", "window", "help"] {
            assert!(lib.contains(&format!("SubmenuBuilder::with_id(app, \"piju-menu-{menu}\"")), "the {menu} menu has no id to relabel");
        }
        let from = lib.find("\nfn set_menu_labels(").unwrap();
        let body = &lib[from..from + lib[from..].find("\n}\n").unwrap()];
        assert!(body.contains("app.menu()") && body.contains("PredefinedItems"), "set_menu_labels misses the app menu");
        assert!(body.contains("let _ = item.set_text(text);"), "set_menu_labels never relabels a predefined item");
        let walk_from = lib.find("\nfn relabel(").unwrap();
        let walk = &lib[walk_from..walk_from + lib[walk_from..].find("\n}\n").unwrap()];
        for kind in ["MenuItemKind::MenuItem(one) => { if let Some(text) = text { let _ = one.set_text(text); } }",
            "MenuItemKind::Check(one) => { if let Some(text) = text { let _ = one.set_text(text); } }",
            "if let Some(text) = text { let _ = one.set_text(text); }\n                if let Ok(children) = one.items() { relabel(children, labels); }"] {
            assert!(walk.contains(kind), "relabel lacks {kind}");
        }
        // Every predefined item is built by hand and kept, none by the builder's own shortcuts.
        let menu_from = lib.find("\nfn install_menu(").unwrap();
        let menu = &lib[menu_from..menu_from + lib[menu_from..].find("\n}\n").unwrap()];
        for key in predefined {
            let built = key.replace('-', "_");
            assert!(menu.contains(&format!("predefined(\"piju-{key}\", PredefinedMenuItem::{built}(app, None)?)")), "{key} is not kept");
            assert!(!menu.contains(&format!(".{built}()")), "{key} is built unkept");
        }
        // AppKit's own Edit entries (Dictation, Emoji & Symbols) follow a bundle that declares its languages.
        let plist = fs::read_to_string(root.join("Info.plist")).unwrap();
        assert!(plist.contains("<key>CFBundleLocalizations</key>") && ["en", "it", "es"].iter().all(|tag| plist.contains(&format!("<string>{tag}</string>"))));
    }

    /// The Go menu is the rail's own order — `buildChrome.ts`'s destinations, Search aside.
    #[cfg(desktop)]
    #[test]
    fn the_go_menu_follows_the_rails_order() {
        let chrome = fs::read_to_string(Path::new(env!("CARGO_MANIFEST_DIR")).join("../src/chrome/buildChrome.ts")).unwrap();
        let mut rail: Vec<(usize, &str)> = GO.iter().map(|(key, _)| (chrome.find(&format!("key: '{key}'")).unwrap_or_else(|| panic!("{key} not on the rail")), *key)).collect();
        rail.sort();
        assert_eq!(rail.into_iter().map(|(_, key)| key).collect::<Vec<_>>(), GO.map(|(key, _)| key));
    }

    #[cfg(any(target_os = "macos", target_os = "windows"))]
    #[test]
    fn credentials_use_the_operating_system_backend_without_accessing_a_secret() {
        let entry = credential_entry("com.piju.desktop", "backend-test").unwrap();
        assert!(!entry.get_credential().is::<keyring::mock::MockCredential>());
    }

    #[test]
    fn sign_out_removes_only_the_closed_profile_and_its_sqlite_sidecars() {
        let nonce = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let root = std::env::temp_dir().join(format!("piju-remove-{nonce}"));
        let target = verified_database_path(&root, "account-7").unwrap();
        let other = verified_database_path(&root, "account-9").unwrap();
        fs::write(&target, b"target").unwrap();
        fs::write(&other, b"keep").unwrap();
        fs::write(target.with_extension("sqlite3-wal"), b"wal").unwrap();
        fs::write(target.with_extension("sqlite3-shm"), b"shm").unwrap();
        let mut connections = HashMap::new();
        connections.insert(
            "account-7".to_owned(),
            Connection::open_in_memory().unwrap(),
        );
        assert!(remove_database_files(&root, "account-7", &connections).is_err());
        assert!(target.exists());
        connections.clear();
        assert!(remove_database_files(&root, "../../outside", &connections).is_err());
        remove_database_files(&root, "account-7", &connections).unwrap();
        assert!(!target.exists());
        assert!(!target.with_extension("sqlite3-wal").exists());
        assert!(!target.with_extension("sqlite3-shm").exists());
        assert_eq!(fs::read(&other).unwrap(), b"keep");
        fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn sanitize_attachment_name_drops_every_directory_segment() {
        assert_eq!(sanitize_attachment_name("plan.pdf"), "plan.pdf");
        assert_eq!(sanitize_attachment_name("../../etc/passwd"), "passwd");
        assert_eq!(sanitize_attachment_name("a/b/report-1.pdf"), "report-1.pdf");
        assert_eq!(sanitize_attachment_name("a\\b\\report-1.pdf"), "report-1.pdf");
        assert_eq!(sanitize_attachment_name(""), "attachment");
        assert_eq!(sanitize_attachment_name(".."), "attachment");
    }

    #[test]
    fn reads_the_exact_resolved_path_and_refuses_a_symlink_a_directory_or_an_oversized_file() {
        let nonce = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let root = std::env::temp_dir().join(format!("piju-read-attachment-{nonce}"));
        fs::create_dir_all(&root).unwrap();
        let file = root.join("Floor plan.pdf");
        fs::write(&file, b"%PDF-1.4 fixture").unwrap();

        let read = read_and_encode_attachment(&file).unwrap();
        assert_eq!(read.name, "Floor plan.pdf");
        assert_eq!(
            base64::engine::general_purpose::STANDARD
                .decode(read.contents_base64)
                .unwrap(),
            b"%PDF-1.4 fixture"
        );

        assert!(read_and_encode_attachment(&root).is_err());
        assert!(read_and_encode_attachment(&root.join("missing.pdf")).is_err());

        #[cfg(unix)]
        {
            use std::os::unix::fs::symlink;

            let link = root.join("linked.pdf");
            symlink(&file, &link).unwrap();
            assert!(read_and_encode_attachment(&link).is_err());
        }

        let big = root.join("big.bin");
        fs::write(&big, vec![0u8; (MAX_ATTACHMENT_BYTES + 1) as usize]).unwrap();
        assert!(read_and_encode_attachment(&big).is_err());

        fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn caches_attachment_bytes_under_the_app_directory_prefixed_by_id() {
        let nonce = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let root = std::env::temp_dir().join(format!("piju-attachment-cache-{nonce}"));
        fs::create_dir_all(&root).unwrap();

        let target = cache_attachment_bytes(&root, 900, "../../etc/Floor plan.pdf", b"file bytes").unwrap();
        assert_eq!(target, root.join("attachments/900-Floor plan.pdf"));
        assert_eq!(fs::read(&target).unwrap(), b"file bytes");

        // Two different attachments, sanitized to the same basename, land at
        // two different paths and neither overwrites the other.
        let second = cache_attachment_bytes(&root, 901, "b/Floor plan.pdf", b"other bytes").unwrap();
        assert_eq!(second, root.join("attachments/901-Floor plan.pdf"));
        assert_eq!(fs::read(&target).unwrap(), b"file bytes");

        assert!(cache_attachment_bytes(&root, 902, "big.bin", &vec![0u8; (MAX_ATTACHMENT_BYTES + 1) as usize]).is_err());

        #[cfg(unix)]
        {
            use std::os::unix::fs::symlink;

            let elsewhere = root.join("elsewhere.bin");
            fs::write(&elsewhere, b"other").unwrap();
            let target_dir = root.join("attachments");
            symlink(&elsewhere, target_dir.join("903-linked.bin")).unwrap();
            assert!(cache_attachment_bytes(&root, 903, "linked.bin", b"replacement").is_err());
            // Refused, not followed: the symlink's own target is untouched.
            assert_eq!(fs::read(&elsewhere).unwrap(), b"other");
        }

        fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn attachment_cache_evicts_the_oldest_file_and_keeps_the_new_one() {
        let nonce = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos();
        let root = std::env::temp_dir().join(format!("piju-cache-limit-{nonce}"));
        let old = cache_attachment_bytes(&root, 1, "old.pdf", b"old").unwrap();
        let new = cache_attachment_bytes(&root, 2, "new.pdf", b"new").unwrap();
        trim_attachment_cache(&root, 3, &new).unwrap();
        assert!(!old.exists());
        assert_eq!(fs::read(new).unwrap(), b"new");
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn a_cached_attachment_carries_the_download_mark() {
        let nonce = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos();
        let root = std::env::temp_dir().join(format!("piju-attachment-mark-{nonce}"));
        let target = cache_attachment_bytes(&root, 7, "run.command", b"#!/bin/sh").unwrap();
        #[cfg(target_os = "macos")]
        {
            use std::os::unix::ffi::OsStrExt;
            let path = std::ffi::CString::new(target.as_os_str().as_bytes()).unwrap();
            let mut value = [0u8; 128];
            let len = unsafe {
                libc::getxattr(path.as_ptr(), c"com.apple.quarantine".as_ptr(), value.as_mut_ptr().cast(), value.len(), 0, 0)
            };
            assert!(len > 0, "no quarantine mark");
            let value = String::from_utf8_lossy(&value[..len as usize]).into_owned();
            assert!(value.starts_with("0081;") && value.ends_with(";PiJu;"), "{value}");
        }
        #[cfg(windows)]
        {
            let mut stream = target.as_os_str().to_owned();
            stream.push(":Zone.Identifier");
            assert!(fs::read_to_string(stream).unwrap().contains("ZoneId=3"));
        }
        fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn a_launcher_is_cached_but_never_answered_for_opening() {
        for ext in NOT_OPENED {
            let path = Path::new("/cache/attachments").join(format!("5-x.{ext}"));
            assert_eq!(open_answer(&path), Err(format!("{NOT_OPENABLE}{}", path.display())), "{ext}");
        }
        for name in ["5-x.COMMAND", "5-x.exe.", "5-x.Terminal ", "5-x.pdf.app"] {
            assert!(open_answer(&Path::new("/c").join(name)).is_err(), "{name}");
        }
        for name in ["5-plan.pdf", "5-notes", "5-app", "5-x.app.pdf", "5-shell.txt"] {
            let path = Path::new("/c").join(name);
            assert_eq!(open_answer(&path), Ok(path.to_string_lossy().into_owned()), "{name}");
        }
    }

    #[test]
    fn sign_out_purges_the_attachment_cache_and_nothing_it_links_to() {
        let nonce = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos();
        let root = std::env::temp_dir().join(format!("piju-attachment-purge-{nonce}"));
        let cached = cache_attachment_bytes(&root, 8, "plan.pdf", b"bytes").unwrap();
        assert!(cached.exists());
        purge_attachment_cache(&root).unwrap();
        assert!(!root.join("attachments").exists());
        // Nothing cached is not a failure.
        purge_attachment_cache(&root).unwrap();
        #[cfg(unix)]
        {
            let elsewhere = root.join("elsewhere");
            fs::create_dir_all(&elsewhere).unwrap();
            fs::write(elsewhere.join("keep"), b"keep").unwrap();
            std::os::unix::fs::symlink(&elsewhere, root.join("attachments")).unwrap();
            purge_attachment_cache(&root).unwrap();
            assert!(!root.join("attachments").exists());
            assert_eq!(fs::read(elsewhere.join("keep")).unwrap(), b"keep");
        }
        fs::remove_dir_all(&root).unwrap();
    }

    fn capability_files() -> Vec<(PathBuf, String)> {
        let dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("capabilities");
        let mut files = Vec::new();
        for entry in fs::read_dir(dir).expect("capabilities dir exists") {
            let entry = entry.expect("valid dir entry");
            let path = entry.path();
            if path.extension().and_then(|s| s.to_str()) == Some("json") {
                let content = fs::read_to_string(&path).expect("read capability file");
                files.push((path, content));
            }
        }
        files
    }

    #[test]
    fn desktop_capability_never_allows_shell_or_unscoped_filesystem_access() {
        for (path, capability) in capability_files() {
            assert!(
                !capability.contains("shell:allow") && !capability.contains("shell:default"),
                "capability at {:?} allows shell",
                path
            );
            assert!(
                !capability.contains("fs:allow-read") && !capability.contains("fs:default"),
                "capability at {:?} allows fs",
                path
            );
        }
    }

    #[test]
    fn desktop_capability_does_not_grant_an_unconfigured_updater() {
        for (path, capability) in capability_files() {
            assert!(
                !capability.contains("updater:default"),
                "capability at {:?} grants updater:default",
                path
            );
        }
    }

    /// "Open at Login" is driven from Rust only (`ManagerExt::autolaunch`); no
    /// window gets the JS command.
    #[test]
    fn no_capability_grants_the_autostart_plugin_to_any_window() {
        for (path, capability) in capability_files() {
            assert!(!capability.contains("autostart:"), "capability at {:?} grants an autostart permission", path);
        }
    }

    #[test]
    fn pane_capability_names_no_fs_and_no_shell() {
        let pane_path = Path::new(env!("CARGO_MANIFEST_DIR")).join("capabilities/pane.json");
        let content = fs::read_to_string(&pane_path).expect("pane capability exists");
        assert!(!content.contains("fs:"), "pane capability must not contain fs permissions");
        assert!(!content.contains("shell:"), "pane capability must not contain shell permissions");
    }

    #[test]
    fn pane_navigation_closure_enforces_origin_allowlist() {
        use url::Url;

        assert!(!is_pane_navigation_allowed(&Url::parse("https://piju.app/login/app/confirm").unwrap()));
        assert!(!is_pane_navigation_allowed(&Url::parse("https://piju.app/").unwrap()));
        assert!(!is_pane_navigation_allowed(&Url::parse("https://evil.com/").unwrap()));
        assert!(!is_pane_navigation_allowed(&Url::parse("http://web.piju.app/activity").unwrap()));
        assert!(is_pane_navigation_allowed(&Url::parse("https://web.piju.app/activity").unwrap()));
    }

    #[test]
    fn webview2_version_floor_enforcement() {
        assert!(is_supported_webview_version("101.0.1210.39"));
        assert!(is_supported_webview_version("101.0.1210.40"));
        assert!(is_supported_webview_version("102.0.0.0"));
        assert!(is_supported_webview_version("120.0.2210.133"));
        assert!(!is_supported_webview_version("101.0.1210.38"));
        assert!(!is_supported_webview_version("100.0.1000.0"));
        assert!(!is_supported_webview_version("99.0.0.0"));
        assert!(!is_supported_webview_version("invalid"));
    }

    #[test]
    fn database_path_is_derived_inside_the_application_data_directory() {
        let app_data = Path::new("/var/piju-data");

        assert_eq!(
            database_path(app_data, "42").unwrap(),
            app_data.join("profiles/profile-42.sqlite3")
        );
        assert!(database_path(app_data, "../../outside").is_err());
    }

    #[cfg(unix)]
    #[test]
    fn refuses_a_profiles_symlink_that_leaves_application_data() {
        use std::{
            os::unix::fs::symlink,
            time::{SystemTime, UNIX_EPOCH},
        };

        let nonce = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let root = std::env::temp_dir().join(format!("piju-symlink-{nonce}"));
        let outside = std::env::temp_dir().join(format!("piju-outside-{nonce}"));
        fs::create_dir_all(&root).unwrap();
        fs::create_dir_all(&outside).unwrap();
        symlink(&outside, root.join("profiles")).unwrap();

        assert!(verified_database_path(&root, "42").is_err());

        fs::remove_dir_all(&root).unwrap();
        fs::remove_dir_all(&outside).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn refuses_a_profile_database_symlink_that_leaves_application_data() {
        use std::{
            os::unix::fs::symlink,
            time::{SystemTime, UNIX_EPOCH},
        };

        let nonce = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let root = std::env::temp_dir().join(format!("piju-database-link-{nonce}"));
        let outside = std::env::temp_dir().join(format!("piju-database-outside-{nonce}.sqlite3"));
        fs::create_dir_all(root.join("profiles")).unwrap();
        fs::write(&outside, []).unwrap();
        symlink(&outside, root.join("profiles/profile-42.sqlite3")).unwrap();

        assert!(verified_database_path(&root, "42").is_err());

        fs::remove_dir_all(&root).unwrap();
        fs::remove_file(&outside).unwrap();
    }

    #[test]
    fn denies_sqlite_external_database_operations() {
        let connection = Connection::open_in_memory().unwrap();
        protect_connection(&connection);

        assert!(
            connection
                .execute_batch("attach database '/tmp/piju-other.sqlite' as other")
                .is_err()
        );
        assert!(
            connection
                .execute_batch("vacuum into '/tmp/piju-other.sqlite'")
                .is_err()
        );
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
/// The renderer never receives a path or a diagnostics value from a menu
/// click — only the bare fact that one of these three items was chosen.
#[cfg(desktop)]
fn menu_event_channel(id: &str) -> Option<&'static str> {
    match id {
        "piju-about" => Some("menu://about"),
        "piju-check-updates" => Some("menu://check-updates"),
        "piju-export-diagnostics" => Some("menu://export-diagnostics"),
        "piju-new-task" => Some("menu://new-task"),
        "piju-new-note" => Some("menu://new-note"),
        "piju-find" => Some("menu://find"),
        "piju-shortcuts" => Some("menu://shortcuts"),
        "piju-guide" => Some("menu://guide"),
        SETTINGS_ID => Some("menu://settings"),
        BACK_ID => Some("menu://back"),
        FORWARD_ID => Some("menu://forward"),
        // The host's own Quit: main flushes, then calls `app_exit` (D7 of
        // the post-its plan). muda's predefined item sends `terminate:`,
        // which tao gives no way to hold.
        QUIT_ID => Some("app:quit"),
        _ => None,
    }
}

/// Navigation items show main; note creation and editing stay in the focused window.
#[cfg(desktop)]
fn menu_shows_main(id: &str) -> bool {
    id != QUIT_ID && id != CLOSE_ID && id != AUTOSTART_ID && id != "piju-new-note" && id != "piju-guide" && format_key(id).is_none()
}

const FORMAT: [(&str, &str, &str); 16] = [
    ("bold", "Bold", "CmdOrCtrl+B"), ("italic", "Italic", "CmdOrCtrl+I"),
    ("underline", "Underline", "CmdOrCtrl+U"), ("highlight", "Highlight", "CmdOrCtrl+Shift+H"),
    ("strikeThrough", "Strikethrough", "CmdOrCtrl+Shift+X"),
    ("p", "Paragraph", ""), ("h1", "Heading 1", ""), ("h2", "Heading 2", ""), ("h3", "Heading 3", ""),
    ("insertOrderedList", "Numbered List", "CmdOrCtrl+Shift+7"),
    ("insertUnorderedList", "Bulleted List", "CmdOrCtrl+Shift+8"),
    ("checklist", "Checklist", "CmdOrCtrl+Shift+9"),
    ("quote", "Quote", ""), ("code", "Code", "CmdOrCtrl+Shift+C"), ("pre", "Code Block", ""),
    ("link", "Link", "CmdOrCtrl+K"),
];

#[cfg(desktop)]
fn format_key(id: &str) -> Option<&'static str> {
    let key = id.strip_prefix("piju-format-")?;
    FORMAT.iter().map(|(each, _, _)| *each).find(|each| *each == key)
}

#[cfg(desktop)]
const SETTINGS_ID: &str = "piju-settings";
#[cfg(desktop)]
const BACK_ID: &str = "piju-back";
#[cfg(desktop)]
const FORWARD_ID: &str = "piju-forward";
/// ⌘W, the host's own item rather than the predefined one: main's page closes
/// a menu, a dialog or the task drawer first (see `close_focused`).
#[cfg(desktop)]
const CLOSE_ID: &str = "piju-close-window";

/// The Go menu's ⌘1…: the rail's screens in its own order (`buildChrome.ts`'s
/// `destinations`, less Search, which is ⌘F). Main ignores a key its rail does
/// not draw (Habits switched off).
#[cfg(desktop)]
const GO: [(&str, &str); 7] =
    [("home", "Home"), ("mine", "My Tasks"), ("notes", "Notes"), ("boards", "Spaces"), ("plan", "Plan my day"), ("focus", "Focus"), ("habits", "Habits")];

/// The rail key a Go item names, sent to main as `menu://go`'s payload.
#[cfg(desktop)]
fn go_key(id: &str) -> Option<&'static str> {
    let key = id.strip_prefix("piju-go-")?;
    GO.iter().map(|(each, _)| *each).find(|each| *each == key)
}

/// The keys of the items above — the one table `install_menu` builds them from.
#[cfg(desktop)]
fn accelerator(id: &str) -> Option<String> {
    match id {
        SETTINGS_ID => Some("CmdOrCtrl+,".into()),
        BACK_ID => Some("CmdOrCtrl+[".into()),
        FORWARD_ID => Some("CmdOrCtrl+]".into()),
        CLOSE_ID => Some("CmdOrCtrl+W".into()),
        _ => GO.iter().position(|(key, _)| go_key(id) == Some(*key)).map(|at| format!("CmdOrCtrl+{}", at + 1)),
    }
}

/// ⌘W asks main's page first — it answers by closing what is open over it,
/// or by closing main (which hides it, D7). Any other window just closes.
#[cfg(desktop)]
fn asks_page_first(label: &str) -> bool {
    label == "main"
}

#[cfg(desktop)]
fn close_focused(app: &tauri::AppHandle) {
    use tauri::{Emitter, Manager};

    let Some(window) = app.webview_windows().into_values().find(|window| window.is_focused().unwrap_or(false)) else {
        return;
    };
    if asks_page_first(window.label()) {
        let _ = app.emit_to("main", "menu://close", ());
    } else {
        let _ = window.close();
    }
}

/// The host's own Quit item: built by `install_menu`, routed by `menu_event_channel`.
#[cfg(desktop)]
const QUIT_ID: &str = "piju-quit";

/// The backstop for a webview too dead to answer `app:quit` — `on_menu_event`'s
/// own `QUIT_ID` arm. Sized to outlast `platform/quitSync.ts`'s own
/// `QUIT_SYNC_CAP_MS` (20 s) plus the flushers ahead of it (a task or post-it
/// window's 8 s `WINDOW_WAIT_MS`) and the `app_exit` round trip after; a dead webview still never outlives this.
#[cfg(desktop)]
const QUIT_BACKSTOP_SECS: u64 = 40;

/// Main's answer to `app:quit`, once every post-it has flushed.
#[tauri::command]
fn app_exit(app: tauri::AppHandle) {
    app.exit(0);
}

/// The predefined items (Undo, Copy, Hide, Minimize…), by the stable keys main's table names them by.
#[cfg(desktop)]
#[derive(Default)]
struct PredefinedItems(Mutex<Vec<(&'static str, tauri::menu::PredefinedMenuItem<tauri::Wry>)>>);

/// B3: main's translation for one item id — none for an id it did not send, or an empty one.
fn menu_label<'a>(labels: &'a std::collections::HashMap<String, String>, id: &str) -> Option<&'a str> {
    labels.get(id).map(|text| text.trim()).filter(|text| !text.is_empty())
}

/// Every item, at any depth, relabelled from main's table. A predefined item's
/// id is muda's own, so those are relabelled from `PredefinedItems` instead.
#[cfg(desktop)]
fn relabel(items: Vec<tauri::menu::MenuItemKind<tauri::Wry>>, labels: &std::collections::HashMap<String, String>) {
    use tauri::menu::MenuItemKind;

    for item in items {
        let text = menu_label(labels, &item.id().0);
        match &item {
            MenuItemKind::MenuItem(one) => { if let Some(text) = text { let _ = one.set_text(text); } }
            MenuItemKind::Check(one) => { if let Some(text) = text { let _ = one.set_text(text); } }
            MenuItemKind::Submenu(one) => {
                if let Some(text) = text { let _ = one.set_text(text); }
                if let Ok(children) = one.items() { relabel(children, labels); }
            }
            _ => {}
        }
    }
}

/// The native app menu in main's language, sent by main when it loads.
#[tauri::command]
#[allow(unused_variables)]
fn set_menu_labels(app: tauri::AppHandle, labels: std::collections::HashMap<String, String>) {
    #[cfg(desktop)]
    {
        use tauri::Manager;

        if let Some(Ok(items)) = app.menu().map(|menu| menu.items()) {
            relabel(items, &labels);
        }
        for (key, item) in app.state::<PredefinedItems>().0.lock().unwrap().iter() {
            if let Some(text) = menu_label(&labels, key) {
                let _ = item.set_text(text);
            }
        }
    }
}

#[cfg(desktop)]
fn install_menu(app: &tauri::AppHandle) -> tauri::Result<()> {
    use tauri::{menu::{CheckMenuItemBuilder, MenuBuilder, MenuItemBuilder, PredefinedMenuItem, SubmenuBuilder}, Manager};

    let keyed = |id: &str, label: &str| {
        MenuItemBuilder::with_id(id, label).accelerator(accelerator(id).unwrap_or_default()).build(app)
    };
    // A predefined item's id is muda's own, drawn fresh each launch: its handle is kept under a stable key for `set_menu_labels`.
    let predefined = |key: &'static str, item: PredefinedMenuItem<tauri::Wry>| {
        app.state::<PredefinedItems>().0.lock().unwrap().push((key, item.clone()));
        item
    };

    let about = MenuItemBuilder::with_id("piju-about", "About PiJu…").build(app)?;
    let check_updates =
        MenuItemBuilder::with_id("piju-check-updates", "Check for Updates…").build(app)?;
    let export_diagnostics =
        MenuItemBuilder::with_id("piju-export-diagnostics", "Export Diagnostics…").build(app)?;
    let new_task = MenuItemBuilder::with_id("piju-new-task", "New Task")
        .accelerator("CmdOrCtrl+N")
        .build(app)?;
    let new_note = MenuItemBuilder::with_id("piju-new-note", "New Note")
        .accelerator("CmdOrCtrl+Shift+N")
        .build(app)?;
    // ⚠️ `Find`, NOT `Search` — the desktop's own `s` key and app-bar glyph
    // say "Search", but Edit menus across the platform reserve "Find" for
    // exactly this (Cmd+F), and a predefined item of that name is not on
    // offer here (`SubmenuBuilder` has no `.find()`), so it is built like
    // `new_task` above and placed in Edit rather than a menu of its own.
    let quit = MenuItemBuilder::with_id(QUIT_ID, "Quit PiJu")
        .accelerator("CmdOrCtrl+Q")
        .build(app)?;
    let find = MenuItemBuilder::with_id("piju-find", "Find")
        .accelerator("CmdOrCtrl+F")
        .build(app)?;
    let settings = keyed(SETTINGS_ID, "Settings…")?;
    let close = keyed(CLOSE_ID, "Close Window")?;
    let autostart = CheckMenuItemBuilder::with_id(AUTOSTART_ID, AUTOSTART_LABEL)
        .checked(autostart_enabled(app))
        .build(app)?;
    app.state::<AutostartItems>().0.lock().unwrap().push(autostart.clone());

    let mut app_menu = SubmenuBuilder::new(app, "PiJu")
        .item(&about)
        .item(&check_updates)
        .separator()
        .item(&settings)
        .item(&autostart)
        .separator();
    if cfg!(target_os = "macos") {
        app_menu = app_menu
            .item(&predefined("piju-hide", PredefinedMenuItem::hide(app, None)?))
            .item(&predefined("piju-hide-others", PredefinedMenuItem::hide_others(app, None)?))
            .item(&predefined("piju-show-all", PredefinedMenuItem::show_all(app, None)?))
            .separator();
    }
    let app_menu = app_menu.item(&quit).build()?;

    let file_menu = SubmenuBuilder::with_id(app, "piju-menu-file", "File")
        .item(&new_task)
        .item(&new_note)
        .build()?;

    // ⚠️ `Find` SITS AFTER THE PREDEFINED ITEMS, ON ITS OWN SEPARATOR, SO NONE
    // OF THEM SHADOW IT OR ARE SHADOWED BY IT. Undo/redo/cut/copy/paste/select
    // all keep the OS's own accelerators and behaviour — nothing here
    // replaces them — Find is simply one more item in the same submenu.
    let edit_menu = SubmenuBuilder::with_id(app, "piju-menu-edit", "Edit")
        .item(&predefined("piju-undo", PredefinedMenuItem::undo(app, None)?))
        .item(&predefined("piju-redo", PredefinedMenuItem::redo(app, None)?))
        .separator()
        .item(&predefined("piju-cut", PredefinedMenuItem::cut(app, None)?))
        .item(&predefined("piju-copy", PredefinedMenuItem::copy(app, None)?))
        .item(&predefined("piju-paste", PredefinedMenuItem::paste(app, None)?))
        .item(&predefined("piju-select-all", PredefinedMenuItem::select_all(app, None)?))
        .separator()
        .item(&find)
        .build()?;

    let mut format_menu = SubmenuBuilder::with_id(app, "piju-menu-format", "Format");
    for (key, label, shortcut) in FORMAT {
        let id = format!("piju-format-{key}");
        let mut item = MenuItemBuilder::with_id(&id, label);
        if !shortcut.is_empty() { item = item.accelerator(shortcut); }
        let item = item.build(app)?;
        format_menu = format_menu.item(&item);
    }
    let format_menu = format_menu.build()?;

    let mut go_menu = SubmenuBuilder::with_id(app, "piju-menu-go", "Go")
        .item(&keyed(BACK_ID, "Back")?)
        .item(&keyed(FORWARD_ID, "Forward")?)
        .separator();
    for (key, label) in GO {
        go_menu = go_menu.item(&keyed(&format!("piju-go-{key}"), label)?);
    }
    let go_menu = go_menu.build()?;

    let window_menu = SubmenuBuilder::with_id(app, "piju-menu-window", "Window")
        .item(&predefined("piju-minimize", PredefinedMenuItem::minimize(app, None)?))
        .item(&close)
        .build()?;

    let help_menu = SubmenuBuilder::with_id(app, "piju-menu-help", "Help")
        .item(&MenuItemBuilder::with_id("piju-guide", "PiJu Guide").build(app)?)
        .item(&MenuItemBuilder::with_id("piju-shortcuts", "Keyboard Shortcuts").build(app)?)
        .item(&export_diagnostics)
        .build()?;

    let menu = MenuBuilder::new(app)
        .items(&[&app_menu, &file_menu, &edit_menu, &format_menu, &go_menu, &window_menu, &help_menu])
        .build()?;
    app.set_menu(menu)?;
    Ok(())
}

pub fn run() {
    let mut builder = tauri::Builder::default()
        .manage(DatabaseConnections::default())
        .manage(release::ReleaseState::default())
        .manage(Shortcuts::default())
        .manage(FocusTray::default())
        .manage(TaskTimerTray::default())
        .manage(reminders::Reminders::default())
        .manage(reminders::Answers::default())
        .manage(GlanceState::default());
    #[cfg(desktop)]
    {
        builder = builder.manage(AutostartItems::default()).manage(PredefinedItems::default());
    }
    let mut builder = builder
        .setup(|app| {
            if !cfg!(debug_assertions)
                && app.config().identifier == "com.piju.desktop"
                && app
                    .config()
                    .plugins
                    .0
                    .get("updater")
                    .is_some_and(release::configured)
            {
                app.handle()
                    .plugin(tauri_plugin_updater::Builder::new().build())?;
            }
            #[cfg(desktop)]
            install_menu(&app.handle().clone())?;
            #[cfg(desktop)]
            install_tray(app.handle())?;
            #[cfg(desktop)]
            install_shortcuts(app.handle());
            // Opened at login (`--autostarted`, the autostart plugin's own
            // argument): wait in the tray, as a menu-bar app does.
            #[cfg(desktop)]
            if std::env::args().any(|arg| arg == "--autostarted") {
                if let Some(main) = app.get_webview_window("main") {
                    let _ = main.hide();
                }
            }
            #[cfg(desktop)]
            start_focus_tick(app.handle().clone());
            // S2b: the delegate before launch ends — a notification's button
            // that launched the app answers right after this.
            #[cfg(target_os = "macos")]
            reminders::mac::install(app.handle());
            // S3b: the Services provider, likewise before launch ends.
            #[cfg(target_os = "macos")]
            services::install(app.handle());
            // A Spotlight result that launched the app arrives right after this.
            #[cfg(target_os = "macos")]
            spotlight::mac::install(app.handle());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            release::release_metadata,
            release::release_peek,
            release::release_check,
            release::release_download,
            release::release_install,
            release::release_discard,
            release::release_restart,
            sqlite_execute,
            sqlite_execute_script,
            sqlite_close,
            sqlite_remove,
            credential_load,
            credential_save,
            credential_remove,
            pick_attachment,
            save_file,
            write_attachment_cache,
            attachment_cache_status,
            attachment_cache_limit_set,
            attachment_cache_clear,
            cached_attachment_path,
            open_pane,
            close_pane,
            app_exit,
            postit_open,
            postit_emit,
            quick_open,
            quick_emit,
            task_open,
            task_emit,
            note_open,
            note_emit,
            about_open,
            about_emit,
            quick_service_take,
            quick_service_files,
            quick_service_forget,
            shortcuts,
            shortcut_set,
            focus_alerts,
            focus_alerts_set,
            focus_schedule,
            timer_schedule,
            reminders_on,
            reminders_on_set,
            reminders::reminders_schedule,
            reminders::reminders_answers,
            reminders::reminders_status,
            reminders::reminders_allow,
            glance_set,
            glance_on,
            glance_on_set,
            tray_snapshot,
            tray_priority_set,
            tray_scope_set,
            tray_task,
            tray_today_request,
            tray_block,
            tray_notes,
            tray_search,
            tray_focus,
            tray_timer,
            tray_note_open,
            tray_action,
            set_menu_labels,
            autostart_get,
            autostart_set,
            app_icon_set,
            local_pick,
            local_pick_set,
            calendars::local_calendars,
            calendars::local_events,
            reminders_import::reminder_access,
            reminders_import::reminder_access_request,
            reminders_import::reminder_lists,
            reminders_import::reminder_items,
            spotlight::spotlight_update,
            spotlight::spotlight_clear,
        ]);

    #[cfg(desktop)]
    {
        builder = builder.plugin(tauri_plugin_single_instance::init(|app, _argv, _cwd| {
            show_main(app);
        }));

        // Login launch reaches the app with this argument; no JS permission is
        // granted for the plugin — the tray and app-menu items drive it from
        // Rust alone (`ManagerExt::autolaunch`). Default is OFF.
        let mut autostart = tauri_plugin_autostart::Builder::new().arg("--autostarted");
        #[cfg(target_os = "macos")]
        {
            autostart = autostart.macos_launcher(tauri_plugin_autostart::MacosLauncher::LaunchAgent);
        }
        builder = builder.plugin(autostart.build());

        builder = builder.on_menu_event(|app, event| {
            use tauri::Emitter;

            if let Some(channel) = menu_event_channel(&event.id().0) {
                let _ = app.emit(channel, ());
            }
            if let Some(key) = go_key(&event.id().0) {
                let _ = app.emit_to("main", "menu://go", key);
            }
            if let Some(key) = format_key(&event.id().0) {
                if let Some(window) = app.webview_windows().into_values().find(|window| window.is_focused().unwrap_or(false)) {
                    let _ = app.emit_to(window.label(), "menu://format", key);
                }
            }
            if event.id().0 == CLOSE_ID {
                close_focused(app);
            }
            // "Open at Login": toggles the plugin, then re-checks the app menu item.
            if event.id().0 == AUTOSTART_ID {
                set_autostart(app, !autostart_enabled(app));
                sync_autostart_items(app);
            }
            if menu_shows_main(&event.id().0) {
                show_main(app);
            }
            // The backstop for a webview too dead to answer `app:quit`.
            if event.id().0 == QUIT_ID {
                let app = app.clone();
                std::thread::spawn(move || {
                    std::thread::sleep(std::time::Duration::from_secs(QUIT_BACKSTOP_SECS));
                    app.exit(0);
                });
            }
        });
    }

    builder
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_deep_link::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .build(tauri::generate_context!())
        .expect("PiJu desktop host failed to start")
        .run(|app, event| on_run_event(app, &event));
}
