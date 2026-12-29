<?php

/**
 * The AI assist stack's refusals, one per `AiAssistException` code —
 * `TaskAiController::aiError()` answers `ai.error_<code>` as the sentence the
 * panel prints. A code missing here reaches the reader as its own key.
 */

return [
    'error_disabled' => 'AI assist is not switched on for this workspace. An admin can turn it on in the workspace settings.',
    'error_cap_reached' => 'This workspace has used its AI budget for the month. It starts again next month, or an admin can raise it.',
    'error_auth' => 'The AI service refused this workspace\'s key. An admin needs to check it in the workspace settings.',
    'error_rate_limit' => 'That is a lot of AI requests in a short time. Wait a minute and try again.',
    'error_overloaded' => 'The AI service is busy right now. Try again in a few minutes.',
    'error_timeout' => 'The AI took too long to answer. Try again, or give it less to read.',
    'error_invalid' => 'The AI answered with something that could not be used. Try again.',
    'error_truncated' => 'The AI\'s answer was cut short. Try again with less material.',
    'error_changed_links' => 'Rewriting would have changed or lost a link, image or mention. Nothing was changed.',
    'error_too_long' => 'This note is too long for the AI (over :max characters). Nothing was sent.',
    'error_new_links' => 'The AI\'s answer named a link, image or person the note does not, so it was not used. Nothing was changed.',
    'error_unknown' => 'The AI request could not be completed. Try again in a moment.',
    'error_ai_consent_required' => 'Allow sending your text to Anthropic\'s Claude first to use AI features. Nothing was sent.',
];
