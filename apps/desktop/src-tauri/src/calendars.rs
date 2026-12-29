//! The Mac's own calendars, read-only — S1a of
//! `dev-docs/2026-09-25-desktop-os-integration.md`, Rust's side.
//!
//! EventKit is already a local store, so PiJu keeps no copy: main asks for the
//! window on screen ({@link local_events}) and holds the answer in memory. Each
//! event comes back in the subscribed (`ics`) chip's shape
//! (`SubscribedEventChip::from()`), so the calendar draws it through the
//! chip's read-only branch. {@link local_calendars} lists the calendars for
//! Settings' checklist, and asks for access the first time. The chosen ids are
//! per profile, in the app's config (`lib.rs`'s `local_pick`).
//!
//! macOS only; elsewhere every answer is empty and the status `unavailable`.
#![cfg_attr(not(target_os = "macos"), allow(dead_code))]

use serde::Serialize;

/// Main's cue to ask for the window on screen again: the store changed (an
/// edit in Calendar.app, a sync) or access was just granted.
pub const CHANGED_EVENT: &str = "local-events:changed";

/// One event as EventKit gave it: its two ends in epoch seconds, and this
/// Mac's offset from UTC at each (a window can cross a clock change). The
/// binding says title and dates are never nil; a broken store can say otherwise.
pub struct Raw {
    pub id: String,
    pub title: Option<String>,
    pub start: Option<i64>,
    pub end: Option<i64>,
    pub start_offset: i64,
    pub end_offset: i64,
    pub all_day: bool,
    pub color: Option<String>,
    pub location: Option<String>,
    pub notes: Option<String>,
    pub calendar: String,
}

/// The ics chip's own fields (`SubscribedEventChip::from()`): `start` the day
/// it begins, `due` the day it ends, so a three-day conference is a bar;
/// `time`/`minutes` null when all-day, which is the agenda's band. `location`
/// and `notes` are the details panel's alone.
#[derive(Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct LocalEvent {
    pub event_id: String,
    pub title: String,
    pub start: String,
    pub due: String,
    pub time: Option<String>,
    pub minutes: Option<i64>,
    pub all_day: bool,
    pub color: Option<String>,
    pub location: Option<String>,
    pub notes: Option<String>,
    pub calendar: String,
}

/// A calendar for the checklist.
#[derive(Serialize, Debug, PartialEq)]
pub struct LocalCalendar {
    pub id: String,
    pub title: String,
    pub color: Option<String>,
    pub source: String,
}

/// `granted`, `ask` (asked now: the answer follows as {@link CHANGED_EVENT}),
/// `denied`, `restricted` or `unavailable` (Windows, or no real bundle).
#[derive(Serialize, Debug, PartialEq)]
pub struct LocalCalendars {
    pub status: &'static str,
    pub calendars: Vec<LocalCalendar>,
}

/// `Y-m-d` of a local instant (seconds, offset already added) — the proleptic
/// Gregorian day, `days_from_civil`'s inverse.
fn ymd(local: i64) -> String {
    let z = local.div_euclid(86_400) + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1_460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = yoe + era * 400 + i64::from(m <= 2);
    format!("{y:04}-{m:02}-{d:02}")
}

/// An event as the chip reads it, or none without both ends. An all-day
/// event ends on its LAST second's day (EventKit ends it at 23:59:59), so a
/// conference is a bar; a timed one stays on the day it starts and the grid
/// clips it there. The id is `mac:` + EventKit's `calendarItemIdentifier` +
/// the start — a recurring event's occurrences share the identifier — which
/// no Google or feed id can be. No title is `""`, main's "(No title)".
pub fn chip(raw: Raw) -> Option<LocalEvent> {
    let (start, end) = (raw.start?, raw.end?);
    let first = start + raw.start_offset;
    let last = if raw.all_day { start.max(end - 1) + raw.end_offset } else { first };
    let clock = first.rem_euclid(86_400);
    let minutes = (end - start).max(0) / 60;
    Some(LocalEvent {
        event_id: format!("mac:{}:{start}", raw.id),
        title: raw.title.unwrap_or_default(),
        start: ymd(first),
        due: ymd(last),
        time: (!raw.all_day).then(|| format!("{:02}:{:02}", clock / 3_600, clock % 3_600 / 60)),
        minutes: (!raw.all_day && minutes > 0).then_some(minutes),
        all_day: raw.all_day,
        color: raw.color,
        location: raw.location.filter(|place| !place.trim().is_empty()),
        notes: raw.notes.filter(|notes| !notes.trim().is_empty()),
        calendar: raw.calendar,
    })
}

