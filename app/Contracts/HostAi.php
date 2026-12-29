<?php

namespace App\Contracts;

/**
 * The writing assists, when the host offers any — and who pays for them.
 *
 * ⚠️ THE HOST OWNS THE METER, AND THAT IS A DECISION WITH A REASON. Sentient OS
 * bills every module's AI against ONE monthly cap: `AiUsage::withinCap()` sums
 * `ai_usage` across all of them, and eight modules write to that table. If this
 * module kept its own meter it would stop counting toward that cap, and an
 * instance configured for a fixed monthly spend could quietly spend it twice —
 * once on Tasks and once on everything else. So the module says what it wants
 * and what surface is asking; the host decides whether there is budget, makes
 * the call, and records what it cost.
 *
 * ⚠️ `available()` FOLDS THE CAP IN AND {@see configured()} DOES NOT, and the
 * split is not decoration. The cap is a 429 that must be asked LATE — after the
 * module's own free refusals — while "is AI set up here" is a 403 asked first.
 * Collapsing them told a reader with an empty day that they were out of budget.
 * The cap is checked inside {@see complete()} as well, so a caller that skips
 * the pre-check still cannot overspend.
 *
 * ⚠️ THE SHAPE FOLLOWS THE PROVIDER'S. A system prompt and a user text, not one
 * merged string: the module's prompts are written as that pair, and flattening
 * them here would make the binding reconstruct something it cannot reconstruct
 * correctly.
 */
interface HostAi
{
    /**
     * Whether the instance has SET AI UP at all — switched on and keyed.
     *
     * ⚠️ NOT THE SAME QUESTION AS {@see available()}, AND THE DIFFERENCE IS
     * VISIBLE TO READERS. This one is the instance gate, and it answers 403:
     * the feature is not on here. Being at the cap is a 429 and comes later,
     * because two of this module's refusals are FREE and truer — a reader with
     * an empty day should hear "there is nothing to plan into this day", not
     * "the monthly limit has been reached", and `PlannerAutoPlanTest` pins that
     * order. Ask this before building a prompt; ask `available()` before
     * spending.
     *
     * @return bool
     */
    public function configured(): bool;

    /**
     * Whether an assist can run right now — configured, keyed, and under cap.
     *
     * @return bool
     */
    public function available(): bool;

    /**
     * One completion, metered.
     *
     * ⚠️ NEVER THROWS FOR A FAILED ASSIST. The reason comes back as `error`,
     * carrying the host's stable slug — `disabled`, `ai_consent_required`, `cap_reached`, `invalid`,
     * `truncated`, `auth`, `rate_limit`, `overloaded`, `timeout`, `unknown` —
     * because a standalone host binding another provider cannot be expected to
     * raise this application's exception class. Callers turn it back into
     * whatever their own surface throws.
     *
     * ⚠️ A FAILURE CAN STILL COST MONEY. A `truncated` answer is a completed,
     * fully billed call whose text is unusable; the host records that spend, so
     * the cap stays in step with the bill. A free failure records nothing.
     *
     * @param string $system    System prompt.
     * @param string $userText  The user turn.
     * @param int    $maxTokens Output ceiling.
     * @param string $surface   Which feature is asking, for the usage log.
     *                          The module knows this; the host cannot.
     * @param int    $userId    Who asked, for the usage log.
     * @return array{text: string, error: string|null}
     */
    public function complete(
        string $system,
        string $userText,
        int $maxTokens,
        string $surface,
        int $userId,
    ): array;

    /**
     * One completion that READS FILES, metered exactly as {@see complete()} is.
     *
     * ⚠️ A SECOND METHOD RATHER THAN AN OPTIONAL ARGUMENT ON THE FIRST, and the
     * reason is that every existing caller sends a bare string as its user turn
     * and every fake asserts on one. A `?array $files = null` would make the
     * shape of the user turn depend on a value, which is the one thing a
     * binding to another provider cannot be asked to reconstruct correctly —
     * the same argument the class comment makes for keeping system and user
     * apart.
     *
     * ⚠️ THE HOST OWNS THE TRANSPORT AND THE CALLER OWNS THE LIMITS. Nothing
     * here checks a size or a type: an over-large or unsupported file comes
     * back from the provider as `invalid`, indistinguishable from a malformed
     * request, so the surface must refuse it BEFORE spending. See
     * {@see \App\Services\Ai\ClaudeClient::completeWithAttachments()}.
     *
     * ⚠️ AND A FILENAME IS ATTACKER-CONTROLLED TEXT. It is a label the
     * provider is told to read as a label; it is never an instruction. The
     * control is the reviewer who approves what comes back, not this seam.
     *
     * @param string $system    System prompt.
     * @param string $userText  The instruction accompanying the files.
     * @param array<int, array{contents: string, media_type: string, name?: string}> $files
     *                          RAW bytes per file; the host does the encoding.
     * @param int    $maxTokens Output ceiling.
     * @param string $surface   Which feature is asking, for the usage log.
     * @param int    $userId    Who asked, for the usage log.
     * @return array{text: string, error: string|null}
     */
    public function completeWithFiles(
        string $system,
        string $userText,
        array $files,
        int $maxTokens,
        string $surface,
        int $userId,
    ): array;

    /**
     * What this module has spent so far this month, in USD.
     *
     * ⚠️ THIS MODULE'S SHARE, NOT THE INSTANCE'S. The settings tab reports what
     * Tasks has spent; the CAP it is measured against is the instance's, shared
     * with every other module. That asymmetry is deliberate and predates the
     * seam — the reader is told what their own module cost, and stopped by what
     * everybody's did.
     *
     * @return float
     */
    public function spendThisMonthUsd(): float;
}
