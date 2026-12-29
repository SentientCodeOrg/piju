//! Reminders import — S1b of `dev-docs/2026-09-25-desktop-os-integration.md`.
//!
//! One-off and repeatable, never a live sync: the reader picks a Reminders.app
//! list and a board, and each incomplete reminder becomes a `task.create`
//! through the queue ({@link crate::reminders_import}'s JS side,
//! `chrome/remindersImport.ts`). Reminders.app is never written to, and a
//! source reminder is never marked done — PiJu only reads. `client_token` is a
//! UUIDv5 of (account, `calendarItemExternalIdentifier`), computed in JS, so a
//! re-import is a no-op (`realIdFor`).
//!
//! Shares EventKit's authorization words with `calendars.rs` ({@link
//! crate::calendars::status} is keyed only on the raw `EKAuthorizationStatus`,
//! not the entity type) and its bundle gate with `reminders.rs`'s
//! notification-centre code ({@link crate::reminders::mac::bundled}). Mirrors
//! `calendars.rs`'s own store lifecycle too: a grant raises {@link mac::RESET}
//! (module-private) so a store made before it stops answering "no lists", and
//! every EventKit-touching command runs off the async workers, in a pool.
//!
//! `reminder_items` returns `Result`: a `Tauri`-visible error covers a fetch
//! timeout, a nil answer from EventKit, an unknown list id, a join failure and
//! a non-granted status — a genuinely empty list is still `Ok(vec![])`.
//!
//! macOS only; elsewhere every answer is empty and the status `unavailable`.
#![cfg_attr(not(target_os = "macos"), allow(dead_code))]

use serde::Serialize;

/// A list (an `EKCalendar` that carries reminders) for the picker.
#[derive(Serialize, Debug, PartialEq)]
pub struct ReminderList {
    pub id: String,
    pub title: String,
    pub color: Option<String>,
}

/// `granted`/`ask`/`denied`/`restricted`/`unavailable`, and the lists when granted.
#[derive(Serialize, Debug, PartialEq)]
pub struct RemindersFound {
    pub status: &'static str,
    pub lists: Vec<ReminderList>,
}

/// One alarm, read from whichever field EventKit set: an absolute trigger
/// (`at`, epoch seconds) or a relative one (`offset_seconds`, typically
/// negative — seconds before the due date). Never both. A geofence alarm (its
/// `EKAlarmProximity` isn't `none`) and one whose absolute trigger is more
/// than five years out are dropped before either field is ever read.
#[derive(Serialize, Debug, PartialEq, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Alarm {
    pub offset_seconds: Option<i64>,
    pub at: Option<i64>,
}

/// One incomplete reminder, EventKit's fields read nil-safely. `due_year`/
/// `due_month`/`due_day` are set together, whenever there is a due date at
/// all — EventKit's `NSDateComponentUndefined` on any one of the three reads
/// as no due date at all, not a due date with garbage in it; `due_hour`/
/// `due_minute` only when EventKit's date components carry a time of day (an
/// all-day reminder has neither). When the components carry an explicit
/// `timeZone` (nil is the common "floating" case), the hour/day pair is the
/// host's own zone, not the reminder's original one.
#[derive(Serialize, Debug, PartialEq, Clone)]
#[serde(rename_all = "camelCase")]
pub struct ImportReminder {
    pub id: String,
    pub title: String,
    pub notes: Option<String>,
    pub due_year: Option<i64>,
    pub due_month: Option<i64>,
    pub due_day: Option<i64>,
    pub due_hour: Option<i64>,
    pub due_minute: Option<i64>,
    pub priority: u64,
    pub alarms: Vec<Alarm>,
    pub has_recurrence_rules: bool,
}

/// EventKit's `NSDateComponentUndefined` (`NSIntegerMax`) — the sentinel an
/// hour/minute holds when the due date carries no time of day. Plain `i64` so
/// this file's pure functions need no objc2 crate (mac-only dependencies).
pub const UNDEFINED: i64 = i64::MAX;