/// `#rrggbb` from sRGB components in 0…1.
pub fn hex(r: f64, g: f64, b: f64) -> String {
    let byte = |c: f64| (c.clamp(0.0, 1.0) * 255.0).round() as u8;
    format!("#{:02x}{:02x}{:02x}", byte(r), byte(g), byte(b))
}

/// EventKit's `EKAuthorizationStatus` in Settings' words. Outside a real
/// bundle nothing is asked at all (`reminders::mac::bundled`): TCC would
/// attribute the prompt to the terminal, and the store to nobody.
pub fn status(bundled: bool, authorization: isize) -> &'static str {
    match (bundled, authorization) {
        (false, _) => "unavailable",
        (true, 0) => "ask",
        (true, 1) => "restricted",
        (true, 3) => "granted",
        // 2 is denied; 4, write-only, cannot read an event either.
        _ => "denied",
    }
}

/// The calendars for the checklist — asking for access the first time.
/// EventKit blocks, so on a blocking thread in its own autorelease pool.
#[tauri::command]
pub async fn local_calendars(app: tauri::AppHandle) -> LocalCalendars {
    let none = || LocalCalendars { status: "unavailable", calendars: Vec::new() };
    #[cfg(target_os = "macos")]
    return tauri::async_runtime::spawn_blocking(move || objc2::rc::autoreleasepool(|_| mac::calendars(&app))).await.unwrap_or_else(|_| none());
    #[cfg(not(target_os = "macos"))]
    {
        let _ = app;
        none()
    }
}

/// The events of the chosen calendars from `from` to `to` (epoch ms, the
/// window's first midnight and the midnight after its last day). No calendar
/// chosen is no event — EventKit's `nil` would mean every calendar.
#[tauri::command]
pub async fn local_events(app: tauri::AppHandle, from: f64, to: f64, calendar_ids: Vec<String>) -> Vec<LocalEvent> {
    if calendar_ids.is_empty() || to.partial_cmp(&from) != Some(std::cmp::Ordering::Greater) {
        return Vec::new();
    }
    #[cfg(target_os = "macos")]
    return tauri::async_runtime::spawn_blocking(move || objc2::rc::autoreleasepool(|_| mac::events(&app, from, to, &calendar_ids)))
        .await
        .unwrap_or_default();
    #[cfg(not(target_os = "macos"))]
    {
        let _ = app;
        Vec::new()
    }
}

/// EventKit, behind one long-lived store (Apple's advice) and one lock.
///
/// ⚠️ ONLY IN A BUNDLE, as `reminders::mac`: nothing touches EventKit unless
/// {@link bundled} holds. Every Objective-C callback is wrapped
/// (`reminders::contained`) and takes no lock: a grant only raises
/// {@link RESET} and tells main, and the next ask does the rest.
#[cfg(target_os = "macos")]
pub(crate) mod mac {
    use super::{chip, hex, status, LocalCalendar, LocalCalendars, LocalEvent, Raw, CHANGED_EVENT};
    use crate::reminders::contained;
    use block2::RcBlock;
    use objc2::rc::Retained;
    use objc2::runtime::{AnyClass, AnyObject, Bool, NSObjectProtocol};
    use objc2::{msg_send, sel};
    use objc2_event_kit::{EKCalendar, EKEntityType, EKEventStore, EKEventStoreChangedNotification};
    use objc2_foundation::{NSArray, NSBundle, NSDate, NSError, NSNotification, NSNotificationCenter, NSString, NSTimeZone};
    use std::ptr::NonNull;
    use std::sync::atomic::{AtomicBool, Ordering::Relaxed};
    use std::sync::{Mutex, OnceLock, PoisonError};
    use tauri::Emitter;

