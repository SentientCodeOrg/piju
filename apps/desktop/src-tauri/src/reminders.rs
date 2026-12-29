//! Task reminders rung by this computer — S2a of
//! `dev-docs/2026-09-25-desktop-os-integration.md`, Rust's side.
//!
//! Main computes the triggers (`chrome/reminders.ts`: the reader's open tasks
//! with an offset, the nearest 60 from 120 minutes ago, plus its local
//! snoozes) and describes them here on every revision; Rust owns the clock, so
//! a hidden (throttled) main never stalls one. Each trigger rings once per
//! device: its identifier (`piju.r.<task>.<epoch>`, core's `identifier()`) is
//! kept in the app's config, so a relaunch never rings it again.
//!
//! Windows rings from the focus tick (`lib.rs`'s `start_focus_tick`) with Done
//! and Snooze buttons. macOS (S2b, {@link mac}) hands every future trigger to
//! `UNUserNotificationCenter`, which rings it with the app hidden or quit.
//! Either answer is queued here ({@link deliver}) and main takes the queue
//! ({@link reminders_answers}) when it is told, and again once it is up — so
//! a button that launched the app waits for main instead of being lost.
#![cfg_attr(not(target_os = "macos"), allow(dead_code))] // the centre's diff (`plan`, `Flight`…) is macOS's alone

use serde::Deserialize;
use std::sync::Mutex;

/// The server's own catch-up window (`TaskReminderService`): a trigger older
/// than this — at launch, after a sleep — is remembered, never rung.
pub const CATCH_UP_MS: u64 = 120 * 60_000;
/// How many rung identifiers the config keeps: far more than 120 minutes of
/// a 60-trigger list can name.
const TOLD_MAX: usize = 200;
/// Main's cue to take the queued answers ({@link reminders_answers}).
pub const ACTION_EVENT: &str = "reminder:action";
/// The notification category, and its two buttons' identifiers — {@link answer}'s own words.
pub const CATEGORY: &str = "piju.reminder";
pub const ACTIONS: [&str; 2] = ["done", "snooze"];
/// Under the notification centre's 64-pending cap, with room to spare.
pub const PENDING_MAX: usize = 60;
/// core's `identifier()`: `piju.r.<32-hex token | i<id>>.<epoch seconds>`.
const PREFIX: &str = "piju.r.";

#[derive(Clone, Debug, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Reminder {
    pub identifier: String,
    /// Epoch ms.
    pub at: u64,
    /// The task's title.
    pub body: String,
    pub task_id: i64,
    pub client_token: Option<String>,
}

/// What main last described: the words, and the triggers. Signed out (main's
/// `null`) is the default: no words, no items.
#[derive(Clone, Debug, Default, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Schedule {
    pub title: String,
    pub done: String,
    pub snooze: String,
    pub items: Vec<Reminder>,
}

/// The schedule and the generation it came under: a later send always wins.
#[derive(Default)]
pub struct Reminders(pub Mutex<(Schedule, u64)>);

#[tauri::command]
pub fn reminders_schedule(state: tauri::State<'_, Reminders>, schedule: Option<Schedule>, generation: u64) {
    {
        let mut now = state.0.lock().unwrap();
        if generation < now.1 {
            return;
        }
        *now = (schedule.unwrap_or_default(), generation);
    }
    #[cfg(target_os = "macos")]
    mac::sync();
}

/// A request's words as the diff compares them: a new language or a renamed
/// task re-adds it (same identifier: the centre replaces it).
pub fn shown(title: &str, body: &str) -> String {
    format!("{title}\n{body}")
}

/// The notification centre's pending list (identifier, {@link shown}),
/// brought to the schedule: the stale identifiers to take out and the
/// triggers to add — what both hold, in the same words, stays (no churn).
/// Only future triggers are added, the nearest {@link PENDING_MAX}.
///
/// ⚠️ A PASSED ONE STILL IN THE SCHEDULE STAYS. After a wake the centre may
/// still list what it is about to ring: taking it back would untell it, and
/// the tick would ring it a second time. Stale is only what the schedule
/// dropped, or a future one past the nearest 60; off or signed out, every one of ours.
pub fn plan(schedule: &Schedule, pending: &[(String, String)], on: bool, now: u64) -> (Vec<String>, Vec<Reminder>) {
    let items: &[Reminder] = if on { &schedule.items } else { &[] };
    let mut wanted: Vec<&Reminder> = items.iter().filter(|item| item.at > now).collect();
    wanted.sort_by_key(|item| item.at);
    wanted.truncate(PENDING_MAX);
    let kept = |id: &String| items.iter().any(|item| &item.identifier == id && (item.at <= now || wanted.contains(&item)));
    let stale = ours(pending.iter().map(|(id, _)| id.clone())).into_iter().filter(|id| !kept(id)).collect();
    let new = wanted.into_iter()
        .filter(|item| !pending.contains(&(item.identifier.clone(), shown(&schedule.title, &item.body))))
        .cloned().collect();
    (stale, new)
}

/// Settings › Desktop's notification row, and why nothing rings: run from a
/// real `.app` ({@link mac::bundled}), the centre's authorization, how many of
/// ours it holds, and its last refusal.
#[derive(Clone, Debug, Default, PartialEq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    pub bundled: bool,
    /// `notAsked`, `allowed`, `blocked`, or `unknown` (unread, or no bundle).
    pub auth: &'static str,
    pub pending: Option<usize>,
    pub last_error: Option<String>,
}

/// `UNAuthorizationStatus`'s raw value, as the row words it. Provisional and
/// ephemeral ring too.
pub fn auth_word(raw: isize) -> &'static str {
    match raw {
        0 => "notAsked",
        1 => "blocked",
        2..=4 => "allowed",
        _ => "unknown",
    }
}

/// The row's status, read from the centre now. Off the main thread (`async`):
/// it waits on the centre's own queue.
#[tauri::command(async)]
pub fn reminders_status() -> Status {
    #[cfg(target_os = "macos")]
    return mac::status();
    #[cfg(not(target_os = "macos"))]
    Status { bundled: true, auth: "allowed", pending: None, last_error: None }
}

/// "Allow notifications": ask macOS now. The answer comes back as
/// {@link STATUS_EVENT}; Windows asks nothing.
#[tauri::command(async)]
pub fn reminders_allow() {
    #[cfg(target_os = "macos")]
    mac::request();
}

/// Main's cue to read {@link reminders_status} again: an authorization request answered.
pub const STATUS_EVENT: &str = "reminders:status";

/// Our identifiers among the centre's — another sender's are never touched.
pub fn ours(ids: impl IntoIterator<Item = String>) -> Vec<String> {
    ids.into_iter().filter(|id| id.starts_with(PREFIX)).collect()
}