/// A due date as EventKit's date components gave it, or none.
pub struct RawDue {
    pub year: i64,
    pub month: i64,
    pub day: i64,
    pub hour: i64,
    pub minute: i64,
}

/// One reminder as EventKit gave it, before `notes` filtering.
pub struct Raw {
    pub external_id: Option<String>,
    pub item_id: String,
    pub title: Option<String>,
    pub notes: Option<String>,
    pub due: Option<RawDue>,
    pub priority: u64,
    pub alarms: Vec<RawAlarm>,
    pub has_recurrence_rules: bool,
}

/// One alarm as EventKit gave it: absolute first, relative only when there is
/// no absolute date (mirrors {@link Alarm}'s own either/or). Geofence and
/// far-future alarms never reach this struct — `mac::raw` drops them first.
pub struct RawAlarm {
    pub absolute: Option<i64>,
    pub relative_offset: Option<i64>,
}

/// `calendarItemExternalIdentifier`, or `calendarItemIdentifier` when a
/// reminder that never left this Mac has none — always present either way.
pub fn external_id(external: Option<String>, item_id: &str) -> String {
    external.unwrap_or_else(|| item_id.to_string())
}

/// EventKit's reminder → the JS shape, blank notes dropped like
/// `calendars.rs`'s location/notes, and the undefined-hour/minute sentinel
/// turned into `None`.
pub fn import_reminder(raw: Raw) -> ImportReminder {
    let (due_year, due_month, due_day, due_hour, due_minute) = match raw.due {
        Some(due) => (
            Some(due.year),
            Some(due.month),
            Some(due.day),
            (due.hour != UNDEFINED).then_some(due.hour),
            (due.minute != UNDEFINED).then_some(due.minute),
        ),
        None => (None, None, None, None, None),
    };
    ImportReminder {
        id: external_id(raw.external_id, &raw.item_id),
        title: raw.title.unwrap_or_default(),
        notes: raw.notes.filter(|notes| !notes.trim().is_empty()),
        due_year,
        due_month,
        due_day,
        due_hour,
        due_minute,
        priority: raw.priority,
        alarms: raw
            .alarms
            .into_iter()
            .map(|alarm| Alarm { at: alarm.absolute, offset_seconds: alarm.absolute.is_none().then_some(alarm.relative_offset).flatten() })
            .collect(),
        has_recurrence_rules: raw.has_recurrence_rules,
    }
}

/// Main's cue to read {@link reminder_access} again: an authorization request answered.
pub const CHANGED_EVENT: &str = "reminders-import:changed";

/// The access status, read now — no ask, no side effect. A pure
/// `authorizationStatusForEntityType` read (`mac::access`), never a store.
#[tauri::command]
pub async fn reminder_access(app: tauri::AppHandle) -> &'static str {
    #[cfg(target_os = "macos")]
    return tauri::async_runtime::spawn_blocking(move || objc2::rc::autoreleasepool(|_| mac::access(&app))).await.unwrap_or("unavailable");
    #[cfg(not(target_os = "macos"))]
    {
        let _ = app;
        "unavailable"
    }
}

/// "Allow reminders": ask macOS now. The answer comes back as {@link CHANGED_EVENT}.
#[tauri::command]
pub async fn reminder_access_request(app: tauri::AppHandle) {
    #[cfg(target_os = "macos")]
    {
        let _ = tauri::async_runtime::spawn_blocking(move || objc2::rc::autoreleasepool(|_| mac::request(&app))).await;
    }
    #[cfg(not(target_os = "macos"))]
    let _ = app;
}

/// The lists for the picker. Empty, with the read status, unless access is granted.
#[tauri::command]
pub async fn reminder_lists(app: tauri::AppHandle) -> RemindersFound {
    let none = |status| RemindersFound { status, lists: Vec::new() };
    #[cfg(target_os = "macos")]
    return tauri::async_runtime::spawn_blocking(move || objc2::rc::autoreleasepool(|_| mac::lists(&app))).await.unwrap_or_else(|_| none("unavailable"));
    #[cfg(not(target_os = "macos"))]
    {
        let _ = app;
        none("unavailable")
    }
}

