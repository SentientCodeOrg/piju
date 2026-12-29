<?php

/**
 * Refusals for the offline outbox's command API (`POST /api/v1/tasks/commands`)
 * and its attachment upload (`POST /api/v1/tasks/{task}/attachments`).
 *
 * Read by scripts before people — the only caller that can provoke most of
 * these is the sync queue in public/assets/js/offline-outbox.js — but they
 * travel in a JSON `error.message` field that can end up in a log, a bug
 * report, or a conflict tray a person actually reads, so they are sentences
 * and they are translated like everything else.
 */
return [
    // A command's task or space id did not resolve through visibleTo(). The
    // same message whether the row never existed or the caller simply
    // cannot see it — see TaskCommand's class docblock for why.
    'command_target_missing' => 'That item could not be found.',

    // The command's `type` is not one TaskCommandRegistry knows. Almost
    // always a newer client than this server — see the registry's docblock.
    'command_unknown' => 'Unknown command type: :type.',

    // A command's `args` failed validation against its handler's rules().
    // The per-field detail travels separately, in error.errors.
    'command_invalid_args' => 'That command\'s arguments were invalid.',

    // Two commands in one batch shared an id, so a result could not be
    // matched back to the queue entry that asked for it.
    'batch_duplicate_id' => 'Two commands in this batch used the same id.',

    // More commands than MAX_COMMANDS in a single POST.
    'batch_too_many' => 'Too many commands in one batch.',

    // Two commands in one batch minted the same temp_id, so every later
    // reference to that name would be ambiguous.
    'batch_duplicate_temp_id' => 'Two commands in this batch used the same temporary id.',

    // A command carried a temp_id so that later commands could name it, but
    // no client_token — so a replayed batch would create a second task and
    // the name would bind to the duplicate. See the controller's docblock.
    'batch_temp_id_needs_token' => 'A command named :temp_id for later use must also carry a client_token.',

    // A command referred to a temp_id the batch DOES declare, but declares
    // later — a forward reference. Not a mistyped name: only a declared name
    // is treated as a reference at all, so the fix is the queue's order.
    'command_unknown_temp_id' => ':field refers to :temp_id, which is created later in this batch.',

    // A temp_id was put on a command that cannot create a task, so there
    // would be nothing new for a later command to name.
    'batch_temp_id_not_minting' => 'Only a command that creates a task may be named; :type cannot, so :temp_id has nothing to refer to.',

    // A task.update or task.schedule carrying a `base` map found a field
    // whose current value is not the one the caller last saw. The per-field
    // detail travels in error.conflicts, and what DID land in error.applied.
    'command_conflict' => 'Somebody else changed that while you were away.',

    // A create carried a client_token another row already holds, and it was
    // not the same person on the same board — so TaskService could not find
    // the original to answer with. The write is refused rather than made twice.
    'command_duplicate_token' => 'That item was already created.',

    // A handler's service swallowed its own failure and answered false
    // (CommandFailed::notSaved()); nothing was stored.
    'command_not_saved' => 'That did not save. Nothing has changed.',

    // habit.checkin named a day that has not come yet (D15).
    'habit_future_day' => 'That day has not come yet.',

    // App\Services\Api\DeviceTokens::mint() found an ability outside
    // ABILITIES — almost always a typo, since the caller (a "pair this
    // device" panel) offers only known abilities to begin with. Refused
    // rather than dropped, so a typo cannot mint a token quietly weaker than
    // intended. :ability echoes back what was refused.
    'device_unknown_ability' => 'Unknown device ability: :ability.',

    // mint() was asked to create a token with no abilities at all — never
    // what anybody meant, since a token that can do nothing is not a device
    // pairing, it is a mistake.
    'device_needs_an_ability' => 'A device needs at least one ability.',

    // This person already holds DeviceTokens::LIMIT live (non-expired)
    // tokens. Revoke one before pairing another.
    'device_limit_reached' => 'You have reached the limit on paired devices. Remove one under Settings, Security, then try again.',

    // DeviceTokens::revoke() found no token by that id belonging to the
    // caller — the same message whether it never existed or belongs to
    // somebody else, so a guessed id cannot be used to discover which ones
    // are real.
    'device_not_found' => 'That device could not be found.',

    // App\Services\Api\PushDevices::register() found a platform outside
    // PLATFORMS — the same rule as device_unknown_ability, above, and for
    // the same reason: silently accepting it would register a device
    // nothing could ever push to. :platform echoes back what was refused.
    'device_unknown_platform' => 'Unknown device platform: :platform.',

    // register() was given an empty registration token. Refused rather than
    // stored: ('apns', '') is a valid unique key, so every client with the
    // same bug would take over one shared row in turn — a row that could
    // never receive a push anyway.
    'device_token_required' => 'A device needs a registration token.',

    // Longer than push_devices.device_token can hold. Refused here so it is
    // a translated 422 rather than a Postgres "value too long" 500.
    'device_token_too_long' => 'That device token is longer than :max characters.',

    // register() was given a token_id that is not a live personal access
    // token belonging to the caller. The same sentence whether it never
    // existed or belongs to somebody else — see device_not_found below for
    // why. NOTE the vocabulary: this is about the Sanctum CREDENTIAL, not
    // about the APNs/FCM registration token the two keys above describe.
    'device_credential_unknown' => 'That device credential could not be found.',

    // A cookie-authenticated caller asked to register for push. Sanctum gives
    // a session request a TransientToken, which has no id because it is not a
    // row — so there is nothing for push_devices.token_id to point at, and
    // nothing a later revocation could revoke. A phone registering for push
    // already holds a device token; a browser doing it is a client bug.
    'device_needs_a_token_credential' => 'Registering for push needs a device token, not a browser session.',

    // TaskAttachmentController::store() found no file, or an upload that
    // failed — the same message either way, matching the web endpoint's own
    // tasks.attachment_missing.
    'attachment_missing' => 'No file was received.',

    // TaskAttachmentService::store() refused the file — too large, a blocked
    // extension, storage unwritable, or no free name left to try. One
    // generic sentence rather than the service's own message: two of those
    // refusals are plain English text, not run through __(), so echoing them
    // here would leave an untranslated fragment in an Italian or Spanish
    // response.
    'attachment_refused' => 'That attachment could not be stored.',
    'photo_refused' => 'That picture could not be used.',
    // ⚠️ CredentialRequest, for an account that signs in with Google or Apple
    // and has no password: there is nothing the phone could ask for that the
    // server could check, so it says where the second factor is.
    'credential_needs_password' => 'This account has no password yet. Set one on the web first, then come back here.',

    // ⚠️ THE API'S SIGN-IN DOOR. Every one of these is a sentence a phone puts
    // on a screen, so none of them names a mechanism the reader did not choose.
    'two_factor_required' => 'Enter the code from your authenticator app to finish signing in.',
    'two_factor_unknown' => 'That sign-in took too long. Start again.',
    'two_factor_no_email' => 'This account does not use emailed codes.',
    // ⚠️ ONE SENTENCE FOR EVERY WAY THE HANDOFF FAILS — unknown, spent,
    // expired, or presented without the verifier it was bound to. Telling them
    // apart would say whether a code was ever real to whoever intercepted it.
    'handoff_unusable' => 'That sign-in could not be completed. Try again from the app.',
    // ⚠️ THE WALL, ON THIS SIDE OF THE PRODUCT. A browser meets
    // `RequireConfirmedEmail` and is sent to a screen; a phone holds a token
    // and has no screen to be sent to, so it is told in a sentence and given
    // a code to branch on. The three endpoints that FIX it stay open — read
    // the profile, ask to move the address, send the link again — because a
    // wall a phone cannot get out of is an app that has to be deleted and
    // reinstalled to be recovered.
    'email_unconfirmed' => 'Confirm your email address to carry on. We sent a link to :email; you can ask for another from your account settings.',
    // ⚠️ A SESSION-AUTHENTICATED CALLER ASKING A TOKEN ROUTE TO REVOKE "this
    // token". There is none to revoke — a first-party session carries a
    // `TransientToken` with no row behind it — and 409 says "your request
    // makes no sense here" rather than pretending something was deleted.
    'no_device_token' => 'This request is not signed in with a device token, so there is none to sign out.',

    // The MCP endpoint's `create_task` with no space, for somebody with no edit right on their own My tasks.
    'mcp_needs_space' => 'You cannot add tasks to your own My tasks space. Name a space with space_id, or ask the person to.',

    // MCP tools' own refusals (P2): update_note's lock, update_task's fan-out.
    'mcp_base_required' => 'Sending a body needs base: call get_note and pass the base it returns.',
    'mcp_note_changed' => 'This note changed since you read it. Call get_note again, then retry with the new base. Nothing was written.',
    'mcp_nothing_to_change' => 'Nothing to change: send at least one field to update.',
    'mcp_applied' => 'Already applied before the refusal: :applied.',

    // import_note's refusals.
    'mcp_import_source' => 'The file source is ambiguous: send exactly one of content_base64 or url.',
    'mcp_import_format' => 'Unsupported file type. Send a file whose name ends in .md, .markdown, .txt or .docx (set filename).',
    'mcp_import_base64' => 'content_base64 is not valid base64.',
    'mcp_import_too_big' => 'The file is larger than 2 MB. Nothing was imported.',
    'mcp_import_empty' => 'Nothing readable was found in the file. Nothing was imported.',
    'mcp_import_too_long' => 'The file turns into more than :max characters, the most a note can hold. Split it into smaller files. Nothing was imported.',
    'mcp_import_url_refused' => 'That link cannot be fetched: it must be an https address on the public internet.',
    'mcp_import_fetch_failed' => 'The file could not be fetched from that link (it must answer 200 directly, without a redirect).',
    'mcp_import_rate' => 'Too many downloads from links in the last minute. Wait a little and retry.',

    // attach_file's refusals (the rest are import_note's, shared).
    'mcp_attach_target' => 'Send exactly one of task_id or note_id.',
    'mcp_attach_name' => 'Set filename: a file name is required with content_base64, and a link must end in one.',
    'mcp_attach_blocked' => 'That file type is not allowed as an attachment (executables and scripts are blocked).',
    'mcp_attach_too_big' => 'The file is larger than :max MB, the attachment limit. Nothing was attached.',
    'mcp_attachment_too_big' => 'The file is larger than :max MB, the most an agent can read. Open it in :app instead.',
    'device_admin_needs_superadmin' => 'Only a superadmin can create an agent with system access.',
    'device_admin_not_in_pane' => 'System access cannot be granted from a pane session; sign in on the web.',
    'device_people_not_in_pane' => 'People access cannot be granted from a pane session; sign in on the web.',
    'device_admin_needs_password' => "Set a password on this page first: system access asks for it.",
    'mcp_space_has_picture' => 'This space has a picture; change its icon in the app. Nothing was changed.',
    'mcp_sections_whole' => 'Send every section of the space exactly once, with no repeats.',
    'mcp_target_scope' => 'Send exactly one of space_id or workspace_id.',
    'mcp_needs_workspace_admin' => 'Only an administrator of the workspace can do this.',
    'mcp_role_not_raise' => 'This can add someone to a space or raise their role up to editor. Lowering a role or making someone owner happens in the app.',
    'mcp_needs_people' => 'This key may not manage people. Create one with that option in the app, under Settings, Security.',
    'mcp_habit_amount' => 'Record 1 or more. To undo or lower a check-in, use the app.',
    'mcp_habit_skipped' => 'The person skipped that day; to record it, un-skip it in the app first. Nothing was changed.',
    'mcp_habit_day_not_expected' => 'This habit is not expected on that day, so nothing was recorded.',
    'mcp_invite_send' => 'Set send: true to email the invitation. Ask the person first.',
    'mcp_invite_rate' => 'Too many invitations were sent lately. Try again later.',
    'mcp_invite_not_sent' => 'The invitation was created but the email was not sent. It is pending under People in the app; revoke it there if you do not want it.',
    'journal_not_personal' => 'A day note lives only in your personal space.',
];