/// Off, or signed out (and so an account switch): what already rang goes too.
pub fn clears_delivered(schedule: &Schedule, on: bool) -> bool {
    !on || *schedule == Schedule::default()
}

/// `told` after a change: `held`, which the centre has just accepted (its add
/// completed without an error), is told — so the tick never rings it a second
/// time, now or after a relaunch — and `removed`, taken back before it rang,
/// is untold. The held ones move to the back, so trimming to the last two
/// hundred only ever drops what already rang. Whether it changed.
pub fn commit(told: &mut Vec<String>, removed: &[String], held: &[String]) -> bool {
    let before = told.clone();
    told.retain(|id| !removed.contains(id) && !held.contains(id));
    told.extend(held.iter().cloned());
    let excess = told.len().saturating_sub(TOLD_MAX);
    told.drain(..excess);
    *told != before
}

/// Whether this computer may ring now: macOS only once the notification centre
/// allows it; Windows always.
fn allowed() -> bool {
    #[cfg(target_os = "macos")]
    return mac::ALLOWED.load(std::sync::atomic::Ordering::Relaxed);
    #[cfg(not(target_os = "macos"))]
    true
}

/// Notifications turned off for PiJu in System Settings (macOS; never on Windows).
pub fn blocked() -> bool {
    #[cfg(target_os = "macos")]
    return mac::DENIED.load(std::sync::atomic::Ordering::Relaxed);
    #[cfg(not(target_os = "macos"))]
    false
}

/// The focus tick's {@link due}, when this computer may ring. Blocked (or not
/// yet asked), nothing rings and NOTHING IS MARKED TOLD: allowed later, what
/// passed meanwhile still rings, within the catch-up.
pub fn tick(items: &[Reminder], told: &mut Vec<String>, on: bool, at: u64) -> (Vec<Reminder>, bool) {
    if !allowed() {
        return (Vec::new(), false);
    }
    due(items, told, on, at)
}

/// Single flight for the centre's pending list: one ask at a time. A sync
/// while one is in flight marks it dirty, and the finish asks again — so a
/// newer schedule is never left to the older answer.
#[derive(Default)]
pub struct Flight {
    busy: bool,
    dirty: bool,
}

impl Flight {
    /// Whether to ask now; if not, the one in flight asks again when it finishes.
    pub fn start(&mut self) -> bool {
        self.dirty |= self.busy;
        !std::mem::replace(&mut self.busy, true)
    }

    /// Whether to ask again: something asked meanwhile. Otherwise idle.
    pub fn finish(&mut self) -> bool {
        self.busy = std::mem::take(&mut self.dirty);
        self.busy
    }
}

/// A callback from AppKit or the notification centre's queue: a panic must
/// not cross back into Objective-C, where it aborts the app.
pub fn contained(f: impl FnOnce()) {
    let _ = std::panic::catch_unwind(std::panic::AssertUnwindSafe(f));
}

/// One tick: the triggers to ring now, and whether `told` changed (write the
/// config). Each passed trigger is recorded once; it rings only when `on` and
/// under {@link CATCH_UP_MS} old — off or stale, it is remembered unrung.
pub fn due(items: &[Reminder], told: &mut Vec<String>, on: bool, at: u64) -> (Vec<Reminder>, bool) {
    let mut ring = Vec::new();
    let mut changed = false;
    for item in items {
        if item.at > at || told.contains(&item.identifier) {
            continue;
        }
        told.push(item.identifier.clone());
        changed = true;
        if on && at - item.at < CATCH_UP_MS {
            ring.push(item.clone());
        }
    }
    let excess = told.len().saturating_sub(TOLD_MAX);
    told.drain(..excess);
    (ring, changed)
}

/// A button's answer, for main — `None` for a click on the body.
#[derive(Clone, Debug, PartialEq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Answer {
    pub action: &'static str,
    pub identifier: String,
    pub task_id: i64,
    pub client_token: Option<String>,
}

pub fn answer(action: Option<&str>, item: &Reminder) -> Option<Answer> {
    let action = match action? {
        "done" => "done",
        "snooze" => "snooze",
        _ => return None,
    };
    Some(Answer { action, identifier: item.identifier.clone(), task_id: item.task_id, client_token: item.client_token.clone() })
}

/// A button's answer from the identifier alone — all a notification that
/// launched the app carries. The token when there is one (main finds the task
/// by it), else the id.
pub fn answer_to(action: &str, identifier: &str) -> Option<Answer> {
    let (tag, _) = identifier.strip_prefix(PREFIX)?.rsplit_once('.')?;
    let (task_id, client_token) = match tag.strip_prefix('i') {
        Some(id) => (id.parse().ok()?, None),
        None if tag.len() == 32 && tag.chars().all(|c| c.is_ascii_hexdigit()) => (0, Some(tag.to_string())),
        None => return None,
    };
    answer(Some(action), &Reminder { identifier: identifier.into(), at: 0, body: String::new(), task_id, client_token })
}

/// Answers not yet taken by main, oldest first.
#[derive(Default)]
pub struct Answers(pub Mutex<Vec<Answer>>);

/// Queue an answer and cue main. Main may not be up yet (a button that
/// launched the app) — it takes the queue once it is.
pub fn deliver<R: tauri::Runtime>(app: &tauri::AppHandle<R>, said: Answer) {
    use tauri::{Emitter, Manager};

    if let Some(queue) = app.try_state::<Answers>()
        && let Ok(mut queue) = queue.0.lock()
    {
        queue.push(said);
    }
    let _ = app.emit_to("main", ACTION_EVENT, ());
}

/// Main takes every queued answer, each exactly once.
#[tauri::command]
pub fn reminders_answers(state: tauri::State<'_, Answers>) -> Vec<Answer> {
    state.0.lock().map(|mut queue| std::mem::take(&mut *queue)).unwrap_or_default()
}

/// `add_button`'s `content` lands in an XML attribute (`content='{}'`) that
/// the crate does not escape itself — unlike `title`/`text1`, which do. Only
/// `&`, `<`, `>`, `'` and `"` are special in that position.
#[cfg_attr(not(windows), allow(dead_code))]
pub fn escape_xml(s: &str) -> String {
    s.chars().fold(String::with_capacity(s.len()), |mut out, c| {
        match c {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '\'' => out.push_str("&apos;"),
            '"' => out.push_str("&quot;"),
            _ => out.push(c),
        }
        out
    })
}

