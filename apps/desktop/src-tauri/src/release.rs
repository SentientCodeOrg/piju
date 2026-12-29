use base64::Engine;
use tauri::{AppHandle, Manager, State};
use tauri_plugin_updater::{Update, UpdaterExt};

#[derive(Default)]
pub struct ReleaseState(tauri::async_runtime::Mutex<Pending>);
#[derive(Default)]
struct Pending {
    candidate: Option<Update>,
    bytes: Option<Vec<u8>>,
    installed: bool,
}

pub fn configured(value: &serde_json::Value) -> bool {
    let key = value.get("pubkey").and_then(|v| v.as_str()).unwrap_or("");
    let valid_key = base64::engine::general_purpose::STANDARD
        .decode(key)
        .ok()
        .and_then(|bytes| String::from_utf8(bytes).ok())
        .is_some_and(|key| minisign_verify::PublicKey::decode(&key).is_ok());
    valid_key
        && value
            .get("endpoints")
            .and_then(|v| v.as_array())
            .is_some_and(|urls| {
                !urls.is_empty()
                    && urls.iter().all(|v| {
                        v.as_str()
                            .and_then(|s| tauri::Url::parse(s).ok())
                            .is_some_and(|url| {
                                url.scheme() == "https"
                                    && url.host_str().is_some()
                                    && url.username().is_empty()
                                    && url.password().is_none()
                                    && url.query().is_none()
                                    && url.fragment().is_none()
                            })
                    })
            })
}
fn enabled(app: &AppHandle) -> bool {
    !cfg!(debug_assertions)
        && app.config().identifier == "com.piju.desktop"
        && app
            .config()
            .plugins
            .0
            .get("updater")
            .is_some_and(configured)
}
fn failure() -> String {
    "The update could not be completed.".to_owned()
}

#[tauri::command]
pub fn release_metadata(app: AppHandle, state: State<'_, ReleaseState>) -> serde_json::Value {
    // Count only regular files in our own profiles folder; never follow links or return paths.
    let size = app.path().app_data_dir().ok().and_then(|root| {
        let profiles = root.join("profiles");
        let metadata = std::fs::symlink_metadata(&profiles).ok()?;
        if metadata.file_type().is_symlink() {
            return None;
        }
        let mut size = 0_u64;
        for entry in std::fs::read_dir(profiles).ok()? {
            let metadata = std::fs::symlink_metadata(entry.ok()?.path()).ok()?;
            if metadata.is_file() && !metadata.file_type().is_symlink() {
                size += metadata.len();
            }
        }
        Some(size)
    });
    // A busy lock is a check or download in flight: nothing is installed then.
    let installed = state.0.try_lock().is_ok_and(|pending| pending.installed);
    serde_json::json!({"version": app.package_info().version.to_string(), "deviceName": "PiJu Desktop", "localDataBytes": size, "enabled": enabled(&app), "installed": installed})
}

/// The feed's answer: a newer release, or none.
async fn query(app: &AppHandle) -> Result<Option<Update>, String> {
    if !enabled(app) {
        return Err(failure());
    }
    app.updater().map_err(|_| failure())?.check().await.map_err(|_| failure())
}
fn details(update: &Update) -> serde_json::Value {
    serde_json::json!({"version": update.version, "notes": update.body, "urgent": urgent(&update.current_version, &update.raw_json)})
}
/// The feed's `urgent_below` (from an `(urgent)` changelog heading) names the
/// oldest safe release: anything older must update. The feed is unsigned, so
/// this only raises the notice; the archive is still verified before install.
fn urgent(current: &str, feed: &serde_json::Value) -> bool {
    let below = feed.get("urgent_below").and_then(|v| v.as_str()).and_then(|v| semver::Version::parse(v).ok());
    matches!((semver::Version::parse(current), below), (Ok(current), Some(below)) if current < below)
}
/// What `release_check` does to the candidate: an installed update is never replaced (Restart needs it).
fn replace(pending: &mut Pending, candidate: Option<Update>) -> Result<(), String> {
    if pending.installed {
        return Err(failure());
    }
    *pending = Pending {
        candidate,
        ..Pending::default()
    };
    Ok(())
}

