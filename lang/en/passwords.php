<?php

/**
 * A forgotten password.
 *
 * ⚠️ `sent` IS RETURNED WHETHER OR NOT THE ADDRESS EXISTS, and the wording has
 * to survive that. "We have sent you a link" would be a lie half the time; "if
 * there is an account, a link is on its way" is true either way and says so
 * without confirming anything. The sign-in form next door is deliberately vague
 * for the same reason, and these two have to match or the pair of them answers
 * the question together.
 */

return [
    'forgot_title' => 'Forgotten password',
    'forgot_lead' => 'Give us the address you sign in with and we will send a link.',
    'forgot_action' => 'Send the link',
    'forgot_link' => 'Forgotten your password?',
    'back_to_sign_in' => 'Back to sign in',
    'sent' => 'If that address has an account here, a link is on its way. It is good for an hour.',
    'reset_title' => 'A new password',
    'reset_lead' => 'Choose a new password for this account.',
    'reset_action' => 'Set the password',
    'new_password' => 'New password',
    'confirm_password' => 'Confirm the password',
    'reset_failed' => 'That link is no longer valid. Ask for a new one.',
    'reset_done' => 'Your password is set. Sign in with it.',
    'mail_subject' => 'Reset your :app password',
    'mail_greeting' => 'Hello',
    'mail_intro' => 'Somebody asked to reset the password for this account.',
    'mail_intro_support' => 'Somebody who runs :app asked for this link on your behalf, most likely because you asked them for help getting back into your account.',
    'mail_action' => 'Choose a new password',
    'mail_expires' => 'The link stops working in :minutes minutes.',
    'mail_ignore' => 'If it was not you, nothing has happened and nothing will. You can ignore this.',
    'mail_ignore_support' => 'If no support request of yours explains this, do not open the link — tell us instead, because nobody should be sending you one.',
];