/// A Windows toast with Done and Snooze. The app id is the bundle's, except
/// from `target/` (an unregistered dev run), which borrows PowerShell's —
/// `tauri-plugin-notification`'s own rule.
///
/// ⚠️ UNPACKAGED (a `target/` dev run), only a click on the banner itself is
/// guaranteed to reach the app: Action Center keeps the toast after it falls
/// off screen, but a click from there, or a button press once it has, needs
/// the AUMID registered the way a packaged install does it — unverified here
/// for want of a real Windows machine; check on one before relying on it.
#[cfg(windows)]
pub fn ring(app: &tauri::AppHandle, schedule: &Schedule, item: &Reminder) {
    use tauri_winrt_notification::Toast;

    let dev = tauri::utils::platform::current_exe()
        .ok()
        .and_then(|exe| exe.parent().map(|dir| dir.ends_with("target/debug") || dir.ends_with("target/release")))
        .unwrap_or(true);
    let id = if dev { Toast::POWERSHELL_APP_ID.to_string() } else { app.config().identifier.clone() };
    let (handle, rung) = (app.clone(), item.clone());
    let _ = Toast::new(&id)
        .title(&schedule.title)
        .text1(&item.body)
        .add_button(&escape_xml(&schedule.done), ACTIONS[0])
        .add_button(&escape_xml(&schedule.snooze), ACTIONS[1])
        .on_activated(move |action| {
            contained(|| match answer(action.as_deref(), &rung) {
                Some(said) => deliver(&handle, said),
                None => crate::show_main(&handle),
            });
            Ok(())
        })
        .show();
}

/// S2b: macOS, through `UNUserNotificationCenter` — every future trigger is
/// handed to the centre, which rings it with the app hidden or quit.
///
/// ⚠️ EVERY CALLBACK IS {@link contained}, AND NOTHING HERE UNWRAPS. The
/// delegate runs on AppKit's thread and the completion blocks on the centre's
/// own queue; a panic unwinding into Objective-C aborts the app. Each
/// completion handler the delegate is handed is called exactly once.
///
/// ⚠️ ONLY IN A BUNDLE. The centre raises an Objective-C exception — which no
/// `catch_unwind` holds — for a process with no bundle (`tauri dev`'s bare
/// binary), so {@link install} does nothing there and neither does the rest.
#[cfg(target_os = "macos")]
pub mod mac {
    use super::{answer_to, auth_word, clears_delivered, commit, contained, deliver, ours, plan, shown, Flight, Reminder, Reminders, Schedule, Status, ACTIONS, CATEGORY, STATUS_EVENT};
    use block2::{DynBlock, RcBlock};
    use objc2::rc::Retained;
    use objc2::runtime::{Bool, NSObject, NSObjectProtocol, ProtocolObject};
    use objc2::{define_class, msg_send, ClassType};
    use objc2_foundation::{NSArray, NSBundle, NSCalendar, NSCalendarUnit, NSDate, NSError, NSSet, NSString};
    use objc2_user_notifications::{
        UNAuthorizationOptions, UNAuthorizationStatus, UNCalendarNotificationTrigger, UNMutableNotificationContent, UNNotification,
        UNNotificationAction, UNNotificationActionOptions, UNNotificationCategory, UNNotificationCategoryOptions,
        UNNotificationDefaultActionIdentifier, UNNotificationPresentationOptions, UNNotificationRequest, UNNotificationResponse,
        UNNotificationSetting, UNNotificationSettings, UNNotificationSound, UNUserNotificationCenter, UNUserNotificationCenterDelegate,
    };
    use std::ptr::NonNull;
    use std::sync::atomic::{AtomicBool, Ordering::Relaxed};
    use std::sync::{Mutex, OnceLock};
    use tauri::{Emitter, Manager};

    static APP: OnceLock<tauri::AppHandle> = OnceLock::new();
    /// The Done and Snooze words last registered: the category is set again only when they change.
    static WORDS: Mutex<Option<(String, String)>> = Mutex::new(None);
    /// The centre's authorization, as last read: allowed to ring, and turned off in System Settings.
    pub(super) static ALLOWED: AtomicBool = AtomicBool::new(false);
    pub(super) static DENIED: AtomicBool = AtomicBool::new(false);
    static FLIGHT: Mutex<Flight> = Mutex::new(Flight { busy: false, dirty: false });
    /// The centre's last refusal (a request, an add) or exception, for {@link status}.
    static LAST_ERROR: Mutex<Option<String>> = Mutex::new(None);

    fn failed(what: String) {
        if let Ok(mut last) = LAST_ERROR.lock() {
            *last = Some(what);
        }
    }

    /// An `NSError` as the diagnostic says it: domain, code and words — never more.
    fn describe(error: &NSError) -> String {
        format!("{} {}: {}", error.domain(), error.code(), error.localizedDescription())
    }

    /// A call into the centre: a panic is {@link contained}, and an
    /// Objective-C exception — which no `catch_unwind` holds — is caught by
    /// objc2 and becomes the last error instead of an abort. NOT one thrown
    /// inside a `dispatch_once` (`currentNotificationCenter` with no bundle):
    /// libdispatch terminates on it, `@try` or not — hence the bundle gate.
    pub fn guarded(what: &str, f: impl FnOnce()) {
        contained(|| {
            if let Err(exception) = objc2::exception::catch(std::panic::AssertUnwindSafe(f)) {
                failed(format!("{what}: {}", exception.map(|e| format!("{e:?}")).unwrap_or_default()));
            }
        });
    }

    define_class!(
        #[unsafe(super(NSObject))]
        #[name = "PijuReminderDelegate"]
        struct Delegate;

        unsafe impl NSObjectProtocol for Delegate {}

        unsafe impl UNUserNotificationCenterDelegate for Delegate {
            /// PiJu frontmost: the reminder still shows, as a banner with its sound.
            #[unsafe(method(userNotificationCenter:willPresentNotification:withCompletionHandler:))]
            fn will_present(
                &self,
                _center: &UNUserNotificationCenter,
                _notification: &UNNotification,
                handler: &DynBlock<dyn Fn(UNNotificationPresentationOptions)>,
            ) {
                contained(|| {
                    handler.call((UNNotificationPresentationOptions::Banner
                        | UNNotificationPresentationOptions::List
                        | UNNotificationPresentationOptions::Sound,));
                });
            }

            /// Done or Snooze to main (queued until it is up); a click on the body shows main.
            #[unsafe(method(userNotificationCenter:didReceiveNotificationResponse:withCompletionHandler:))]
            fn did_receive(&self, _center: &UNUserNotificationCenter, response: &UNNotificationResponse, handler: &DynBlock<dyn Fn()>) {
                contained(|| respond(response));
                contained(|| handler.call(()));
            }
        }
    );