/// Main's quiet background check: the feed's details only. It takes no state,
/// so it can never replace the candidate, bytes or install the About window owns.
#[tauri::command]
pub async fn release_peek(app: AppHandle) -> Result<Option<serde_json::Value>, String> {
    Ok(query(&app).await?.as_ref().map(details))
}

#[tauri::command]
pub async fn release_check(
    app: AppHandle,
    state: State<'_, ReleaseState>,
) -> Result<Option<serde_json::Value>, String> {
    let mut pending = state.0.lock().await;
    let candidate = query(&app).await?;
    let found = candidate.as_ref().map(details);
    replace(&mut pending, candidate)?;
    Ok(found)
}
#[tauri::command]
pub async fn release_download(
    app: AppHandle,
    state: State<'_, ReleaseState>,
    on_progress: tauri::ipc::Channel<(u64, Option<u64>)>,
) -> Result<(), String> {
    if !enabled(&app) {
        return Err(failure());
    }
    let mut pending = state.0.lock().await;
    // A retry after a deferred install reuses the archive already here.
    if pending.bytes.is_some() {
        return Ok(());
    }
    let candidate = pending.candidate.as_ref().ok_or_else(failure)?;
    let mut attempt = 1;
    let bytes = loop {
        match fetch(candidate, &on_progress).await {
            Some(bytes) => break bytes,
            None if attempt < ATTEMPTS => attempt += 1,
            None => return Err(failure()),
        }
    };
    pending.bytes = Some(bytes);
    Ok(())
}

/// A download that receives nothing for this long is dropped and started again:
/// a Cloudflare edge (ZRH, 2026-10-22) stalled the archive mid-transfer for good.
const STALL: std::time::Duration = std::time::Duration::from_secs(15);
const ATTEMPTS: usize = 3;

/// One download on a fresh connection (the plugin builds a client per call); None when it failed or stalled.
async fn fetch(
    candidate: &Update,
    on_progress: &tauri::ipc::Channel<(u64, Option<u64>)>,
) -> Option<Vec<u8>> {
    let progressed = tokio::sync::Notify::new();
    let (mut bytes, mut sent) = (0_u64, 0_u64);
    let download = candidate.download(
        |chunk, total| {
            progressed.notify_one();
            bytes += chunk as u64;
            // Every 256 KiB, not every chunk: each message redraws the window.
            if bytes - sent >= 256 * 1024 || Some(bytes) == total {
                sent = bytes;
                let _ = on_progress.send((bytes, total));
            }
        },
        || {},
    );
    unstalled(download, &progressed, STALL).await?.ok()
}

