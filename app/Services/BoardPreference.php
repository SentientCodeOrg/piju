<?php

namespace App\Services;

/**
 * What a board card says besides its title.
 *
 * The board's half of {@see DetailPreference}, which holds everything about
 * how a row of this shape is read, cached and written. What is here is what a
 * CARD answers differently from a chip.
 *
 * ⚠️ THE FALLBACK IS EVERYTHING, and the calendar's is nothing. A chip on a
 * calendar had a title and had to be asked for more; a card has always drawn
 * all four facts, so a reader who never opens this control must keep seeing the
 * board they had yesterday. The default is only ever what somebody who has
 * chosen NOTHING gets — an admin who turns every switch off has a row with an
 * empty list, which is an answer and not a gap.
 *
 * ⚠️ ITS OWN TABLE, and not a second column on the calendar's row. A card is
 * three times the width of a chip, so "labels on a chip" and "labels on a card"
 * are two answers somebody can reasonably give differently.
 *
 * ⚠️ NO `mode`. The calendar's row carries which window is on screen; a board
 * has one window and nothing to remember about it.
 *
 * @package App\Services
 */
class BoardPreference extends DetailPreference
{
    protected const KIND = 'board';

    /**
     * What a card can say besides its title.
     *
     * ⚠️ NOT EVERY FACT A CARD DRAWS. Whether it repeats, how many of its
     * sub-tasks are done and which board it came off are drawn unconditionally
     * — the first two because they are about the work rather than about how it
     * is filed, and the third because on a page spanning boards it is the first
     * thing a reader needs from a card that is not their own. A switch for a
     * fact that is always on is a switch that changes nothing.
     *
     * ⚠️ `fields` IS NOT CALLED `status`, though Status is what nearly every
     * board will put there. The card draws a chip for EVERY custom field whose
     * answer carries a colour — a board that colours a "Stage" gets one too —
     * and a switch labelled Status that also hid Stage would be a control
     * lying about what it does.
     *
     * ⚠️ AND IT IS ON BY DEFAULT for anybody who has never opened this control,
     * because FALLBACK_DETAILS is the whole catalogue. A reader who HAS chosen
     * has a stored row without it and will not see the chips until they tick
     * it — {@see canonical()}, which intersects the catalogue with what was
     * stored. That is the price of a stored answer being an answer.
     *
     * @var string[]
     */
    public const DETAILS = ['due', 'assignee', 'labels', 'priority', 'fields'];

    /**
     * What a single board offers.
     *
     * ⚠️ DECLARED HERE, beside the catalogue, rather than as a literal in each
     * controller — the same rule {@see CalendarPreference} follows. A detail
     * added to DETAILS and drawn by the card but left out of both of these is
     * storable through the endpoint and offered by nothing.
     *
     * @var string[]
     */
    public const DETAILS_ON_A_BOARD = ['due', 'assignee', 'labels', 'priority', 'fields'];

    /**
     * What the cross-space board offers.
     *
     * No assignee: My tasks draws the reader's own work and work put on their
     * plate, so the answer is their own name on every card that has one — and a
     * control whose answer can only ever be one thing looks broken. The same
     * cut {@see CalendarPreference::DETAILS_ACROSS_SPACES} makes, for the same
     * reason.
     *
     * @var string[]
     */
    public const DETAILS_ACROSS_SPACES = ['due', 'labels', 'priority', 'fields'];

    /**
     * The card as it has always been drawn.
     *
     * @var string[]
     */
    public const FALLBACK_DETAILS = self::DETAILS;

    /**
     * What this admin's cards should say.
     *
     * @param int $adminId
     * @param int $tenantId The workspace of the board on screen; 0 on a page
     *        spanning workspaces, which skips the workspace default.
     * @return array{details: string[]}
     */
    public function resolve(int $adminId, int $tenantId = 0): array
    {
        $stored = $this->row($adminId) ?? $this->workspaceRow($tenantId) ?? $this->row(self::EVERYBODY);

        return ['details' => $stored['details'] ?? self::FALLBACK_DETAILS];
    }

    /**
     * Remember one admin's own choice.
     *
     * @param int $adminId
     * @param string[] $details
     * @return void
     */
    public function remember(int $adminId, array $details): void
    {
        if ($adminId <= 0) {
            return;
        }

        $this->write($adminId, $this->columnsWritten($details));
    }

    /**
     * Set the product-wide row. No route calls it any more — see
     * {@see rememberForWorkspace()} — but the row is still read.
     *
     * @param string[] $details
     * @return void
     */
    public function rememberForEveryone(array $details): void
    {
        $this->write(self::EVERYBODY, $this->columnsWritten($details));
    }

    /**
     * Set what everybody in one workspace who has not chosen sees on a card.
     *
     * ⚠️ WORKSPACE ADMIN ONLY, checked by the endpoint rather than here — a
     * mistake is invisible: it changes a screen for people who never opened
     * this control.
     *
     * @param int $tenantId
     * @param string[] $details
     * @return void
     */
    public function rememberForWorkspace(int $tenantId, array $details): void
    {
        $this->writeForWorkspace($tenantId, $this->columnsWritten($details));
    }

    /**
     * @return string
     */
    protected function table(): string
    {
        return 'board_preferences';
    }

    /**
     * @return string[]
     */
    protected function columnsRead(): array
    {
        return ['details'];
    }

    /**
     * @param object $row
     * @return array{details: string[]}
     */
    protected function hydrate(object $row): array
    {
        return ['details' => self::canonical($row->details)];
    }

    /**
     * The row body for one answer: the details, and no more — a board has no
     * window to remember.
     *
     * @param string[] $details
     * @return array{details: string}
     */
    private function columnsWritten(array $details): array
    {
        return ['details' => implode(',', self::canonical($details))];
    }

    /**
     * @return array{details: string[]}
     */
    protected function fallback(): array
    {
        return ['details' => self::FALLBACK_DETAILS];
    }
}
