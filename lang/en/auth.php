<?php

/**
 * Sign-in strings.
 *
 * ⚠️ `failed` IS DELIBERATELY VAGUE. It answers both "no account with that
 * address" and "wrong password" with one sentence, because telling them apart
 * turns the form into a way to ask which addresses have accounts here.
 */

return [
    'failed' => 'Those details do not match an account.',
    'password' => 'The password is wrong.',
    'sign_in' => 'Sign in',
    'sign_in_lead' => 'Sign in to your workspace.',
    'email' => 'Email',
    'email_or_username' => 'Email or username',
    'password_label' => 'Password',
    'password_show' => 'Show',
    'password_hide' => 'Hide',
    'remember' => 'Keep me signed in',
    'throttle' => 'Too many attempts. Try again in :seconds seconds.',
    'identity_linked' => 'Your account is now linked.',
    'identity_link_taken' => 'That identity already belongs to another account.',

    // ⚠️ ONE SENTENCE FOR EVERY REFUSAL, exactly as `failed` above is one
    // sentence for two. A callback can fail because the state did not match,
    // because the token expired, or because that address already belongs to
    // somebody else — and the last of those, said plainly, is a way to ask
    // which addresses have accounts here. The log gets the reason.
    'social_failed' => 'That sign-in could not be completed. Try again, or sign in with your password.',
    'social_unavailable' => 'That way of signing in is not available here.',
    // ⚠️ SAID AFTER THE FACT, NOT ASKED FIRST. The address was verified by
    // the provider and whoever holds that mailbox could already have taken
    // the account with a password reset — but a new way in that appeared
    // without a word is one nobody would think to look for.
    'social_linked' => ':name is now linked to your account. You can sign in either way from now on.',
    'social_reclaimed' => ':name is now linked to your account. This address had never been confirmed, so we removed the password, passkeys, second factor and signed-in devices it had: set yours up again under Security.',
    'social_or' => 'or',
    'social_continue' => 'Continue with :name',
    'register' => 'Create an account',
    'register_lead' => 'Somewhere for your work to live.',
    'register_link' => 'Create an account',
    'your_name' => 'Your name',
    'already_have_an_account' => 'Already have an account?',

    // ⚠️ THE LABEL FOR THE SWITCH, NOT A HEADING ABOVE IT. It names the row of
    // languages for a screen reader and is drawn nowhere — the words in the row
    // are the languages themselves, in their own languages, which is what
    // somebody looking for theirs is looking for. See App\Support\Locales::name().
    'language' => 'Language',
    'app_handoff_unreadable' => 'That app could not be signed in. Open it and try again.',
    'app_confirm_title' => 'Connect an app',
    'app_confirm_lead' => 'An app is asking to connect to your account',
    'app_confirm_account' => 'You are signed in as :name.',
    'app_confirm_grants' => 'If you allow this, the app will be able to read and change your tasks until you remove it from Security settings. Only continue if you just started this from an app you trust.',
    'app_confirm_allow' => 'Connect the app',
    'app_confirm_deny' => 'Not now',
    'app_confirm_foot' => 'You can remove a connected app at any time under Settings, Security.',
    'app_declined_title' => 'Nothing was shared',
    'app_declined_lead' => 'Nothing was shared',
    'app_declined_body' => 'The app was not connected and has no access to your account. You can close this window.',
    'mcp_confirm_lead' => '“:client” wants to connect to your account',
    'mcp_confirm_grants' => 'It calls itself “:name”, a name it chose. It will be able to find, read, create and change your tasks, comments, notes, labels, sections, spaces and note folders as you, to open your habits and stats, and to see who is on a space, but not delete anything or remove anyone, for 90 days or until you remove it under Settings, Security. Replaced note text stays in the note’s history; a rewritten task description or comment does not. You will be sent back to :host. Only continue if you just started this from an app you trust.',
    'mcp_confirm_grants_local' => 'It calls itself “:name”, a name it chose. It will be able to find, read, create and change your tasks, comments, notes, labels, sections, spaces and note folders as you, to open your habits and stats, and to see who is on a space, but not delete anything or remove anyone, for 90 days or until you remove it under Settings, Security. Replaced note text stays in the note’s history; a rewritten task description or comment does not. You will be sent back to a program on this computer. Only continue if you just started this from an app you trust.',
    'mcp_confirm_grants_app' => 'It calls itself “:name”, a name it chose. It will be able to find, read, create and change your tasks, comments, notes, labels, sections, spaces and note folders as you, to open your habits and stats, and to see who is on a space, but not delete anything or remove anyone, for 90 days or until you remove it under Settings, Security. Replaced note text stays in the note’s history; a rewritten task description or comment does not. You will be sent back to the app that opens :scheme://. Only continue if you just started this from an app you trust.',
    'mcp_unreadable_title' => 'That connection request could not be read',
    'mcp_unreadable_body' => 'That connection request could not be read. Start again from the app.',

    /*
    |----------------------------------------------------------------------
    | Proving an address
    |----------------------------------------------------------------------
    |
    | ⚠️ THE SCREEN, THE BANNER AND THE WALL ALL SPEAK FROM HERE, and every
    | one of them is built by a controller with `__()` rather than reaching
    | the browser through the `js` group. A guest screen's sentences cannot
    | change before the server speaks again, which is the rule
    | `AGENTS.md` states for exactly this host.
    |
    */

    'confirm_mail_subject' => 'Confirm your email address for :app',
    'confirm_change_mail_subject' => 'Confirm your new email address for :app',
    'confirm_mail_greeting' => 'Hello,',
    'confirm_mail_intro' => 'Confirm :email so we can reach you about your account — and so you can get back in if you ever forget your password.',
    'confirm_change_mail_intro' => 'Somebody asked to move a :app account to :email. Confirm it and this becomes the address you sign in with; until then nothing changes.',
    'confirm_mail_action' => 'Confirm this address',
    'confirm_mail_expires' => 'The link works for :hours hours.',
    'confirm_mail_ignore' => 'If you did not create an account, ignore this message — nothing will happen.',
    'confirm_change_mail_ignore' => 'If you did not ask for this, ignore this message: the account keeps its old address, and nobody can move it here without this link.',

    'verify_title' => 'Confirm your address',
    'verify_lead' => 'One link, and you are done.',
    'verify_sent_to' => 'We sent a link to :email. Open it and this account is confirmed.',
    'verify_wall_lead' => 'Confirm your address to carry on',
    'verify_wall_body' => 'It has been :days days since this account was created. Open the link we sent to :email, or send yourself another one.',
    'verify_resend' => 'Send another link',
    'verify_resent' => 'Sent. Give it a minute, and check the spam folder.',
    'verify_change' => 'Change the address',
    'verify_back' => 'Back to sign in',
    'verify_done' => 'Thank you — your address is confirmed.',
    'verify_link_sign_in' => 'Sign in to the account this link was sent for, then open the link again to confirm it.',
    'verify_link_press' => 'Press the button to confirm :email.',
    'verify_link_press_change' => 'Press the button to move your account to :email.',
    'verify_link_confirm' => 'Confirm my address',
    'verify_unknown' => 'We do not know that link.',
    'verify_used' => 'That link has already been used.',
    'verify_already' => 'That address is already confirmed. There is nothing left to do.',
    'verify_already_resend' => 'That address is already confirmed, so there was nothing to send.',
    'verify_expired' => 'That link has expired. Send yourself another one.',
    'verify_taken' => 'That address now belongs to another account, so it cannot be moved onto this one.',

    // ⚠️ THE BANNER IS THREE PIECES, NOT ONE SENTENCE — a title that says what
    // is wanted, a detail that says where the link went and how long is left,
    // and a button. One long sentence with the address and a countdown folded
    // into it read as an error message; this reads as an errand.
    'confirm_banner_title' => 'Confirm your email address',
    'confirm_banner_detail' => 'We sent a link to :email. Opening it keeps you able to get back in if you forget your password.',
    'confirm_banner_detail_counting' => 'We sent a link to :email. :days days left before you have to confirm to carry on.',
    'confirm_banner_detail_last_day' => 'We sent a link to :email. Today is the last day before you have to confirm to carry on.',
    'confirm_banner_link' => 'Confirm it now',

    // ⚠️ THE DIALOG THE BANNER'S BUTTON OPENS, AND IT BORROWS RATHER THAN
    // RESTATES. Its title is `confirm_banner_title`, its explanation is
    // `verify_sent_to` (or `profile.email_pending` while a change is in
    // flight), its resend button is `verify_resend` and its field's label is
    // `profile.email` — the same errand said the same way wherever it is
    // drawn. Only the four sentences below are the dialog's own, because
    // nothing else in the product says them.
    'confirm_dialog_change_lead' => 'Typed the wrong address? Put the right one in and the link goes there instead.',
    'confirm_dialog_send' => 'Send it there',
    'confirm_dialog_same' => 'That is the address on this account, so we sent its link again.',
    'confirm_dialog_failed' => 'That did not reach us. Check your connection and try again.',

    // ⚠️ THE MODAL THAT COVERS A PAGE WHOSE SESSION LAPSED — five sentences
    // that existed in no locale at all until 2026-09-16, so every reader in
    // every language was shown `auth.interim_modal_title` and the other four
    // as literal key names. components/auth-modal.blade.php is included by
    // layouts/admin.blade.php unconditionally, which is every page in the
    // product.
    //
    // ⚠️ THE TITLE IS ALSO THE IFRAME'S `title`, so it has to read as a name
    // for the thing inside rather than as an instruction to the page.
    'interim_modal_title' => 'Sign in again to carry on',
    'interim_modal_intro' => 'Your session ended while this page was open. Signing in here puts it back exactly as you left it — nothing you were doing has been lost.',
    'interim_reload' => 'Reload the page',
    'interim_go_to_login' => 'Go to the sign-in page',
    // ⚠️ SAID WHEN THE ACCOUNT THAT SIGNED BACK IN IS NOT THE ONE THAT LAPSED.
    // auth-modal.js:293 replaces the intro with this and then reloads after
    // 1.5s, so it explains a page that is about to change under the reader.
    'interim_other_admin' => 'You signed in as a different account, so this page is about to reload.',
    'mcp_confirm_people' => 'Let it manage people too',
    'mcp_confirm_people_hint' => 'It may add workspace members to your spaces, up to editor, and email invitations to join a workspace you run, as a member, as you.',
];