    fn respond(response: &UNNotificationResponse) {
        let Some(app) = APP.get() else { return };
        let action = response.actionIdentifier().to_string();
        if action == unsafe { UNNotificationDefaultActionIdentifier }.to_string() {
            crate::show_main(app);
            return;
        }
        let identifier = response.notification().request().identifier().to_string();
        if let Some(said) = answer_to(&action, &identifier) {
            deliver(app, said);
        }
    }

    /// A bundle the centre accepts: an identifier, AND run from inside a
    /// `.app` — `tauri dev` embeds an Info.plist in its bare binary, so the
    /// identifier alone would let it through.
    pub fn bundled(identifier: bool, exe: &str) -> bool {
        identifier && exe.contains(".app/Contents/MacOS/")
    }

    /// The delegate, once, from `setup` — before launch ends, so a button that
    /// launched the app is heard. Nothing outside a bundle.
    pub fn install(app: &tauri::AppHandle) {
        let exe = std::env::current_exe().map(|exe| exe.to_string_lossy().into_owned()).unwrap_or_default();
        if !bundled(NSBundle::mainBundle().bundleIdentifier().is_some(), &exe) || APP.set(app.clone()).is_err() {
            return;
        }
        let delegate: Retained<Delegate> = unsafe { msg_send![Delegate::class(), new] };
        UNUserNotificationCenter::currentNotificationCenter().setDelegate(Some(ProtocolObject::from_ref(&*delegate)));
        // The centre holds its delegate weakly: this one lives as long as the app.
        std::mem::forget(delegate);
    }