    /// The store. EventKit's objects are not `Send`; this one is only ever
    /// reached under {@link STORE}'s lock.
    struct Store(Retained<EKEventStore>);
    unsafe impl Send for Store {}

    static STORE: Mutex<Option<Store>> = Mutex::new(None);
    static APP: OnceLock<tauri::AppHandle> = OnceLock::new();
    /// Access was just granted: a store made before the grant sees no calendar until it is reset.
    static RESET: AtomicBool = AtomicBool::new(false);
    /// The prompt is up: a second ask (the list read again) must not stack another.
    static ASKING: AtomicBool = AtomicBool::new(false);

    fn bundled() -> bool {
        let exe = std::env::current_exe().map(|exe| exe.to_string_lossy().into_owned()).unwrap_or_default();
        crate::reminders::mac::bundled(NSBundle::mainBundle().bundleIdentifier().is_some(), &exe)
    }

    fn changed() {
        if let Some(app) = APP.get() {
            let _ = app.emit_to("main", CHANGED_EVENT, ());
        }
    }

    /// The store, made (and observed) the first time — never outside a bundle.
    fn with_store<T>(app: &tauri::AppHandle, f: impl FnOnce(&EKEventStore) -> T) -> Option<T> {
        if !bundled() {
            return None;
        }
        let _ = APP.set(app.clone());
        // A panic mid-read leaves the store as it was: take it back rather than go dark for good.
        let mut held = STORE.lock().unwrap_or_else(PoisonError::into_inner);
        if held.is_none() {
            let store = unsafe { EKEventStore::new() };
            observe(&store);
            *held = Some(Store(store));
        }
        let store = &held.as_ref()?.0;
        if RESET.swap(false, Relaxed) {
            unsafe { store.reset() };
        }
        Some(f(store))
    }

    /// Calendar.app, a sync or another app changed the store: main asks again.
    /// The observer lives as long as the app.
    fn observe(store: &EKEventStore) {
        let then = RcBlock::new(|_: NonNull<NSNotification>| contained(changed));
        let token = unsafe {
            NSNotificationCenter::defaultCenter().addObserverForName_object_queue_usingBlock(
                Some(EKEventStoreChangedNotification),
                Some(store),
                None,
                &then,
            )
        };
        std::mem::forget(token);
    }

    fn authorization() -> isize {
        unsafe { EKEventStore::authorizationStatusForEntityType(EKEntityType::Event) }.0
    }

    /// Full access on macOS 14+ (`requestFullAccessToEventsWithCompletion:`),
    /// the old entity-type ask below it. The answer comes back as {@link CHANGED_EVENT}.
    #[allow(deprecated)]
    fn request(store: &EKEventStore) {
        if ASKING.swap(true, Relaxed) {
            return;
        }
        let then = RcBlock::new(|granted: Bool, _: *mut NSError| {
            contained(|| {
                RESET.store(granted.as_bool(), Relaxed);
                ASKING.store(false, Relaxed);
                changed();
            })
        });
        if store.respondsToSelector(sel!(requestFullAccessToEventsWithCompletion:)) {
            unsafe { store.requestFullAccessToEventsWithCompletion(RcBlock::as_ptr(&then)) };
        } else {
            unsafe { store.requestAccessToEntityType_completion(EKEntityType::Event, RcBlock::as_ptr(&then)) };
        }
    }

