//! The reader's notes and open tasks in macOS Spotlight. Main describes them
//! after every revision (`chrome/spotlight.ts`: the diff since its last send,
//! the whole profile on its first) and clears a profile's domain on sign-out
//! or erasure, everything on "Show notes and tasks in Spotlight" off.
//!
//! Each command returns only once CoreSpotlight has answered its last step,
//! with that step's error — main sends one at a time, so a clear can never be
//! overtaken by an earlier index, and a failed send is retried, never marked.
//!
//! An item's identifier IS its deep link (`piju://note/{t}/{n}?p=…`,
//! `piju://task/{t}/{n}?p=…`; `?p=` is not read here — main looks the item up
//! in the profile it has open). A Spotlight result opens as an
//! `NSUserActivity` of `CSSearchableItemActionType`, which tao's delegate
//! refuses (it continues web browsing alone); {@link mac::install} wraps that
//! one method and hands the link to tao's own `application:openURLs:`, so it
//! reaches main exactly as a clicked `piju://` link does (`RunEvent::Opened` →
//! the deep-link plugin). Other platforms: both commands are no-ops.
use serde::Deserialize;

#[derive(Debug, Deserialize)]
pub struct Item {
    pub id: String,
    pub title: String,
    pub snippet: String,
    /// A task's space name, shown as the result's container.
    pub container: Option<String>,
}

/// This build's own scheme: the Dev bundle is a release build too
/// (`scripts/install-macos.sh`), so the identifier decides, not `debug_assertions`.
pub fn scheme_of(identifier: &str) -> &'static str {
    if identifier == "com.piju.desktop.dev" { "piju-dev" } else { "piju" }
}

/// Only a note's or task's own link, in this build's scheme, is handed on — never whatever an activity names.
pub fn item_link<'a>(identifier: &'a str, scheme: &str) -> Option<&'a str> {
    let rest = identifier.strip_prefix(scheme)?.strip_prefix("://")?;
    (rest.starts_with("note/") || rest.starts_with("task/")).then_some(identifier)
}

/// `reset`: drop the domain first (this launch's first send), so what went
/// while the app was closed goes from Spotlight too.
#[tauri::command]
pub async fn spotlight_update(domain: String, items: Vec<Item>, removed: Vec<String>, reset: bool) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    return tauri::async_runtime::spawn_blocking(move || objc2::rc::autoreleasepool(|_| mac::update(&domain, &items, &removed, reset)))
        .await
        .map_err(|error| error.to_string())?;
    #[cfg(not(target_os = "macos"))]
    {
        let _ = (domain, items, removed, reset);
        Ok(())
    }
}

/// One profile's domain, or — with none — everything this app indexed.
#[tauri::command]
pub async fn spotlight_clear(domain: Option<String>) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    return tauri::async_runtime::spawn_blocking(move || objc2::rc::autoreleasepool(|_| mac::clear(domain.as_deref())))
        .await
        .map_err(|error| error.to_string())?;
    #[cfg(not(target_os = "macos"))]
    {
        let _ = domain;
        Ok(())
    }
}

#[cfg(target_os = "macos")]
pub mod mac {
    use super::{item_link, scheme_of, Item};
    use block2::{DynBlock, RcBlock};
    use objc2::rc::Retained;
    use objc2::runtime::{AnyObject, Bool, Imp, Sel};
    use objc2::{class, msg_send, sel, AllocAnyThread};
    use objc2_core_spotlight::{
        CSSearchableIndex, CSSearchableItem, CSSearchableItemActionType, CSSearchableItemActivityIdentifier, CSSearchableItemAttributeSet,
    };
    use objc2_foundation::{NSArray, NSDate, NSError, NSString, NSURL, NSUserActivity};
    use std::sync::mpsc::channel;
    use std::sync::OnceLock;
    use std::time::Duration;

