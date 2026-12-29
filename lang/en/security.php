<?php

/**
 * Two-factor authentication and passkeys.
 */

return [

    // --------------------------------------------------------------- the page

    'title' => 'Security',
    'lead' => 'How you prove it is you, beyond your password.',

    // ------------------------------------------------------------ the factors

    'totp_title' => 'Authenticator app',
    'totp_lead' => 'A six-digit code from an app on your phone. Works with no signal and no network.',
    'totp_on' => 'On',
    'totp_off' => 'Off',
    'totp_start' => 'Set up',
    'totp_scan' => 'Scan this with your authenticator app, then type the code it shows.',
    'totp_manual' => 'Or type this key in by hand:',
    'totp_confirm' => 'Turn it on',
    'totp_confirmed' => 'Your authenticator app is set up.',
    'totp_bad_code' => 'That code did not match. Codes change every thirty seconds — try the current one.',
    'totp_disable' => 'Turn off',
    'totp_disabled' => 'Your authenticator app is no longer used.',

    'email_title' => 'Code by email',
    'email_lead' => 'A code sent to your address each time you sign in.',
    'email_enable' => 'Turn on',
    'email_disable' => 'Turn off',
    'email_enabled' => 'You will be sent a code when you sign in.',
    'email_disabled' => 'You will no longer be sent a code.',

    'recovery_title' => 'Recovery codes',
    'recovery_lead' => 'Single-use codes for when you cannot reach any of the above.',
    'recovery_left' => ':count left',
    'recovery_none' => 'None yet',
    'recovery_generate' => 'Generate codes',
    'recovery_regenerate' => 'Replace them',
    'recovery_shown_once' => 'Save these somewhere safe. They are shown once and never again, and generating a new set replaces every one of these.',
    'recovery_generated' => 'A new set of recovery codes has been generated. The old ones no longer work.',
    'recovery_download' => 'Download',

    'passkeys_title' => 'Passkeys',
    'passkeys_lead' => 'Sign in with your device instead of a password — a fingerprint, a face, or a security key.',
    'passkeys_add' => 'Add a passkey',
    'passkeys_none' => 'You have no passkeys yet.',
    'passkeys_added' => 'Passkey added.',
    'passkeys_removed' => 'Passkey removed.',
    'passkeys_name' => 'Name',
    'passkeys_added_on' => 'Added :date',
    'passkeys_last_used' => 'Last used :date',
    'passkeys_never_used' => 'Never used',
    'passkeys_remove' => 'Remove',
    'passkeys_unsupported' => 'This browser cannot use passkeys.',
    'passkeys_failed' => 'That did not work. Try again, or use a different device.',
    'passkeys_cancelled' => 'Cancelled.',
    'passkeys_default_name' => 'Passkey',
    'passkeys_no_password' => 'You have no password set, so your passkeys are the only way you can sign in. Keep at least one, or set a password on the Profile tab.',
    'passkeys_last_way_in' => 'This is the only way you have of signing in. Set a password or add another passkey first.',

    // ---------------------------------------------------------- the devices

    'sessions_title' => 'Where you are signed in',
    'sessions_lead' => 'The browsers signed in to your account right now, and the apps on your phones.',
    'sessions_active_now' => 'Active now',
    'sessions_last_active' => 'Last active :when',
    'sessions_app' => ':app app',
    'sessions_logout_others' => 'Log out other devices',
    'sessions_logout_lead' => 'Signs out every other browser. Phones and AI apps keep their own Revoke below.',
    'sessions_logged_out' => 'Signed out of :count other browser(s).',
    'devices_title' => 'Devices',
    'devices_lead' => 'The browsers you have signed in from. Anything here you do not recognise means somebody else has your password.',
    'devices_none' => 'Nothing yet. A device appears here the first time you sign in on it.',
    'devices_name' => ':browser on :platform',
    'devices_unknown' => 'Unrecognised browser',
    'devices_this_one' => 'This device',
    'devices_last_seen' => 'Last seen :date',
    'devices_trusted_until' => 'Skips your code until :date',
    'devices_asks' => 'Asks for your code',
    'devices_forget' => 'Forget',
    'devices_forget_others' => 'Forget every other device',
    'devices_forgotten' => 'That device has been forgotten. It will be asked for a code again.',
    'devices_forgot_others' => ':count other device(s) forgotten. They will be asked for a code again.',
    'devices_gone' => 'That device is not on your list any more.',

    'trust_device' => 'Do not ask for a code on this device again',

    'sign_in_with_passkey' => 'Use a passkey',

    // --------------------------------------------------------- the challenge

    'challenge_title' => 'Two-factor authentication',
    'challenge_lead' => 'Enter the code to finish signing in.',
    'challenge_action' => 'Continue',
    'challenge_cancel' => 'Sign in as somebody else',

    'code_label' => 'Code',
    'code_placeholder' => '123456',
    'code_invalid' => 'That code is not right, or it has already been used.',
    'code_sent' => 'A code is on its way to your address.',
    'code_too_many' => 'Too many codes have been sent. Try again in :seconds seconds.',
    'send_code' => 'Email me a code',
    'send_code_to' => 'Email a code to :email',

    'use_recovery' => 'Use a recovery code instead',
    'recovery_label' => 'Recovery code',
    'recovery_placeholder' => 'xxxxx-xxxxx',

    // ---------------------------------------------------------------- the mail

    'mail_subject' => 'Your sign-in code',
    'mail_greeting' => 'Hello',
    'mail_intro' => 'Your code for signing in is:',
    'mail_expires' => 'It works for :minutes minutes, once.',
    'mail_unexpected' => 'If you were not signing in, somebody else has your password. Change it.',

    // -------------------------------------------------------------- refusals

    'needs_password' => 'Set a password first. Without one, turning this on could leave you unable to sign in.',
    'nothing_to_confirm' => 'That setup has expired. Start again.',


    // -------------------------------------------------------- paired apps

    // The phones and watches holding a device token. NOT the trusted browsers
    // above them: these are credentials in their own right.

    'paired_title' => 'Paired apps',
    'paired_lead' => 'Phones, watches and tablets signed in to this account. Each holds its own key, and revoking one takes that device’s access away without touching the others.',
    'paired_none' => 'Nothing is paired yet.',
    'paired_ready_title' => 'Pair your phone now',
    'paired_shown_once' => 'This key is shown once and cannot be shown again. Scan the square with the :app app, or type the code below into it.',
    'paired_code_label' => 'Pairing code',
    'paired_code_hint' => 'Type it into the app, or scan the square above. It works once.',
    'paired_code_copy' => 'Copy the code',
    'paired_code_copied' => 'Code copied',
    'paired_abilities_label' => 'What may it do?',
    'paired_name_label' => 'What is it?',
    'paired_name_placeholder' => 'My phone',
    'paired_pair' => 'Pair a device',
    'paired_cancel' => 'Cancel',
    'paired_done' => 'Done',
    'paired_revoke' => 'Revoke',
    'paired_revoke_all' => 'Revoke every paired device',
    'paired_read_only' => 'Can read my tasks',
    'paired_can_write' => 'Can read and change my tasks',
    'paired_last_used' => 'Last used :when',
    'paired_never_used' => 'Never used',

    // Connect an AI app by signing in (MCP OAuth): always shown, no key.
    'connect_title' => 'Connect your AI',
    'connect_lead' => 'Pick your app: :app shows the steps and notices as soon as it is connected. There is no key to copy, and each connection appears in the list below, where you can revoke it.',
    'connect_other' => 'Other apps',
    'connect_dialog_title' => 'Connect :app to :ai',
    'connect_dialog_title_other' => 'Connect :app to your AI',
    'connect_dialog_lead' => 'Takes about a minute. This window updates as soon as you are connected.',
    'connect_name' => 'Name',
    'connect_url' => 'Server URL',
    'connect_waiting' => 'Waiting for your AI to connect…',
    'connect_connected' => 'Connected. You can close this window.',
    'connect_gave_up' => 'Not connected yet. Reopen this window to keep waiting.',
    'connect_open' => 'Open :ai',
    'connect_copy' => 'Copy',
    'connect_claude_1' => 'Settings › Connectors › Add custom connector',
    'connect_claude_2' => 'Paste the name and the server URL',
    'connect_claude_3' => 'Click Add, then Connect',
    'connect_chatgpt_1' => 'Settings › Apps & Connectors › Advanced: turn on Developer mode',
    'connect_chatgpt_2' => 'Create a connector, paste the server URL and choose OAuth',
    'connect_lechat_1' => 'Intelligence › Connectors › Add connector › Custom MCP connector',
    'connect_lechat_2' => 'Paste the server URL, then Connect',
    'connect_other_1' => 'Add a remote MCP server (Streamable HTTP) with the server URL, or run one of the commands below',
    'connect_other_2' => 'No sign-in in your app? Use Connect an AI agent below to get a key',
    'connect_signin' => 'Sign in to :app and approve',

    // Connect an AI agent (MCP). The command and URL are shown once, with the key.
    'paired_agent_pair' => 'Connect an AI agent',
    'paired_agent_name_placeholder' => 'Claude Code',
    'paired_agent_ready_title' => 'Connect your AI agent now',
    'paired_agent_shown_once' => 'This key is shown once and cannot be shown again. Paste the command below into your agent, or use the URL and header in its settings.',
    'paired_agent_command_label' => 'Command for Claude Code',
    'paired_agent_command_hint' => 'Run it in a terminal. It holds your key, so keep it private.',
    'paired_agent_url_label' => 'Server URL',
    'paired_agent_url_hint' => 'For Cursor, Codex and other clients: use this URL with the header Authorization: Bearer plus the key.',
    'paired_agent' => 'AI agent: can read and change my tasks, notes, spaces, habits and stats, never delete or remove anyone',
    'paired_agent_admin' => 'AI agent with read-only system access (30 days)',
    'paired_agent_system' => 'Give it read-only access to system information',
    'paired_agent_system_hint' => 'It reads accounts, workspaces and health figures, never tasks or notes, for 30 days. Every call is recorded. This agent can only read system information; pair a separate agent for your own tasks. You will be asked for your password.',
    'paired_agent_people' => 'AI agent: can also add people to my spaces and invite them to a workspace I run',
    'paired_agent_people_option' => 'Let it manage people too',
    'paired_agent_people_option_hint' => 'It may add workspace members to your spaces, up to editor, and email invitations to join a workspace you run, as a member, as you. It still cannot remove or demote anyone.',
];
