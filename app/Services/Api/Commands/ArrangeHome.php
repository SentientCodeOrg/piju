<?php

namespace App\Services\Api\Commands;

use App\Http\Requests\HomeCardsRequest;
use App\Services\Api\TaskCommand;
use App\Services\HomeScreen;
use App\Services\HomeSpaceCards;

/**
 * `home.arrange` — store how this reader has arranged the front page's cards.
 *
 * ⚠️ STATE, NOT A TOGGLE, LIKE {@see PinSpace} — the whole arrangement, every
 * time, because a partial update could not say where a card that is not
 * mentioned belongs. {@see \App\Services\HomeCardPreference::remember()}'s own
 * docblock states the rule from the write's side; `handle()` here changes
 * nothing about it.
 *
 * ⚠️ NOT A TASK-SHAPED ACCESS MODEL, LIKE THE `block.*` COMMANDS BESIDE
 * {@see PinSpace} IN THE REGISTRY. `home_preferences` and `home_space_cards`
 * are Category D in {@see \App\Support\Tenancy\Rls}'s table — personal,
 * `user_id`-scoped, never RLS-protected — so there is no board, no role and
 * no `visibleTo()` for an arrangement. `handle()` below never calls
 * {@see TaskCommand::task()} or {@see TaskCommand::space()}, and never moves
 * the active tenant with {@see \App\Support\Tenancy\TenantContext::actIn()};
 * the actor's own id is the whole of what this write is scoped by.
 *
 * ⚠️ VALIDATED BY {@see HomeCardsRequest::stackRules()}, THE SAME RULES THE
 * WEB'S OWN `POST /preferences/home` USES — one shape, asked for over two
 * transports, following {@see \App\Services\HomeScreen::arrange()}'s own
 * argument for why the two writes are one method now rather than two.
 *
 * ⚠️ AND IT ANSWERS `arranged`, READ BACK RATHER THAN ECHOED — the same
 * reason {@see PinSpace} reads `pinned` back off the service instead of the
 * argument: `remember()` refuses a payload that encodes to nothing, and a
 * caller that trusted its own payload would learn nothing from a command
 * that quietly did not save it.
 *
 * @package App\Services\Api\Commands
 */
final class ArrangeHome extends TaskCommand
{
    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return HomeCardsRequest::stackRules();
    }

    /**
     * @param array<string, mixed> $args
     * @param int $actorId
     * @return array<string, mixed>
     */
    public function handle(array $args, int $actorId): array
    {
        // Same reconstruction as the web's own `HomeCardsRequest::stacks()`,
        // and for the same reason — see {@see HomeCardsRequest::normalized()}.
        $stacks = HomeCardsRequest::normalized((array) $args['stacks']);

        return ['arranged' => HomeScreen::arrange($actorId, self::spaceMarksAsStored($actorId, $stacks))];
    }

    /**
     * The posted stacks, with every space card's mark put back to what is
     * stored — the desktop places a `spaceN` but never decides whether it shows.
     *
     * ⚠️ A SPACE CARD'S NAME IS A SLOT, AND SLOTS ARE REUSED. {@see
     * HomeSpaceCards::drop()} deletes the row and {@see HomeSpaceCards::add()}
     * puts the next board back into the lowest free slot — the one the removal
     * left — so `space2` names one board on Monday and another on Tuesday. A
     * queued save holding Monday's `-space2`, drained on Tuesday, would hide
     * Tuesday's board and delete its row; one holding Monday's bare `space2`
     * after the web removed it would lift the mark, and with no other mark left
     * `$settled` goes false and the default cards come back. Nothing in
     * `{stacks}` says which board the sender meant, so the server cannot tell a
     * stale mark from a fresh one.
     *
     * ⚠️ SO THIS TRANSPORT GETS NO SAY, AND LOSES NOTHING BY IT. The desktop
     * never draws a space card ({@see \App\Services\HomeScreen}'s `place`
     * kind; dev-docs/2026-09-22-desktop-home-layout.md: "Adding a space card
     * stays web-only"), so it cannot hide, restore or add one: any mark it
     * sends is an echo of a pull, fresh or stale. Its ORDER is still honoured.
     *
     * ⚠️ NOT "NEVER REUSE A SLOT STILL NAMED IN THE ARRANGEMENT". The marks
     * never expire — {@see HomeScreen::spaceCardNames()} redeclares them on
     * every save so the place survives — and there are only
     * {@see HomeSpaceCards::LIMIT} names: a reader with three cards who takes
     * one off to re-point it would have no slot left to add into, ever.
     *
     * ⚠️ THE WEB'S OWN `POST /preferences/home` IS NOT PINNED — it is the one
     * surface that removes a space card, and it does so by posting the mark. A
     * stale web tab can still drop a card another tab added; closing that needs
     * the client to name the board it hid, which is a wire change.
     *
     * @param int $actorId
     * @param array<int, array<int, string>> $stacks
     * @return array<int, array<int, string>>
     */
    private static function spaceMarksAsStored(int $actorId, array $stacks): array
    {
        $hidden = array_flip(HomeScreen::removedSpaceCardNames($actorId));

        foreach ($stacks as $i => $names) {
            foreach ($names as $j => $name) {
                $card = ltrim((string) $name, '-');

                if (HomeSpaceCards::slotOf($card) !== null) {
                    $stacks[$i][$j] = isset($hidden[$card]) ? '-' . $card : $card;
                }
            }
        }

        return $stacks;
    }
}