    /// One CoreSpotlight call, waited for: its completion handler's error, or a timeout.
    fn waited(call: impl FnOnce(&DynBlock<dyn Fn(*mut NSError)>)) -> Result<(), String> {
        let (send, recv) = channel();
        let done = RcBlock::new(move |error: *mut NSError| {
            let _ = send.send(unsafe { error.as_ref() }.map(|error| error.localizedDescription().to_string()));
        });
        call(&done);
        match recv.recv_timeout(Duration::from_secs(30)) {
            Ok(None) => Ok(()),
            Ok(Some(error)) => Err(error),
            Err(_) => Err("Spotlight did not answer".into()),
        }
    }

    pub fn update(domain: &str, items: &[Item], removed: &[String], reset: bool) -> Result<(), String> {
        let index = unsafe { CSSearchableIndex::defaultSearchableIndex() };
        let domain = NSString::from_str(domain);
        if reset {
            let domains = NSArray::from_retained_slice(&[domain.clone()]);
            waited(|done| unsafe { index.deleteSearchableItemsWithDomainIdentifiers_completionHandler(&domains, Some(done)) })?;
        }
        if !removed.is_empty() {
            let ids: Vec<Retained<NSString>> = removed.iter().map(|id| NSString::from_str(id)).collect();
            let ids = NSArray::from_retained_slice(&ids);
            waited(|done| unsafe { index.deleteSearchableItemsWithIdentifiers_completionHandler(&ids, Some(done)) })?;
        }
        if items.is_empty() {
            return Ok(());
        }
        let kind = NSString::from_str("public.text");
        // Kept until replaced or deleted: the default expiry would drop a long session's items.
        let never = NSDate::distantFuture();
        let made: Vec<Retained<CSSearchableItem>> = items
            .iter()
            .map(|item| unsafe {
                #[allow(deprecated)] // `initWithContentType:` needs the UTType crate; this one is the same call
                let set = CSSearchableItemAttributeSet::initWithItemContentType(CSSearchableItemAttributeSet::alloc(), &kind);
                set.setTitle(Some(&NSString::from_str(&item.title)));
                set.setContentDescription(Some(&NSString::from_str(&item.snippet)));
                set.setContainerTitle(item.container.as_deref().map(NSString::from_str).as_deref());
                let made = CSSearchableItem::initWithUniqueIdentifier_domainIdentifier_attributeSet(
                    CSSearchableItem::alloc(),
                    Some(&NSString::from_str(&item.id)),
                    Some(&domain),
                    &set,
                );
                made.setExpirationDate(Some(&never));
                made
            })
            .collect();
        let made = NSArray::from_retained_slice(&made);
        waited(|done| unsafe { index.indexSearchableItems_completionHandler(&made, Some(done)) })
    }

    pub fn clear(domain: Option<&str>) -> Result<(), String> {
        let index = unsafe { CSSearchableIndex::defaultSearchableIndex() };
        match domain {
            Some(domain) => {
                let domains = NSArray::from_retained_slice(&[NSString::from_str(domain)]);
                waited(|done| unsafe { index.deleteSearchableItemsWithDomainIdentifiers_completionHandler(&domains, Some(done)) })
            }
            None => waited(|done| unsafe { index.deleteAllSearchableItemsWithCompletionHandler(Some(done)) }),
        }
    }

    // `extern "C"`: a panic aborts here rather than unwinding into AppKit (and the body catches its own).
    type Continue = unsafe extern "C" fn(&AnyObject, Sel, *mut AnyObject, *mut NSUserActivity, *mut AnyObject) -> Bool;
    static TAO: OnceLock<Imp> = OnceLock::new();
    static SCHEME: OnceLock<&'static str> = OnceLock::new();