    fn now() -> u64 {
        std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|since| since.as_millis() as u64).unwrap_or_default()
    }

    /// The schedule held and the toggle, or nothing if either lock is poisoned.
    fn held(app: &tauri::AppHandle) -> Option<(Schedule, bool)> {
        let schedule = app.state::<Reminders>().0.lock().ok()?.0.clone();
        let on = app.state::<crate::Shortcuts>().0.lock().ok()?.0.reminders;
        Some((schedule, on))
    }

    fn ids(ids: &[String]) -> Retained<NSArray<NSString>> {
        let ids: Vec<Retained<NSString>> = ids.iter().map(|id| NSString::from_str(id)).collect();
        NSArray::from_retained_slice(&ids)
    }

    /// Bring the centre to the schedule held now — on every schedule and on
    /// the toggle. The authorization is read each time (Settings shows a
    /// block); permission is asked lazily, the first time the toggle is on
    /// and there is a trigger to ring. The pending diff runs whatever the
    /// authorization — taking back needs none; only adding waits for it.
    pub fn sync() {
        let Some(app) = APP.get() else { return };
        let Some((schedule, on)) = held(app) else { return };
        let center = UNUserNotificationCenter::currentNotificationCenter();
        let ask = on && !schedule.items.is_empty();
        if clears_delivered(&schedule, on) {
            delivered(&center);
        } else if ask {
            categories(&center, &schedule);
        }
        settings(&center, move |status| {
            let center = UNUserNotificationCenter::currentNotificationCenter();
            if ask && status == UNAuthorizationStatus::NotDetermined {
                authorize(&center);
            }
            pending(&center);
        });
    }

    /// Read the authorization — ALLOWED and DENIED follow it — then `then` with it.
    fn settings(center: &UNUserNotificationCenter, then: impl Fn(UNAuthorizationStatus) + 'static) {
        let read = RcBlock::new(move |settings: NonNull<UNNotificationSettings>| {
            guarded("settings", || {
                let status = unsafe { settings.as_ref() }.authorizationStatus();
                let word = auth_word(status.0);
                ALLOWED.store(word == "allowed", Relaxed);
                DENIED.store(word == "blocked", Relaxed);
                then(status);
            })
        });
        guarded("settings", || center.getNotificationSettingsWithCompletionHandler(&read));
    }

    /// Ask for permission. The answer is read back from the centre, NEVER
    /// inferred from `granted`: a refused request (an unsigned build, whose
    /// code identity is not its bundle's) comes back ungranted with an error
    /// and no prompt — that is not the reader turning PiJu off, and it is
    /// kept as the last error. Main is cued to read the row again.
    fn authorize(center: &UNUserNotificationCenter) {
        let asked = RcBlock::new(|granted: Bool, error: *mut NSError| {
            guarded("authorize", || {
                if let Some(error) = unsafe { error.as_ref() } {
                    failed(describe(error));
                }
                // The adds wait for ALLOWED, which the read sets: pending after it.
                settings(&UNUserNotificationCenter::currentNotificationCenter(), move |_| {
                    if let Some(app) = APP.get() {
                        let _ = app.emit_to("main", STATUS_EVENT, ());
                    }
                    if granted.as_bool() {
                        pending(&UNUserNotificationCenter::currentNotificationCenter());
                    }
                });
            })
        });
        guarded("authorize", || {
            center.requestAuthorizationWithOptions_completionHandler(UNAuthorizationOptions::Alert | UNAuthorizationOptions::Sound | UNAuthorizationOptions::Badge, &asked)
        });
    }

    /// The Dock badge: once PiJu is registered with the centre, macOS draws
    /// `NSDockTile`'s label only under its Badges permission, which `authorize`
    /// once left out. Asked once a launch, and only of a reader who already
    /// allowed notifications and lacks Badges: never the first prompt (that is
    /// `sync()`'s, lazily, and it now includes Badge).
    pub fn badge() {
        static ASKED: AtomicBool = AtomicBool::new(false);
        if APP.get().is_none() || ASKED.swap(true, Relaxed) {
            return;
        }
        let read = RcBlock::new(|settings: NonNull<UNNotificationSettings>| {
            guarded("badge", || {
                let settings = unsafe { settings.as_ref() };
                let answered = matches!(settings.authorizationStatus(), UNAuthorizationStatus::Authorized | UNAuthorizationStatus::Provisional);
                if answered && settings.badgeSetting() != UNNotificationSetting::Enabled {
                    authorize(&UNUserNotificationCenter::currentNotificationCenter());
                }
            })
        });
        guarded("badge", || UNUserNotificationCenter::currentNotificationCenter().getNotificationSettingsWithCompletionHandler(&read));
    }

    /// "Allow notifications": ask now, whatever the toggle and the schedule. Nothing outside a bundle.
    pub fn request() {
        if APP.get().is_some() {
            authorize(&UNUserNotificationCenter::currentNotificationCenter());
        }
    }

    /// {@link Status}, read now: the authorization and our pending count,
    /// each waited for a moment on the centre's queue (`unknown`/`None` if it
    /// never answers). Nothing touches the centre outside a bundle — it would throw.
    pub fn status() -> Status {
        use std::sync::mpsc::channel;
        use std::time::Duration;

        let mut said = Status {
            bundled: APP.get().is_some(),
            auth: "unknown",
            pending: None,
            last_error: LAST_ERROR.lock().ok().and_then(|last| last.clone()),
        };
        if !said.bundled {
            return said;
        }
        let center = UNUserNotificationCenter::currentNotificationCenter();
        let (auth, heard) = channel();
        settings(&center, move |status| { let _ = auth.send(auth_word(status.0)); });
        said.auth = heard.recv_timeout(Duration::from_secs(2)).unwrap_or("unknown");
        let (count, heard) = channel();
        let then = RcBlock::new(move |requests: NonNull<NSArray<UNNotificationRequest>>| {
            guarded("pending", || {
                let _ = count.send(ours(unsafe { requests.as_ref() }.iter().map(|request| request.identifier().to_string())).len());
            })
        });
        guarded("pending", || center.getPendingNotificationRequestsWithCompletionHandler(&then));
        said.pending = heard.recv_timeout(Duration::from_secs(2)).ok();
        // Read again: a read above may have failed.
        said.last_error = LAST_ERROR.lock().ok().and_then(|last| last.clone());
        said
    }

    /// Off, signed out or switched account: what already rang goes from the centre too.
    fn delivered(center: &UNUserNotificationCenter) {
        let then = RcBlock::new(|notes: NonNull<NSArray<UNNotification>>| {
            contained(|| {
                let rang = ours(unsafe { notes.as_ref() }.iter().map(|note| note.request().identifier().to_string()));
                if !rang.is_empty() {
                    UNUserNotificationCenter::currentNotificationCenter().removeDeliveredNotificationsWithIdentifiers(&ids(&rang));
                }
            })
        });
        center.getDeliveredNotificationsWithCompletionHandler(&then);
    }

    fn categories(center: &UNUserNotificationCenter, schedule: &Schedule) {
        let words = (schedule.done.clone(), schedule.snooze.clone());
        let Ok(mut last) = WORDS.lock() else { return };
        if last.as_ref() == Some(&words) {
            return;
        }
        let actions = NSArray::from_retained_slice(&[
            UNNotificationAction::actionWithIdentifier_title_options(&NSString::from_str(ACTIONS[0]), &NSString::from_str(&words.0), UNNotificationActionOptions::empty()),
            UNNotificationAction::actionWithIdentifier_title_options(&NSString::from_str(ACTIONS[1]), &NSString::from_str(&words.1), UNNotificationActionOptions::empty()),
        ]);
        let category = UNNotificationCategory::categoryWithIdentifier_actions_intentIdentifiers_options(
            &NSString::from_str(CATEGORY),
            &actions,
            &NSArray::new(),
            UNNotificationCategoryOptions::empty(),
        );
        center.setNotificationCategories(&NSSet::from_retained_slice(&[category]));
        *last = Some(words);
    }

    /// Ask the centre what it holds, then diff ({@link apply}) — one ask in
    /// flight ({@link Flight}); a sync meanwhile asks again after it.
    fn pending(center: &UNUserNotificationCenter) {
        if FLIGHT.lock().is_ok_and(|mut flight| flight.start()) {
            ask(center);
        }
    }

    fn ask(center: &UNUserNotificationCenter) {
        let then = RcBlock::new(|requests: NonNull<NSArray<UNNotificationRequest>>| {
            contained(|| apply(unsafe { requests.as_ref() }));
            contained(|| {
                if FLIGHT.lock().is_ok_and(|mut flight| flight.finish()) {
                    ask(&UNUserNotificationCenter::currentNotificationCenter());
                }
            });
        });
        center.getPendingNotificationRequestsWithCompletionHandler(&then);
    }

    /// Reads the schedule as it is NOW, not as it was when asked. Takes back
    /// the stale (untold) whatever the authorization; adds only when allowed.
    fn apply(requests: &NSArray<UNNotificationRequest>) {
        let Some(app) = APP.get() else { return };
        let pending: Vec<(String, String)> = requests.iter()
            .map(|request| {
                let content = request.content();
                (request.identifier().to_string(), shown(&content.title().to_string(), &content.body().to_string()))
            })
            .collect();
        let at = now();
        // Both locks let go before the centre is called: an add's completion takes the config's.
        let (schedule, stale, new) = {
            let held = app.state::<Reminders>();
            let Ok(held) = held.0.lock() else { return };
            let config = app.state::<crate::Shortcuts>();
            let Ok(mut config) = config.0.lock() else { return };
            let (stale, new) = plan(&held.0, &pending, config.0.reminders, at);
            if commit(&mut config.0.reminders_told, &stale, &[])
                && let Ok(dir) = app.path().app_config_dir()
            {
                let _ = config.0.write(&dir);
            }
            (held.0.clone(), stale, new)
        };
        let center = UNUserNotificationCenter::currentNotificationCenter();
        if !stale.is_empty() {
            center.removePendingNotificationRequestsWithIdentifiers(&ids(&stale));
        }
        if ALLOWED.load(Relaxed) {
            for item in &new {
                add(&center, &schedule, item, Some(fire_at(item.at, at)));
            }
        }
    }

    /// The instant a trigger is handed over for: its own, but at least a
    /// second ahead once cut to whole seconds — a calendar trigger in the past never fires.
    pub fn fire_at(at: u64, now: u64) -> u64 {
        at.max(now + 2_000) / 1_000 * 1_000
    }

    /// One request: at `at` (epoch ms), as a calendar date in the device's
    /// current zone — a clock or zone change while quit is followed — or at
    /// once (`None`). Told only once the centre has accepted it: a refusal
    /// (notifications blocked) or a quit before it lands leaves it to the tick.
    fn add(center: &UNUserNotificationCenter, schedule: &Schedule, item: &Reminder, at: Option<u64>) {
        let content = UNMutableNotificationContent::new();
        content.setTitle(&NSString::from_str(&schedule.title));
        content.setBody(&NSString::from_str(&item.body));
        content.setCategoryIdentifier(&NSString::from_str(CATEGORY));
        content.setSound(Some(&UNNotificationSound::defaultSound()));
        let trigger = at.map(|at| {
            let date = NSDate::dateWithTimeIntervalSince1970(at as f64 / 1000.0);
            let units = NSCalendarUnit::Era | NSCalendarUnit::Year | NSCalendarUnit::Month | NSCalendarUnit::Day
                | NSCalendarUnit::Hour | NSCalendarUnit::Minute | NSCalendarUnit::Second;
            let parts = NSCalendar::currentCalendar().components_fromDate(units, &date);
            UNCalendarNotificationTrigger::triggerWithDateMatchingComponents_repeats(&parts, false)
        });
        let request = UNNotificationRequest::requestWithIdentifier_content_trigger(
            &NSString::from_str(&item.identifier),
            &content,
            trigger.as_deref().map(|trigger| &**trigger),
        );
        let identifier = item.identifier.clone();
        let then = RcBlock::new(move |error: *mut NSError| {
            contained(|| match unsafe { error.as_ref() } {
                None => told(&identifier),
                Some(error) => failed(describe(error)),
            })
        });
        center.addNotificationRequest_withCompletionHandler(&request, Some(&then));
    }

    /// The centre accepted it: told, so the tick never rings it too, nor a relaunch.
    fn told(identifier: &str) {
        let Some(app) = APP.get() else { return };
        let config = app.state::<crate::Shortcuts>();
        let Ok(mut config) = config.0.lock() else { return };
        if commit(&mut config.0.reminders_told, &[], &[identifier.to_string()])
            && let Ok(dir) = app.path().app_config_dir()
        {
            let _ = config.0.write(&dir);
        }
    }

    /// The tick's catch-up: a trigger never handed over in time, rung now.
    pub fn ring(_app: &tauri::AppHandle, schedule: &Schedule, item: &Reminder) {
        if APP.get().is_some() {
            add(&UNUserNotificationCenter::currentNotificationCenter(), schedule, item, None);
        }
    }
}

