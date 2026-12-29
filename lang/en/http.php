<?php

/**
 * Statuses this application answers an API caller with, in words.
 *
 * These are read by scripts rather than by people — the offline outbox
 * (public/assets/js/offline-outbox.js) is the only caller that can provoke any
 * of them — but they travel in a JSON `error` field that ends up in a log, a
 * bug report or a console somebody has to make sense of, so they are sentences
 * and they are translated like everything else.
 */
return [
    // The same idempotency key presented by a different user. Not a race:
    // two clients cannot generate one 16-character key by accident.
    'idempotency_key_conflict' => 'That request key belongs to a different session.',

    // The same key against a different endpoint — a client bug. Answering it
    // from the store would hand the caller another write's response.
    'idempotency_key_reused' => 'That request key was already used for a different request.',

    // The first attempt is still running. The caller is asked to come back,
    // not told the write failed.
    'idempotency_in_flight' => 'That request is already being processed. Try again shortly.',

    // The caller named a workspace in X-Tenant-Id that is not one of
    // theirs. The same answer for an id that does not exist, so the refusal
    // cannot be used to probe which workspaces are real.
    'tenant_not_yours' => 'That workspace is not one of yours.',
];