/// The incomplete reminders of one list. `Err` for a fetch timeout, a nil
/// answer from EventKit, an unknown list id, a non-granted status, or a
/// join failure off the blocking worker — Tauri turns any `Err(String)` into
/// a rejected JS promise. A genuinely empty (but valid) list is `Ok(vec![])`,
/// never an error.
#[tauri::command]
pub async fn reminder_items(app: tauri::AppHandle, list_id: String) -> Result<Vec<ImportReminder>, String> {
    #[cfg(target_os = "macos")]
    return tauri::async_runtime::spawn_blocking(move || objc2::rc::autoreleasepool(|_| mac::items(&app, &list_id)))
        .await
        .map_err(|error| error.to_string())
        .and_then(|result| result);
    #[cfg(not(target_os = "macos"))]
    {
        let _ = (app, list_id);
        Ok(Vec::new())
    }
}

/// EventKit, behind `calendars.rs`'s own long-lived store: reminders and
/// events share one `EKEventStore` per Apple's advice, so this module never
/// makes a second one — it borrows the store `calendars::mac` already owns is
/// not reachable from here (private), so this module keeps its own, exactly
/// like `calendars.rs` keeps its own apart from `reminders.rs`'s centre.
///
/// ⚠️ ONLY IN A BUNDLE ({@link bundled}). Every callback off EventKit's
/// completion queue is {@link crate::reminders::contained}.
#[cfg(target_os = "macos")]
mod mac {
    use super::{import_reminder, Raw, RawAlarm, RawDue, ReminderList, RemindersFound};
    use crate::calendars::{mac::color, status};
    use crate::reminders::contained;
    use objc2::rc::Retained;
    use objc2::runtime::{Bool, NSObjectProtocol};
    use objc2::{msg_send, sel};
    use objc2_event_kit::{EKAlarmProximity, EKEntityType, EKEventStore, EKReminder};
    use objc2_foundation::{NSArray, NSBundle, NSCalendar, NSDateComponents, NSError, NSString, NSTimeZone};
    use std::sync::atomic::Ordering::Relaxed;
    use std::sync::mpsc::{channel, Receiver};
    use std::sync::{Mutex, PoisonError};
    use std::time::{Duration, SystemTime, UNIX_EPOCH};

    struct Store(Retained<EKEventStore>);
    unsafe impl Send for Store {}

    static STORE: Mutex<Option<Store>> = Mutex::new(None);
    static APP: std::sync::OnceLock<tauri::AppHandle> = std::sync::OnceLock::new();
    /// Access was just granted: a store made before the grant sees no list until it is reset
    /// (mirrors `calendars.rs`'s own `RESET`).
    static RESET: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
    /// The prompt is up: a second ask must not stack another (mirrors `calendars.rs`'s own `ASKING`).
    static ASKING: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
    /// Whether the held store was made after access was granted.
    static MADE_GRANTED: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

    fn bundled() -> bool {
        let exe = std::env::current_exe().map(|exe| exe.to_string_lossy().into_owned()).unwrap_or_default();
        crate::reminders::mac::bundled(NSBundle::mainBundle().bundleIdentifier().is_some(), &exe)
    }

    fn with_store<T>(app: &tauri::AppHandle, f: impl FnOnce(&EKEventStore) -> T) -> Option<T> {
        if !bundled() {
            return None;
        }
        let _ = APP.set(app.clone());
        let mut held = STORE.lock().unwrap_or_else(PoisonError::into_inner);
        let granted = authorization() == 3;
        // A store made before the grant sees no list, and `reset()` alone did
        // not always cure it in the signed app: once access is granted, a store
        // made while it was still unanswered is REPLACED by a fresh one.
        let stale = granted && !MADE_GRANTED.swap(granted, Relaxed);
        if held.is_none() || stale {
            *held = Some(Store(unsafe { EKEventStore::new() }));
            MADE_GRANTED.store(granted, Relaxed);
        }
        let store = &held.as_ref()?.0;
        if RESET.swap(false, Relaxed) {
            unsafe { store.reset() };
        }
        Some(f(store))
    }