#[cfg(target_os = "macos")]
pub use mac::ring;

#[cfg(test)]
mod tests {
    use super::*;

    const MIN: u64 = 60_000;
    const T0: u64 = 1_800_000_000_000;

    fn at(identifier: &str, at: u64) -> Reminder {
        Reminder { identifier: identifier.into(), at, body: "Call Anna".into(), task_id: 12, client_token: None }
    }

    fn ids(ring: &[Reminder]) -> Vec<&str> {
        ring.iter().map(|one| one.identifier.as_str()).collect()
    }

    fn schedule(items: &[Reminder]) -> Schedule {
        Schedule { title: "Reminder".into(), done: "Done".into(), snooze: "Snooze".into(), items: items.to_vec() }
    }

    /// The centre's pending list as `apply` reads it: each in the schedule's words.
    fn held(ids: &[&str]) -> Vec<(String, String)> {
        ids.iter().map(|id| (id.to_string(), shown("Reminder", "Call Anna"))).collect()
    }

    #[test]
    fn a_trigger_rings_once_when_due_and_never_again() {
        let items = [at("a", T0), at("b", T0 + 5 * MIN)];
        let mut told = Vec::new();
        assert_eq!(due(&items, &mut told, true, T0 - 1), (vec![], false));
        let (ring, changed) = due(&items, &mut told, true, T0 + 500);
        assert_eq!((ids(&ring), changed), (vec!["a"], true));
        assert_eq!(due(&items, &mut told, true, T0 + 1_500), (vec![], false));
        assert_eq!(ids(&due(&items, &mut told, true, T0 + 5 * MIN).0), vec!["b"]);
    }

    /// The stale drop: older than the server's 120-minute catch-up (a launch
    /// or a wake long after it) is remembered, not rung; younger still rings.
    #[test]
    fn a_trigger_past_the_catch_up_window_is_dropped() {
        let items = [at("old", T0 - 121 * MIN), at("late", T0 - 119 * MIN)];
        let mut told = Vec::new();
        assert_eq!(ids(&due(&items, &mut told, true, T0).0), vec!["late"]);
        assert_eq!(told, vec!["old".to_string(), "late".to_string()]);
    }

    /// "Remind me on this Mac" off: nothing rings — and turning it back on
    /// later rings no burst of what passed meanwhile.
    #[test]
    fn the_toggle_off_rings_nothing() {
        let items = [at("a", T0)];
        let mut told = Vec::new();
        assert_eq!(due(&items, &mut told, false, T0 + 500), (vec![], true));
        assert_eq!(due(&items, &mut told, true, T0 + 1_500), (vec![], false));
    }

    #[test]
    fn the_told_list_keeps_the_latest_two_hundred() {
        let items: Vec<Reminder> = (0..250).map(|n| at(&format!("r{n}"), T0 + n)).collect();
        let mut told = Vec::new();
        due(&items, &mut told, true, T0 + 1_000);
        assert_eq!(told.len(), 200);
        assert_eq!(told[0], "r50");
    }