    /// A Spotlight result's link, if `activity` is one of ours.
    fn spotlight_url(activity: &NSUserActivity) -> Option<Option<Retained<NSURL>>> {
        if !activity.activityType().isEqualToString(unsafe { CSSearchableItemActionType }) {
            return None;
        }
        let id = activity
            .userInfo()
            .and_then(|info| info.objectForKey(unsafe { CSSearchableItemActivityIdentifier }))
            .and_then(|value| value.downcast::<NSString>().ok())
            .map(|id| id.to_string());
        let scheme = SCHEME.get().copied().unwrap_or("piju");
        Some(id.as_deref().and_then(|id| item_link(id, scheme)).and_then(|link| NSURL::URLWithString(&NSString::from_str(link))))
    }

    unsafe extern "C" fn continue_activity(
        this: &AnyObject,
        sel: Sel,
        app: *mut AnyObject,
        activity: *mut NSUserActivity,
        handler: *mut AnyObject,
    ) -> Bool {
        let ours = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
            let url = unsafe { activity.as_ref() }.and_then(spotlight_url)?;
            if let Some(url) = url {
                let urls = NSArray::from_retained_slice(&[url]);
                let _: () = unsafe { msg_send![this, application: app, openURLs: &*urls] };
            }
            Some(Bool::YES)
        }));
        match ours {
            Ok(Some(answer)) => answer,
            Err(_) => Bool::NO,
            // Everything else (a Handoff web page) stays tao's.
            Ok(None) => {
                let tao: Continue = unsafe { std::mem::transmute(*TAO.get().expect("installed before swapped")) };
                unsafe { tao(this, sel, app, activity, handler) }
            }
        }
    }

    /// Wrap tao's `application:continueUserActivity:restorationHandler:` — in
    /// `setup`, before launch ends, so a result that launched the app is heard.
    /// Only when the delegate's OWN class defines it (tao's `TaoAppDelegateParent`);
    /// an inherited one would rewrite a superclass every instance shares.
    pub fn install(app: &tauri::AppHandle) {
        let _ = SCHEME.set(scheme_of(&app.config().identifier));
        let wanted = sel!(application:continueUserActivity:restorationHandler:);
        let shared: *mut AnyObject = unsafe { msg_send![class!(NSApplication), sharedApplication] };
        let delegate: *mut AnyObject = unsafe { msg_send![shared, delegate] };
        let Some(delegate) = (unsafe { delegate.as_ref() }) else {
            eprintln!("PiJu: no app delegate; Spotlight results will not open");
            return;
        };
        let class = delegate.class();
        let Some(method) = class.instance_methods().iter().copied().find(|method| method.name() == wanted) else {
            eprintln!("PiJu: {} does not define continueUserActivity; Spotlight results will not open", class.name().to_string_lossy());
            return;
        };
        if TAO.set(method.implementation()).is_err() {
            return;
        }
        let ours: Continue = continue_activity;
        unsafe { method.set_implementation(std::mem::transmute::<Continue, Imp>(ours)) };
    }
}

#[cfg(test)]
mod tests {
    use super::{item_link, scheme_of};

    #[test]
    fn only_a_note_or_task_link_in_this_builds_scheme_is_handed_on() {
        assert_eq!(scheme_of("com.piju.desktop"), "piju");
        assert_eq!(scheme_of("com.piju.desktop.dev"), "piju-dev");
        assert_eq!(item_link("piju://note/3/14?p=account-1", "piju"), Some("piju://note/3/14?p=account-1"));
        assert_eq!(item_link("piju://task/3/15?p=account-1", "piju"), Some("piju://task/3/15?p=account-1"));
        assert_eq!(item_link("piju-dev://note/3/14", "piju-dev"), Some("piju-dev://note/3/14"));
        assert_eq!(item_link("piju-dev://note/3/14", "piju"), None);
        assert_eq!(item_link("piju://note/3/14", "piju-dev"), None);
        assert_eq!(item_link("piju://auth?code=x", "piju"), None);
        assert_eq!(item_link("piju://pair?token=x", "piju"), None);
        assert_eq!(item_link("https://evil.test/note/3/14", "piju"), None);
    }
}