    fn authorization() -> isize {
        unsafe { EKEventStore::authorizationStatusForEntityType(EKEntityType::Reminder) }.0
    }

    /// A class-level status read: no store is made or touched to answer it,
    /// so checking access never has the side effect of asking for it.
    pub fn access(app: &tauri::AppHandle) -> &'static str {
        let _ = APP.set(app.clone());
        if !bundled() {
            return status(false, 0);
        }
        status(true, authorization())
    }

    /// Full access on macOS 14+ (`requestFullAccessToRemindersWithCompletion:`),
    /// the old entity-type ask below it — mirrors `calendars.rs`'s `request`,
    /// its own `ASKING` guard included so a second ask never stacks a prompt,
    /// and `RESET` raised on a grant so the next read sees the new lists.
    #[allow(deprecated)]
    pub fn request(app: &tauri::AppHandle) {
        with_store(app, |store| {
            if ASKING.swap(true, Relaxed) {
                return;
            }
            let then = block2::RcBlock::new(|granted: Bool, _error: *mut NSError| {
                contained(|| {
                    RESET.store(granted.as_bool(), Relaxed);
                    ASKING.store(false, Relaxed);
                    if let Some(app) = APP.get() {
                        use tauri::Emitter;
                        let _ = app.emit_to("main", super::CHANGED_EVENT, ());
                    }
                })
            });
            if store.respondsToSelector(sel!(requestFullAccessToRemindersWithCompletion:)) {
                unsafe { store.requestFullAccessToRemindersWithCompletion(block2::RcBlock::as_ptr(&then)) };
            } else {
                unsafe { store.requestAccessToEntityType_completion(EKEntityType::Reminder, block2::RcBlock::as_ptr(&then)) };
            }
        });
    }

    pub fn lists(app: &tauri::AppHandle) -> RemindersFound {
        let none = |status| RemindersFound { status, lists: Vec::new() };
        with_store(app, |store| {
            let said = status(true, authorization());
            if said != "granted" {
                return none(said);
            }
            let lists = unsafe { store.calendarsForEntityType(EKEntityType::Reminder) }
                .iter()
                .map(|calendar| unsafe {
                    ReminderList { id: calendar.calendarIdentifier().to_string(), title: calendar.title().to_string(), color: color(&calendar) }
                })
                .collect();
            RemindersFound { status: said, lists }
        })
        .unwrap_or_else(|| none(status(false, 0)))
    }

    /// A due date as EventKit's date components gave it, or none when
    /// year/month/day don't all carry a value — not a due date with garbage
    /// in it. When the components carry an explicit `timeZone` (nil is the
    /// common "floating" case, meaning the host's own zone), the wall-clock
    /// reading is converted to the host's current zone, so a reminder set in
    /// another zone lands on the right local day/hour.
    fn due(components: &NSDateComponents) -> Option<RawDue> {
        let (year, month, day) = (components.year() as i64, components.month() as i64, components.day() as i64);
        if year == super::UNDEFINED || month == super::UNDEFINED || day == super::UNDEFINED {
            return None;
        }
        let (hour, minute) = (components.hour() as i64, components.minute() as i64);
        let floating = RawDue { year, month, day, hour, minute };
        let Some(zone) = components.timeZone() else { return Some(floating) };
        let calendar = NSCalendar::currentCalendar();
        calendar.setTimeZone(&zone);
        let source = NSDateComponents::new();
        source.setYear(year as isize);
        source.setMonth(month as isize);
        source.setDay(day as isize);
        if hour != super::UNDEFINED {
            source.setHour(hour as isize);
        }
        if minute != super::UNDEFINED {
            source.setMinute(minute as isize);
        }
        let Some(absolute) = calendar.dateFromComponents(&source) else { return Some(floating) };
        let converted = calendar.componentsInTimeZone_fromDate(&NSTimeZone::localTimeZone(), &absolute);
        Some(RawDue {
            year: converted.year() as i64,
            month: converted.month() as i64,
            day: converted.day() as i64,
            hour: if hour == super::UNDEFINED { super::UNDEFINED } else { converted.hour() as i64 },
            minute: if minute == super::UNDEFINED { super::UNDEFINED } else { converted.minute() as i64 },
        })
    }

    /// The incomplete reminders of one list. The predicate is built and the
    /// async fetch kicked off while the store lock is held (both need the
    /// store); the lock is dropped — `with_store` returns — before the wait,
    /// so `reminder_access`/`reminder_lists` never block behind a long fetch.
    pub fn items(app: &tauri::AppHandle, list_id: &str) -> Result<Vec<super::ImportReminder>, String> {
        let outcome: Option<Result<Receiver<Option<Vec<super::ImportReminder>>>, String>> = with_store(app, |store| {
            if status(true, authorization()) != "granted" {
                return Err("reminders access is not granted".to_string());
            }
            let Some(calendar) = unsafe { store.calendarsForEntityType(EKEntityType::Reminder) }
                .iter()
                .find(|calendar| unsafe { calendar.calendarIdentifier() }.to_string() == list_id)
            else {
                return Err(format!("no reminder list with id {list_id}"));
            };
            let predicate = unsafe {
                store.predicateForIncompleteRemindersWithDueDateStarting_ending_calendars(None, None, Some(&NSArray::from_retained_slice(&[calendar])))
            };
            // `fetchRemindersMatchingPredicate:completion:` is EventKit's only
            // async reminder fetch: bridged to this blocking context exactly
            // like `reminders.rs`'s `mac::status()` bridges the notification
            // centre's own completion queue.
            let (send, recv) = channel();
            let then = block2::RcBlock::new(move |reminders: *mut NSArray<EKReminder>| {
                contained(|| {
                    let read = unsafe { reminders.as_ref() }.map(|reminders| {
                        let mut items: Vec<(Option<i64>, Raw)> = reminders
                            .iter()
                            .map(|reminder| (unsafe { reminder.creationDate() }.map(|date| date.timeIntervalSince1970().floor() as i64), raw(reminder)))
                            .collect();
                        // EventKit's own order stays the tie-break: `sort_by_key` is stable.
                        items.sort_by_key(|(created, _)| created.unwrap_or(i64::MAX));
                        items.into_iter().map(|(_, raw)| import_reminder(raw)).collect::<Vec<_>>()
                    });
                    let _ = send.send(read);
                })
            });
            unsafe { store.fetchRemindersMatchingPredicate_completion(&predicate, &then) };
            Ok(recv)
        });
        // The store lock (from `with_store`) is released here, before the wait.
        let recv = match outcome {
            Some(Ok(recv)) => recv,
            Some(Err(message)) => return Err(message),
            None => return Err("reminders are unavailable".to_string()),
        };
        match recv.recv_timeout(Duration::from_secs(30)) {
            Ok(Some(reminders)) => Ok(reminders),
            Ok(None) => Err("EventKit returned no reminders array".to_string()),
            Err(_) => Err("timed out waiting for EventKit".to_string()),
        }
    }

    /// A reminder read nil-safely. Most `EKCalendarItem`/`EKReminder` getters
    /// already bind as `Option` (external identifier, notes, due components,
    /// alarms, each alarm's absolute date); only `title` is bound as
    /// non-optional despite a broken record being able to hold nil there —
    /// `calendars.rs::mac::events` hits the same mismatch for `EKEvent`'s
    /// title, and reads it back through `msg_send!` as `Option` instead.
    /// Geofence alarms (`EKAlarmProximity` other than `none`) and ones firing
    /// more than five years out are dropped before they ever become a `RawAlarm`.
    fn raw(reminder: Retained<EKReminder>) -> Raw {
        unsafe {
            let title: Option<Retained<NSString>> = msg_send![&*reminder, title];
            let cutoff = SystemTime::now().duration_since(UNIX_EPOCH).map(|since| since.as_secs() as i64).unwrap_or(0) + 5 * 365 * 86_400;
            let alarms = reminder
                .alarms()
                .map(|alarms| {
                    alarms
                        .iter()
                        .filter(|alarm| alarm.proximity() == EKAlarmProximity::None)
                        .filter_map(|alarm| {
                            let absolute = alarm.absoluteDate().map(|date| date.timeIntervalSince1970().floor() as i64);
                            if absolute.is_some_and(|at| at > cutoff) {
                                return None;
                            }
                            Some(RawAlarm { relative_offset: absolute.is_none().then_some(alarm.relativeOffset().round() as i64), absolute })
                        })
                        .collect()
                })
                .unwrap_or_default();
            Raw {
                external_id: reminder.calendarItemExternalIdentifier().map(|external| external.to_string()),
                item_id: reminder.calendarItemIdentifier().to_string(),
                title: title.map(|title| title.to_string()),
                notes: reminder.notes().map(|notes| notes.to_string()),
                due: reminder.dueDateComponents().as_deref().and_then(due),
                priority: reminder.priority() as u64,
                alarms,
                has_recurrence_rules: reminder.hasRecurrenceRules(),
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn external_identifier_falls_back_to_the_item_identifier() {
        assert_eq!(external_id(Some("ext-1".into()), "item-1"), "ext-1");
        assert_eq!(external_id(None, "item-1"), "item-1");
    }

    fn raw(due: Option<RawDue>) -> Raw {
        Raw {
            external_id: Some("ext-1".into()),
            item_id: "item-1".into(),
            title: Some("Buy milk".into()),
            notes: Some("2%".into()),
            due,
            priority: 1,
            alarms: Vec::new(),
            has_recurrence_rules: false,
        }
    }

    #[test]
    fn no_due_date_at_all_sets_none_of_the_five_fields() {
        let item = import_reminder(raw(None));
        assert_eq!((item.due_year, item.due_month, item.due_day, item.due_hour, item.due_minute), (None, None, None, None, None));
    }

    #[test]
    fn a_dated_reminder_has_year_month_day_and_a_time_when_eventkit_set_one() {
        let timed = import_reminder(raw(Some(RawDue { year: 2026, month: 9, day: 25, hour: 14, minute: 30 })));
        assert_eq!((timed.due_year, timed.due_month, timed.due_day, timed.due_hour, timed.due_minute), (Some(2026), Some(9), Some(25), Some(14), Some(30)));
    }

    #[test]
    fn an_all_day_reminder_has_no_hour_or_minute_even_though_year_month_day_are_set() {
        let all_day = import_reminder(raw(Some(RawDue { year: 2026, month: 9, day: 25, hour: UNDEFINED, minute: UNDEFINED })));
        assert_eq!((all_day.due_year, all_day.due_day, all_day.due_hour, all_day.due_minute), (Some(2026), Some(25), None, None));
    }

    #[test]
    fn blank_notes_are_dropped_like_calendars_rs_location_and_notes() {
        let mut blank = raw(None);
        blank.notes = Some("  \n".into());
        assert_eq!(import_reminder(blank).notes, None);
    }

    #[test]
    fn a_nil_title_is_untitled() {
        let mut untitled = raw(None);
        untitled.title = None;
        assert_eq!(import_reminder(untitled).title, "");
    }

    #[test]
    fn an_absolute_alarm_reads_at_and_a_relative_one_reads_offset_seconds_never_both() {
        let mut with_alarms = raw(None);
        with_alarms.alarms = vec![
            RawAlarm { absolute: Some(1_790_000_000), relative_offset: Some(-999) },
            RawAlarm { absolute: None, relative_offset: Some(-1_800) },
        ];
        let alarms = import_reminder(with_alarms).alarms;
        assert_eq!(alarms[0], Alarm { at: Some(1_790_000_000), offset_seconds: None }, "an absolute date wins over a stray relative offset");
        assert_eq!(alarms[1], Alarm { at: None, offset_seconds: Some(-1_800) });
    }

    #[test]
    fn recurrence_passes_through_for_the_summary_to_count() {
        let mut recurring = raw(None);
        recurring.has_recurrence_rules = true;
        assert!(import_reminder(recurring).has_recurrence_rules);
    }

    /// Review-style meta-test, matching `calendars.rs`'s own: nothing touches
    /// EventKit outside a real bundle, whatever TCC says.
    #[test]
    fn only_a_real_bundle_reads_reminders() {
        for authorization in 0..5 {
            assert_eq!(crate::calendars::status(false, authorization), "unavailable");
        }
        let source = include_str!("reminders_import.rs");
        let store = &source[source.find("fn with_store").unwrap()..source.find("fn authorization").unwrap()];
        assert!(store.find("if !bundled()").unwrap() < store.find("EKEventStore::new()").unwrap(), "the store is made only after the bundle gate");
    }

    /// A second ask never stacks a prompt, and the answer always clears the guard.
    #[test]
    fn one_ask_in_flight_at_a_time() {
        let source = include_str!("reminders_import.rs");
        let ask = &source[source.find("pub fn request(").unwrap()..source.find("pub fn lists(").unwrap()];
        assert!(ask.find("ASKING.swap(true, Relaxed)").unwrap() < ask.find("requestFullAccessToRemindersWithCompletion").unwrap());
        assert!(ask.contains("ASKING.store(false, Relaxed)"), "the answer lets the next ask through");
    }

    /// Every EventKit read off the store is wrapped in `contained` before the
    /// value crosses back — a panic in this file must never unwind into
    /// Objective-C's completion queue.
    #[test]
    fn callbacks_off_the_completion_queue_are_contained() {
        let source = include_str!("reminders_import.rs");
        let fetch = &source[source.find("pub fn items(").unwrap()..source.find("fn raw(").unwrap()];
        assert!(fetch.contains("contained(|| {"), "the fetch completion is wrapped");
    }

    /// Review round 2 HIGH-1: a store made before the grant sees no list
    /// until `RESET` fires, mirroring `calendars.rs`'s own pattern.
    #[test]
    fn a_grant_resets_a_store_made_before_it() {
        let source = include_str!("reminders_import.rs");
        let code = &source[..source.find("#[cfg(test)]").unwrap()];
        assert!(code.contains("static RESET: std::sync::atomic::AtomicBool"), "the reset flag exists, module-private");
        let store = &code[code.find("fn with_store").unwrap()..code.find("fn authorization").unwrap()];
        assert!(store.contains("RESET.swap(false, Relaxed)") && store.contains("store.reset()"), "with_store resets a stale store before use");
        assert!(store.contains("granted && !MADE_GRANTED.swap(granted, Relaxed)") && store.contains("held.is_none() || stale"), "a store made before the grant is replaced even when the answer never arrives");
        let ask = &code[code.find("pub fn request(").unwrap()..code.find("pub fn lists(").unwrap()];
        assert!(ask.contains("RESET.store(granted.as_bool(), Relaxed)"), "a grant raises RESET the same way calendars.rs does");
    }

    /// Review round 2 HIGH-1: reading access never constructs or touches the store.
    #[test]
    fn access_reads_status_without_touching_the_store() {
        let source = include_str!("reminders_import.rs");
        let access = &source[source.find("pub fn access(").unwrap()..source.find("pub fn request(").unwrap()];
        assert!(!access.contains("with_store"), "access() must not construct or touch the store");
        assert!(access.contains("authorization()"), "it still reads the class-level EKAuthorizationStatus");
    }

    /// Review round 2 HIGH-2: `reminder_items` rejects instead of returning
    /// an empty array on the paths that are not a genuinely empty list.
    #[test]
    fn reminder_items_is_a_result_with_named_error_paths() {
        let source = include_str!("reminders_import.rs");
        assert!(source.contains("pub async fn reminder_items(app: tauri::AppHandle, list_id: String) -> Result<Vec<ImportReminder>, String>"));
        let items = &source[source.find("pub fn items(").unwrap()..source.find("fn raw(").unwrap()];
        assert!(items.contains(r#"Err("reminders access is not granted"#), "a non-granted status is an error");
        assert!(items.contains("Err(format!(\"no reminder list with id"), "an unknown list id is an error");
        assert!(items.contains("Ok(None) => Err("), "a nil array from the completion callback is an error");
        assert!(items.contains("Err(_) => Err("), "a recv_timeout timeout is an error");
        assert!(items.contains("recv_timeout(Duration::from_secs(30))"), "the wait is raised from ~5s to ~30s");
        assert!(items.contains("Ok(Some(reminders)) => Ok(reminders)"), "a genuinely empty (but valid) array is Ok, never an error");
        let join = &source[source.find("pub async fn reminder_items").unwrap()..source.find("mod mac {").unwrap()];
        assert!(join.contains(".map_err(|error| error.to_string())"), "a spawn_blocking JoinError becomes an Err(String)");
    }

    /// Review round 2 MED-6: all four commands run off the async workers, in
    /// a pool — matching `calendars.rs`'s own `eventkit_blocks_off_the_workers_and_asks_once`.
    #[test]
    fn all_four_commands_block_off_the_workers() {
        let source = include_str!("reminders_import.rs");
        let code = &source[..source.find("#[cfg(test)]").unwrap()];
        let commands = &code[code.find("pub async fn reminder_access").unwrap()..code.find("mod mac {").unwrap()];
        assert_eq!(commands.matches("spawn_blocking(move || objc2::rc::autoreleasepool(|_| mac::").count(), 4);
    }

    /// Review round 2 LOW: the store lock is released before the (possibly
    /// long) fetch wait, so `reminder_access`/`reminder_lists` never queue
    /// behind it.
    #[test]
    fn the_store_lock_is_released_before_the_fetch_wait() {
        let source = include_str!("reminders_import.rs");
        let items = &source[source.find("pub fn items(").unwrap()..source.find("fn raw(").unwrap()];
        assert!(items.find("let outcome").unwrap() < items.find("recv_timeout").unwrap(), "with_store's result is captured before the wait");
        assert!(items.contains("released here, before the wait"), "the release point is documented at the call site");
    }

    /// Review round 2 LOW: a geofence alarm (`EKAlarmProximity` other than
    /// `none`) is filtered out before it becomes a `RawAlarm`.
    #[test]
    fn location_based_alarms_are_filtered_before_returning() {
        let source = include_str!("reminders_import.rs");
        let raw_fn = &source[source.find("fn raw(reminder").unwrap()..];
        assert!(raw_fn.contains("EKAlarmProximity::None"), "only alarms with no geofence proximity are kept");
    }

    /// Review round 2 LOW: an alarm firing more than five years out is dropped.
    #[test]
    fn alarms_more_than_five_years_out_are_dropped() {
        let source = include_str!("reminders_import.rs");
        assert!(source.contains("5 * 365 * 86_400"), "the five-year cutoff is computed against the real clock");
        assert!(source.contains("at > cutoff"), "an absolute trigger past the cutoff is dropped");
    }

    /// Review round 2 LOW: the reused colour helper, not a duplicate.
    #[test]
    fn reminder_list_colour_reuses_calendars_rs() {
        let source = include_str!("reminders_import.rs");
        let code = &source[..source.find("#[cfg(test)]").unwrap()];
        assert!(code.contains("use crate::calendars::{mac::color, status};"), "colour comes from calendars.rs's own mac::color");
        assert!(!code.contains("fn color(calendar"), "no duplicate colour reader remains in this file");
    }
}