    /// A calendar's colour in sRGB, or none. `NSColor` through the runtime:
    /// AppKit is loaded in the app, and this keeps its bindings out of the build.
    /// `pub(crate)`: `reminders_import.rs::mac` reuses this for reminder-list
    /// colours rather than duplicating it — same crate, same store lifecycle.
    pub(crate) fn color(calendar: &EKCalendar) -> Option<String> {
        let space_class = AnyClass::get(c"NSColorSpace")?;
        unsafe {
            let color: Option<Retained<AnyObject>> = msg_send![calendar, color];
            let space: Option<Retained<AnyObject>> = msg_send![space_class, sRGBColorSpace];
            let rgb: Option<Retained<AnyObject>> = msg_send![&*color?, colorUsingColorSpace: &*space?];
            let rgb = rgb?;
            let (r, g, b): (f64, f64, f64) = (msg_send![&*rgb, redComponent], msg_send![&*rgb, greenComponent], msg_send![&*rgb, blueComponent]);
            Some(hex(r, g, b))
        }
    }

    pub fn calendars(app: &tauri::AppHandle) -> LocalCalendars {
        let none = |status| LocalCalendars { status, calendars: Vec::new() };
        with_store(app, |store| {
            let said = status(true, authorization());
            if said == "ask" {
                request(store);
            }
            if said != "granted" {
                return none(said);
            }
            let calendars = unsafe { store.calendarsForEntityType(EKEntityType::Event) }
                .iter()
                .map(|calendar| unsafe {
                    LocalCalendar {
                        id: calendar.calendarIdentifier().to_string(),
                        title: calendar.title().to_string(),
                        color: color(&calendar),
                        source: calendar.source().map(|source| source.title().to_string()).unwrap_or_default(),
                    }
                })
                .collect();
            LocalCalendars { status: said, calendars }
        })
        .unwrap_or_else(|| none(status(false, 0)))
    }