/// `work`'s output, or None once `progressed` stays silent for `stall` (dropping `work` cancels it).
async fn unstalled<F: std::future::Future>(
    work: F,
    progressed: &tokio::sync::Notify,
    stall: std::time::Duration,
) -> Option<F::Output> {
    tokio::pin!(work);
    loop {
        tokio::select! {
            output = &mut work => return Some(output),
            moved = tokio::time::timeout(stall, progressed.notified()) => moved.ok()?,
        }
    }
}
#[tauri::command]
pub async fn release_install(
    app: AppHandle,
    state: State<'_, ReleaseState>,
    databases: State<'_, super::DatabaseConnections>,
) -> Result<(), String> {
    if !enabled(&app) {
        return Err(failure());
    }
    let mut pending = state.0.lock().await;
    let connections = databases.0.lock().map_err(|_| failure())?;
    // Any open transaction (including a multi-command migration) prevents replacement.
    if connections
        .values()
        .any(|connection| !connection.is_autocommit())
    {
        return Err(failure());
    }
    pending
        .candidate
        .as_ref()
        .ok_or_else(failure)?
        .install(pending.bytes.as_ref().ok_or_else(failure)?)
        .map_err(|_| failure())?;
    pending.installed = true;
    pending.bytes = None;
    Ok(())
}
/// What main hears when the About window is gone: its hold lifts unless an update is installed.
pub async fn installed(state: &ReleaseState) -> bool {
    state.0.lock().await.installed
}
#[tauri::command]
pub async fn release_discard(state: State<'_, ReleaseState>) -> Result<(), String> {
    let mut pending = state.0.lock().await;
    // An installed update stays installed: Restart still needs it.
    *pending = Pending { installed: pending.installed, ..Pending::default() };
    Ok(())
}
#[tauri::command]
pub async fn release_restart(app: AppHandle, state: State<'_, ReleaseState>) -> Result<(), String> {
    if !state.0.lock().await.installed {
        return Err(failure());
    }
    app.restart();
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_a_copy_older_than_urgent_below_is_urgent() {
        let feed = serde_json::json!({"version": "0.1.31", "urgent_below": "0.1.30"});
        assert!(urgent("0.1.29", &feed));
        assert!(!urgent("0.1.30", &feed));
        assert!(!urgent("0.1.29", &serde_json::json!({"version": "0.1.31"})));
        assert!(!urgent("0.1.29", &serde_json::json!({"urgent_below": "soon"})));
    }
    #[test]
    fn a_check_never_replaces_an_installed_update() {
        let mut pending = Pending { installed: true, ..Pending::default() };
        assert!(replace(&mut pending, None).is_err());
        assert!(pending.installed, "Restart still has its install");
        pending.installed = false;
        pending.bytes = Some(vec![1]);
        assert!(replace(&mut pending, None).is_ok());
        assert!(pending.bytes.is_none(), "a new check starts clean");
    }
    #[test]
    fn a_silent_download_is_dropped_and_a_moving_one_finishes() {
        use std::time::Duration;
        tauri::async_runtime::block_on(async {
            let stall = Duration::from_millis(50);
            let silent = tokio::sync::Notify::new();
            assert!(unstalled(std::future::pending::<()>(), &silent, stall).await.is_none());

            // Slower overall than `stall`, but never silent that long.
            let moving = tokio::sync::Notify::new();
            let work = async {
                for _ in 0..5 {
                    tokio::time::sleep(Duration::from_millis(20)).await;
                    moving.notify_one();
                }
                "done"
            };
            assert_eq!(unstalled(work, &moving, stall).await, Some("done"));
        });
    }
    #[test]
    fn unconfigured_or_insecure_updaters_stay_disabled() {
        // Public example key from minisign-verify's own test vectors; no private key.
        let public_key = base64::engine::general_purpose::STANDARD.encode("untrusted comment: minisign public key E7620F1842B4E81F\nRWQf6LRCGA9i53mlYecO4IzT51TGPpvWucNSCh1CBM0QTaLn73Y7GFO3");
        assert!(!configured(&serde_json::json!({})));
        assert!(!configured(
            &serde_json::json!({"pubkey":"", "endpoints":["https://releases.piju.app/stable.json"]})
        ));
        assert!(!configured(
            &serde_json::json!({"pubkey":public_key, "endpoints":["http://releases.piju.app/stable.json"]})
        ));
        assert!(!configured(
            &serde_json::json!({"pubkey":public_key, "endpoints":["https://user:secret@releases.piju.app/stable.json"]})
        ));
        assert!(configured(
            &serde_json::json!({"pubkey":public_key, "endpoints":["https://releases.piju.app/stable.json"]})
        ));
        assert!(!configured(
            &serde_json::json!({"pubkey":public_key, "endpoints":["https://releases.piju.app/stable.json?token=secret"]})
        ));
    }
}