    #[test]
    fn escape_xml_covers_what_add_button_does_not() {
        assert_eq!(escape_xml("Snooze 10 min"), "Snooze 10 min");
        assert_eq!(escape_xml(r#"<Tom & "Jerry's" Task>"#), "&lt;Tom &amp; &quot;Jerry&apos;s&quot; Task&gt;");
    }

    #[test]
    fn a_button_answers_main_and_the_body_does_not() {
        let item = Reminder { client_token: Some("ab".into()), ..at("piju.r.ab.1", T0) };
        assert_eq!(
            answer(Some("snooze"), &item),
            Some(Answer { action: "snooze", identifier: "piju.r.ab.1".into(), task_id: 12, client_token: Some("ab".into()) })
        );
        assert_eq!(answer(Some("done"), &item).map(|said| said.action), Some("done"));
        assert_eq!(answer(None, &item), None);
        assert_eq!(answer(Some("other"), &item), None);
    }

    #[test]
    fn a_late_schedule_never_lands_after_a_newer_one() {
        use tauri::Manager;

        let app = tauri::test::mock_builder()
            .manage(Reminders::default())
            .build(tauri::generate_context!(test = true))
            .expect("mock app");
        let state = app.state::<Reminders>();
        let one = Schedule { items: vec![at("a", T0)], ..Schedule::default() };
        reminders_schedule(state.clone(), None, 20);
        reminders_schedule(state.clone(), Some(one.clone()), 10);
        assert_eq!(state.0.lock().unwrap().0, Schedule::default());
        reminders_schedule(state.clone(), Some(one.clone()), 21);
        assert_eq!(state.0.lock().unwrap().0, one);
    }

    /// S2b: the pending list is diffed, never cleared and refilled — the OS churns otherwise.
    #[test]
    fn the_pending_diff_takes_out_the_stale_adds_the_new_and_keeps_the_rest() {
        let items = schedule(&[at("piju.r.i1.1", T0 - MIN), at("piju.r.i2.2", T0 + MIN), at("piju.r.i3.3", T0 + 2 * MIN)]);
        let pending = held(&["piju.r.i2.2", "piju.r.i9.9", "someone.elses"]);
        let (stale, new) = plan(&items, &pending, true, T0);
        assert_eq!(stale, vec!["piju.r.i9.9".to_string()], "stale out; another sender's request untouched");
        assert_eq!(ids(&new), vec!["piju.r.i3.3"], "new in; the kept one not re-added; the passed one is the tick's");
    }

    #[test]
    fn at_most_sixty_are_pending_the_nearest() {
        let items: Vec<Reminder> = (0..70).rev().map(|n| at(&format!("piju.r.i{n}.{n}"), T0 + (n + 1) * MIN)).collect();
        let (_, new) = plan(&schedule(&items), &[], true, T0);
        assert_eq!(new.len(), PENDING_MAX);
        assert_eq!(PENDING_MAX, 60);
        assert_eq!((new[0].identifier.as_str(), new[59].identifier.as_str()), ("piju.r.i0.0", "piju.r.i59.59"));
    }

    /// Off, or signed out (main's `null` sends no items): every one of ours is taken back.
    #[test]
    fn the_toggle_off_or_a_sign_out_clears_every_pending_one() {
        let items = schedule(&[at("piju.r.i2.2", T0 + MIN), at("piju.r.i1.1", T0 - MIN)]);
        let pending = held(&["piju.r.i2.2", "piju.r.i1.1"]);
        let all = vec!["piju.r.i2.2".to_string(), "piju.r.i1.1".to_string()];
        assert_eq!(plan(&items, &pending, false, T0), (all.clone(), vec![]));
        assert_eq!(plan(&Schedule::default(), &pending, true, T0), (all, vec![]));
    }

    /// M1, the wake race: the Mac wakes past a trigger the centre still lists
    /// (about to ring it). It stays pending and told — taking it back would
    /// untell it, and the tick would ring it a second time.
    #[test]
    fn a_passed_trigger_the_centre_still_holds_stays_and_rings_once() {
        let rung = at("piju.r.i2.2", T0);
        let mut told = vec![rung.identifier.clone()];
        let items = schedule(std::slice::from_ref(&rung));
        let (stale, new) = plan(&items, &held(&["piju.r.i2.2"]), true, T0 + 30 * MIN);
        assert_eq!((stale.clone(), new), (vec![], vec![]));
        commit(&mut told, &stale, &[]);
        assert_eq!(due(&items.items, &mut told, true, T0 + 30 * MIN).0, vec![], "the centre rings it; the tick does not");
        // Gone from the schedule (done elsewhere), or a future one pushed past the nearest 60: stale.
        assert_eq!(plan(&schedule(&[]), &held(&["piju.r.i2.2"]), true, T0 + MIN).0, vec!["piju.r.i2.2".to_string()]);
        let many: Vec<Reminder> = (0..61).map(|n| at(&format!("piju.r.i{n}.{n}"), T0 + (n + 1) * MIN)).collect();
        assert_eq!(plan(&schedule(&many), &held(&["piju.r.i60.60", "piju.r.i0.0"]), true, T0).0, vec!["piju.r.i60.60".to_string()]);
    }

    /// Changed words — a new language, a renamed task — re-add the pending
    /// request (the centre replaces it by identifier); the same words, nothing.
    #[test]
    fn changed_words_re_add_a_pending_trigger() {
        let items = schedule(&[at("piju.r.i2.2", T0 + MIN)]);
        assert_eq!(plan(&items, &held(&["piju.r.i2.2"]), true, T0), (vec![], vec![]));
        let italian = Schedule { title: "Promemoria".into(), ..items.clone() };
        assert_eq!(ids(&plan(&italian, &held(&["piju.r.i2.2"]), true, T0).1), vec!["piju.r.i2.2"]);
        let renamed = schedule(&[Reminder { body: "Call Anna back".into(), ..at("piju.r.i2.2", T0 + MIN) }]);
        assert_eq!(plan(&renamed, &held(&["piju.r.i2.2"]), true, T0).0, Vec::<String>::new(), "replaced, never taken out");
        assert_eq!(ids(&plan(&renamed, &held(&["piju.r.i2.2"]), true, T0).1), vec!["piju.r.i2.2"]);
    }

    /// Off, signed out or an account switch (main's `null`): delivered ones go
    /// too — ours only. Signed in with nothing to ring keeps what already rang.
    #[test]
    fn off_or_signed_out_clears_what_already_rang() {
        let one = schedule(&[at("piju.r.i2.2", T0 + MIN)]);
        assert!(clears_delivered(&one, false));
        assert!(clears_delivered(&Schedule::default(), true));
        assert!(!clears_delivered(&one, true));
        assert!(!clears_delivered(&schedule(&[]), true));
        assert_eq!(ours(["piju.r.i2.2".to_string(), "someone.elses".to_string()]), vec!["piju.r.i2.2".to_string()]);
    }

    /// L3: one ask in flight; a sync meanwhile asks once more after it, never lost.
    #[test]
    fn a_sync_during_one_in_flight_asks_again_after_it() {
        let mut flight = Flight::default();
        assert!(flight.start());
        assert!(!flight.start(), "in flight: not a second ask");
        assert!(!flight.start());
        assert!(flight.finish(), "a newer schedule arrived meanwhile: ask again");
        assert!(!flight.start(), "still in flight");
        assert!(flight.finish());
        assert!(!flight.finish(), "nothing newer: idle");
        assert!(flight.start());
    }

    /// What the centre holds is told (the tick never rings it again, nor a
    /// relaunch); what was taken back before it rang is untold.
    #[test]
    fn an_accepted_trigger_is_told_and_a_taken_back_one_is_not() {
        let mut told = vec!["rang".to_string(), "piju.r.i9.9".to_string()];
        assert!(commit(&mut told, &["piju.r.i9.9".to_string()], &["piju.r.i2.2".to_string()]));
        assert_eq!(told, vec!["rang".to_string(), "piju.r.i2.2".to_string()]);
        assert!(!commit(&mut told, &[], &["piju.r.i2.2".to_string()]), "a steady list writes nothing");
        let held = at("piju.r.i2.2", T0 + MIN);
        assert_eq!(due(std::slice::from_ref(&held), &mut told, true, held.at + 1).0, vec![], "the centre rang it; the tick does not");
        // The held ones are the newest: trimming drops only what already rang.
        let mut told: Vec<String> = (0..250).map(|n| format!("old{n}")).collect();
        commit(&mut told, &[], &["piju.r.i2.2".to_string()]);
        assert_eq!((told.len(), told.last().map(String::as_str)), (200, Some("piju.r.i2.2")));
    }

    /// One category, whose two buttons are the words `answer` understands.
    #[test]
    fn the_category_and_its_buttons_are_what_answer_reads() {
        assert_eq!(CATEGORY, "piju.reminder");
        assert_eq!(ACTIONS, ["done", "snooze"]);
        let item = at("piju.r.i12.1", T0);
        assert_eq!(ACTIONS.map(|action| answer(Some(action), &item).map(|said| said.action)), [Some("done"), Some("snooze")]);
    }

    /// A launch by a button carries only the identifier: the task comes out of it.
    #[test]
    fn an_answer_from_the_identifier_alone() {
        let hex = "0123456789abcdef0123456789abcdef";
        assert_eq!(
            answer_to("done", &format!("piju.r.{hex}.1800000000")),
            Some(Answer { action: "done", identifier: format!("piju.r.{hex}.1800000000"), task_id: 0, client_token: Some(hex.into()) })
        );
        assert_eq!(answer_to("snooze", "piju.r.i12.1800000000").map(|said| (said.task_id, said.client_token)), Some((12, None)));
        assert_eq!(answer_to("done", "piju.r.nothex.1"), None);
        assert_eq!(answer_to("com.apple.UNNotificationDefaultActionIdentifier", "piju.r.i12.1"), None);
        assert_eq!(answer_to("done", "other.i12.1"), None);
    }

    /// A panic in a callback stays in it: across Objective-C it would abort.
    #[test]
    fn a_panicking_callback_is_contained() {
        let mut after = false;
        contained(|| panic!("inside a delegate"));
        contained(|| after = true);
        assert!(after);
    }

    /// M2: blocked (or not yet allowed), the tick rings nothing and marks
    /// nothing told — allowed later, what passed still rings.
    #[cfg(target_os = "macos")]
    #[test]
    fn blocked_the_tick_rings_nothing_and_tells_nothing() {
        use std::sync::atomic::Ordering::Relaxed;

        let items = [at("piju.r.i2.2", T0)];
        let mut told = Vec::new();
        mac::ALLOWED.store(false, Relaxed);
        assert_eq!(tick(&items, &mut told, true, T0 + 500), (vec![], false));
        assert!(told.is_empty());
        mac::ALLOWED.store(true, Relaxed);
        assert_eq!(ids(&tick(&items, &mut told, true, T0 + 1_500).0), vec!["piju.r.i2.2"]);
        mac::DENIED.store(true, Relaxed);
        assert!(blocked());
        mac::DENIED.store(false, Relaxed);
    }

    /// M2 and L4: a trigger is told only once the centre accepted it (its
    /// add completed without an error) — never at hand-off, so a refusal or a
    /// quit before the adds land leaves it to the tick. Read from the source:
    /// the centre needs a signed bundle.
    #[test]
    fn a_trigger_is_told_only_from_an_errorless_add() {
        let source = include_str!("reminders.rs");
        let mac = &source[source.find("pub mod mac {").unwrap()..source.find("pub use mac::ring;").unwrap()];
        let tells: Vec<&str> = mac.lines().filter(|line| line.contains("reminders_told")).map(str::trim).collect();
        assert_eq!(tells, [
            "if commit(&mut config.0.reminders_told, &stale, &[])",
            "if commit(&mut config.0.reminders_told, &[], &[identifier.to_string()])",
        ], "apply only untells what it took back; `told` alone tells");
        assert_eq!(mac.matches("told(&").count(), 1);
        assert!(mac.contains("None => told(&identifier),"), "told only from an add with no error");
    }

    /// The row's words for `UNAuthorizationStatus`: not determined is "not
    /// asked" (the Allow button), never "blocked".
    #[test]
    fn the_authorization_as_the_row_says_it() {
        assert_eq!([0, 1, 2, 3, 4, 5, -1].map(auth_word), ["notAsked", "blocked", "allowed", "allowed", "allowed", "unknown", "unknown"]);
    }

    /// The owner's report: an unsigned build's request is refused with an
    /// error and no prompt, and the row said "blocked". The answer is read
    /// back from the centre; `granted` never sets DENIED, and the error is kept.
    #[test]
    fn a_refused_request_is_an_error_not_a_block() {
        let source = include_str!("reminders.rs");
        let body = &source[source.find("fn authorize(").unwrap()..source.find("pub fn request()").unwrap()];
        assert!(!body.contains("DENIED") && !body.contains("!granted"), "denial is the centre's status, not `!granted`");
        assert!(body.contains("failed(describe(error))"), "the refusal is the last error");
        assert!(body.contains("settings(&UNUserNotificationCenter"), "the status is read back");
    }

    /// Outside a bundle (this test binary) `currentNotificationCenter` throws
    /// from inside a `dispatch_once`, which terminates the process even under
    /// `@try` — so the status must never reach the centre without one (drop
    /// the gate and this test aborts). An exception thrown by a method itself
    /// is caught by `guarded` and kept as the last error.
    #[cfg(target_os = "macos")]
    #[test]
    fn no_bundle_asks_the_centre_nothing_and_an_objc_exception_is_the_last_error() {
        use objc2::{msg_send, runtime::AnyObject};

        assert_eq!(mac::status(), Status { bundled: false, auth: "unknown", pending: None, last_error: None });
        let empty = objc2_foundation::NSArray::<AnyObject>::new();
        mac::guarded("probe", || {
            let _: *mut AnyObject = unsafe { msg_send![&*empty, objectAtIndex: 5usize] };
        });
        let said = mac::status().last_error.expect("the exception is kept");
        assert!(said.starts_with("probe: ") && said.contains("NSRangeException"), "{said}");
    }

    /// L1: only a real bundle — an identifier AND run from inside a `.app`.
    #[cfg(target_os = "macos")]
    #[test]
    fn only_a_real_bundle_talks_to_the_centre() {
        assert!(mac::bundled(true, "/Applications/PiJu.app/Contents/MacOS/piju"));
        assert!(!mac::bundled(false, "/Applications/PiJu.app/Contents/MacOS/piju"), "no identifier: the centre would throw");
        assert!(!mac::bundled(true, "/src/apps/desktop/src-tauri/target/debug/piju"), "tauri dev embeds a plist, but is no bundle");
    }

    /// L6: a calendar trigger is at its own second, never less than one ahead once cut to seconds.
    #[cfg(target_os = "macos")]
    #[test]
    fn a_trigger_is_handed_over_at_least_a_second_ahead() {
        assert_eq!(mac::fire_at(T0 + 10 * MIN, T0), T0 + 10 * MIN);
        for now in [T0, T0 + 999, T0 + 500] {
            assert!(mac::fire_at(now + 1, now) >= now + 1_000, "{now}");
            assert_eq!(mac::fire_at(now + 1, now) % 1_000, 0);
        }
    }

    /// An answer that lands before main is up waits, and main takes it once.
    #[test]
    fn an_answer_queued_before_main_is_up_is_taken_once() {
        use tauri::Manager;

        let app = tauri::test::mock_builder().manage(Answers::default()).build(tauri::generate_context!(test = true)).expect("mock app");
        deliver(app.handle(), answer_to("done", "piju.r.i12.1").unwrap());
        let state = app.state::<Answers>();
        assert_eq!(reminders_answers(state.clone()).len(), 1);
        assert_eq!(reminders_answers(state), vec![]);
    }
}