    pub fn events(app: &tauri::AppHandle, from: f64, to: f64, ids: &[String]) -> Vec<LocalEvent> {
        with_store(app, |store| {
            if status(true, authorization()) != "granted" {
                return Vec::new();
            }
            let chosen: Vec<Retained<EKCalendar>> = unsafe { store.calendarsForEntityType(EKEntityType::Event) }
                .iter()
                .filter(|calendar| ids.contains(&unsafe { calendar.calendarIdentifier() }.to_string()))
                .collect();
            if chosen.is_empty() {
                return Vec::new();
            }
            let predicate = unsafe {
                store.predicateForEventsWithStartDate_endDate_calendars(
                    &NSDate::dateWithTimeIntervalSince1970(from / 1000.0),
                    &NSDate::dateWithTimeIntervalSince1970(to / 1000.0),
                    Some(&NSArray::from_retained_slice(&chosen)),
                )
            };
            let zone = NSTimeZone::localTimeZone();
            let seconds = |date: &Option<Retained<NSDate>>| date.as_deref().map(|date| date.timeIntervalSince1970().floor() as i64);
            let offset = |date: &Option<Retained<NSDate>>| date.as_deref().map_or(0, |date| zone.secondsFromGMTForDate(date) as i64);
            unsafe { store.eventsMatchingPredicate(&predicate) }
                .iter()
                .filter_map(|event| unsafe {
                    // Read as Option: the binding's non-null getters panic on the nil a broken event can hold.
                    let title: Option<Retained<NSString>> = msg_send![&*event, title];
                    let start: Option<Retained<NSDate>> = msg_send![&*event, startDate];
                    let end: Option<Retained<NSDate>> = msg_send![&*event, endDate];
                    let calendar = event.calendar();
                    chip(Raw {
                        id: event.calendarItemIdentifier().to_string(),
                        title: title.map(|title| title.to_string()),
                        start: seconds(&start),
                        end: seconds(&end),
                        start_offset: offset(&start),
                        end_offset: offset(&end),
                        all_day: event.isAllDay(),
                        color: calendar.as_deref().and_then(color),
                        location: event.location().map(|place| place.to_string()),
                        notes: event.notes().map(|notes| notes.to_string()),
                        calendar: calendar.map(|calendar| calendar.title().to_string()).unwrap_or_default(),
                    })
                })
                .collect()
        })
        .unwrap_or_default()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn raw(start: i64, end: i64, offset: i64, all_day: bool) -> Raw {
        Raw {
            id: "ABC-123".into(), title: Some("Dentist".into()), start: Some(start), end: Some(end), start_offset: offset,
            end_offset: offset, all_day, color: Some("#ff9500".into()), location: Some("Via Roma 1".into()),
            notes: Some("Bring the X-rays".into()), calendar: "Home".into(),
        }
    }

    fn chip(raw: Raw) -> LocalEvent {
        super::chip(raw).expect("both ends")
    }

    /// 2026-09-25 00:00:00 UTC.
    const DAY: i64 = 1_790_294_400;

    #[test]
    fn the_id_is_prefixed_mac_and_names_the_occurrence() {
        assert_eq!(chip(raw(DAY, DAY + 3_600, 0, false)).event_id, "mac:ABC-123:1790294400");
        // A recurring event's occurrences share EventKit's identifier: the start tells them apart.
        assert_ne!(chip(raw(DAY, DAY + 3_600, 0, false)).event_id, chip(raw(DAY + 86_400, DAY + 90_000, 0, false)).event_id);
    }

    #[test]
    fn a_nil_title_is_untitled_and_a_nil_end_is_no_event() {
        let mut untitled = raw(DAY, DAY + 3_600, 0, false);
        untitled.title = None;
        assert_eq!(chip(untitled).title, "");
        let mut no_start = raw(DAY, DAY + 3_600, 0, false);
        no_start.start = None;
        assert_eq!(super::chip(no_start), None);
        let mut no_end = raw(DAY, DAY + 3_600, 0, false);
        no_end.end = None;
        assert_eq!(super::chip(no_end), None);
    }

    #[test]
    fn a_timed_event_is_its_local_day_clock_and_length() {
        // 08:30–10:00 UTC is 10:30–12:00 in Rome's summer (+2h).
        let event = chip(raw(DAY + 8 * 3_600 + 1_800, DAY + 10 * 3_600, 7_200, false));
        assert_eq!(
            event,
            LocalEvent {
                event_id: format!("mac:ABC-123:{}", DAY + 8 * 3_600 + 1_800), title: "Dentist".into(), start: "2026-09-25".into(),
                due: "2026-09-25".into(), time: Some("10:30".into()), minutes: Some(90), all_day: false, color: Some("#ff9500".into()),
                location: Some("Via Roma 1".into()), notes: Some("Bring the X-rays".into()), calendar: "Home".into(),
            }
        );
    }

    #[test]
    fn the_offset_moves_the_day() {
        // 23:30 UTC on the 25th is the 26th in Rome, still the 25th in New York.
        assert_eq!(chip(raw(DAY + 23 * 3_600 + 1_800, DAY + 24 * 3_600 + 1_800, 7_200, false)).start, "2026-09-26");
        assert_eq!(chip(raw(DAY + 23 * 3_600 + 1_800, DAY + 24 * 3_600 + 1_800, -4 * 3_600, false)).start, "2026-09-25");
    }

    #[test]
    fn an_all_day_event_has_no_clock_and_ends_on_its_own_day() {
        // EventKit: local midnight to 23:59:59 of the last day.
        let local = |s: i64| s - 7_200;
        let one = chip(raw(local(DAY), local(DAY + 86_399), 7_200, true));
        assert_eq!((one.start.as_str(), one.due.as_str(), one.time, one.minutes, one.all_day), ("2026-09-25", "2026-09-25", None, None, true));
        let three = chip(raw(local(DAY), local(DAY + 3 * 86_400 - 1), 7_200, true));
        assert_eq!((three.start.as_str(), three.due.as_str()), ("2026-09-25", "2026-09-27"), "a three-day conference is a bar");
    }

    #[test]
    fn a_meeting_ending_at_midnight_stays_on_its_day() {
        let event = chip(raw(DAY + 22 * 3_600, DAY + 24 * 3_600, 0, false));
        assert_eq!((event.start.as_str(), event.due.as_str(), event.minutes), ("2026-09-25", "2026-09-25", Some(120)));
        // 23:00–01:00 is a timed meeting on the 25th, never a two-day bar: the grid clips it.
        let over = chip(raw(DAY + 23 * 3_600, DAY + 25 * 3_600, 0, false));
        assert_eq!((over.start.as_str(), over.due.as_str(), over.time.as_deref(), over.minutes), ("2026-09-25", "2026-09-25", Some("23:00"), Some(120)));
    }

    #[test]
    fn days_are_the_gregorian_calendar() {
        assert_eq!(ymd(0), "1970-01-01");
        assert_eq!(ymd(-1), "1969-12-31");
        assert_eq!(ymd(951_782_400), "2000-02-29");
        assert_eq!(ymd(DAY), "2026-09-25");
    }

    #[test]
    fn a_zero_length_event_has_no_length_and_a_blank_place_is_none() {
        let mut blank = raw(DAY, DAY, 0, false);
        blank.location = Some("  ".into());
        blank.notes = Some("\n".into());
        let event = chip(blank);
        assert_eq!((event.minutes, event.location, event.notes, event.due.as_str()), (None, None, None, "2026-09-25"));
    }

    /// Review S1a #1/#2/#6: EventKit blocks off the async workers, in a pool;
    /// a poisoned lock is taken back; a second ask never stacks a prompt.
    #[test]
    fn eventkit_blocks_off_the_workers_and_asks_once() {
        let source = include_str!("calendars.rs");
        let code = &source[..source.find("#[cfg(test)]").unwrap()];
        let commands = &code[code.find("pub async fn local_calendars").unwrap()..code.find("mod mac {").unwrap()];
        assert_eq!(commands.matches("spawn_blocking(move || objc2::rc::autoreleasepool(|_| mac::").count(), 2);
        assert!(code.contains("STORE.lock().unwrap_or_else(PoisonError::into_inner)"));
        let ask = &code[code.find("fn request(").unwrap()..];
        assert!(ask.find("if ASKING.swap(true, Relaxed)").unwrap() < ask.find("requestFullAccessToEventsWithCompletion").unwrap());
        assert!(ask.contains("ASKING.store(false, Relaxed)"), "the answer lets the next ask through");
    }

    /// A local `tauri build` signs ad hoc, hardened, with the entitlements — or
    /// macOS lists it in no Notifications or Calendars pane. A release's
    /// `APPLE_SIGNING_IDENTITY` overrides the identity (`docs/desktop-release.md`).
    #[test]
    fn a_local_build_is_signed_ad_hoc_with_the_entitlements() {
        let conf: serde_json::Value = serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
        let mac = &conf["bundle"]["macOS"];
        assert_eq!(
            (mac["signingIdentity"].as_str(), mac["hardenedRuntime"].as_bool(), mac["entitlements"].as_str()),
            (Some("-"), Some(true), Some("entitlements.plist")),
        );
        assert!(include_str!("../entitlements.plist").contains("com.apple.security.personal-information.calendars"));
    }

    #[test]
    fn colours_are_hex() {
        assert_eq!(hex(1.0, 0.584, 0.0), "#ff9500");
        assert_eq!(hex(-0.2, 1.4, 0.5), "#00ff80");
    }

    /// The bundle gate: outside a real `.app` nothing is asked, whatever TCC says.
    #[test]
    fn only_a_real_bundle_reads_the_calendars() {
        for authorization in 0..5 {
            assert_eq!(status(false, authorization), "unavailable");
        }
        assert_eq!([0, 1, 2, 3, 4].map(|a| status(true, a)), ["ask", "restricted", "denied", "granted", "denied"]);
        let source = include_str!("calendars.rs");
        let store = &source[source.find("fn with_store").unwrap()..source.find("fn observe").unwrap()];
        assert!(
            store.find("if !bundled()").unwrap() < store.find("EKEventStore::new()").unwrap(),
            "the store is made only after the bundle gate",
        );
    }
}
