<?php

/**
 * The error pages.
 *
 * ⚠️ `not_found_body` DELIBERATELY ANSWERS TWO QUESTIONS WITH ONE SENTENCE.
 * "There is no such page" and "there is, and it is not yours" are different
 * facts, and telling them apart turns a 404 into a way of asking which spaces,
 * tasks and workspaces exist. Every controller in this application already
 * answers an invisible row with 404 rather than 403 for the same reason; these
 * words have to match that, or the wording undoes the routing.
 */

return [
    'take_me_back' => 'Take me back',
    'not_found_heading' => 'There is nothing here',
    'not_found_body' => 'This page does not exist, or it is not one you can open.',
    'forbidden_heading' => 'Not for you',
    'forbidden_body' => 'You are signed in, but this is not something your account can reach.',
    'expired_heading' => 'This page waited too long',
    'expired_body' => 'Go back, reload, and try once more. Nothing you typed was sent.',
    'too_many_heading' => 'Too many attempts',
    'too_many_body' => 'Wait a moment and try again.',
    'server_heading' => 'Something went wrong',
    'server_body' => 'It is at our end, not yours. It has been recorded and somebody will look.',
    'maintenance_heading' => 'Back shortly',
    'maintenance_body' => ':app is being updated. Nothing is lost — try again in a minute.',
];
