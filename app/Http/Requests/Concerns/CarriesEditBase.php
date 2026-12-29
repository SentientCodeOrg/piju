<?php

namespace App\Http\Requests\Concerns;

/**
 * An edit that says what it was based on.
 *
 * Phase 4 of `dev-docs/proposals/2026-08-31-tasks-full-offline-plan.md`. A
 * request carrying this trait accepts an optional `base` map — field name to
 * the value the client last SAW — beside the fields it is writing:
 *
 *     { "title": "Draft the report", "priority": "high",
 *       "base": { "title": "Draft the report" } }
 *
 * ⚠️ OPTIONAL, AND THE DEFAULT IS TODAY'S BEHAVIOUR TO THE BYTE. `sometimes`
 * rather than `nullable` is the load-bearing word: every caller written before
 * this phase — the drawer, the inline list editors, curl, every test — sends no
 * `base` at all, and each of them must keep working unchanged. The same bargain
 * `App\Http\Middleware\IdempotentWrite` makes: no header, no behaviour.
 *
 * ⚠️ A BASE VALUE IS A STRING OR NULL ON THE WIRE, AND THAT IS A CONTRACT WITH
 * A CLIENT NOBODY CAN REDEPLOY. Two native renderers are coming (Phase 5–6) and
 * an app-store build can be six months stale, so the shape has to be the dumb
 * one: text, or the absence of a value. {@see normaliseBase()} coerces the
 * scalars a JSON client naturally sends — a number for `duration_minutes`, a
 * boolean for `repeats_with_parent` — into that space BEFORE validation, so
 * being typed costs nobody a 422; anything that is not a scalar is left alone
 * and refused loudly by the `string` rule rather than silently ignored.
 *
 * ⚠️ NULL IS A CLAIM AND ABSENCE IS NOT. `base: {"due_date": null}` says "I last
 * saw no deadline" and is checked like any other value; a `base` with no
 * `due_date` key says "I am not claiming to know", and that field is written
 * with no check at all. {@see \App\Services\EditBase} is where the two
 * part company, and it is why nothing here or there uses `isset()`.
 *
 * @package App\Http\Requests\Concerns
 */
trait CarriesEditBase
{
    /**
     * The most fields one edit may claim to have seen.
     *
     * A sanity bound rather than a product rule, in the shape `label_ids` uses:
     * the largest writable set on any endpoint here is a dozen columns, and an
     * unbounded map is an unbounded loop over hostile keys.
     */
    public const MAX_BASE_FIELDS = 32;

    /**
     * The rules a request merges into its own to accept a base.
     *
     * @return array<string, mixed>
     */
    protected function baseRules(): array
    {
        return [
            // `sometimes` and not `nullable`: an absent key must mean "no
            // check", which is what every caller written before this phase
            // sends and what keeps them all working unchanged.
            'base' => ['sometimes', 'array', 'max:' . self::MAX_BASE_FIELDS],
            // ⚠️ REFUSED RATHER THAN DROPPED when it is not text. A base the
            // server quietly ignored would let a client believe it was
            // protected against a concurrent edit while the check was never
            // run — the worst of the three outcomes, because it is silent.
            'base.*' => ['nullable', 'string'],
            // A save made after leaving a live room while disconnected: the
            // description conflicts unless it already says this (TaskService::splitOnBase()).
            'fork' => ['sometimes', 'boolean'],
        ];
    }

    /**
     * Bring the scalars a JSON client sends into the wire's string space.
     *
     * Called from the request's own `prepareForValidation()` — a trait cannot
     * contribute to a hook a class may already define, and `TaskRequest` does.
     *
     * ⚠️ NON-SCALARS ARE LEFT EXACTLY AS THEY CAME so the `string` rule can
     * refuse them. Coercing an array here with `(string)` would be a PHP notice
     * and a base of `"Array"`, which compares equal to nothing and would read
     * as a conflict on a field nobody touched.
     *
     * @return void
     */
    protected function normaliseBase(): void
    {
        if (!$this->has('base')) {
            return;
        }

        $raw = $this->input('base');

        if (!is_array($raw)) {
            return;
        }

        $clean = [];

        foreach ($raw as $field => $value) {
            if (is_bool($value)) {
                // The same one-character spelling sqlite, MySQL and a checkbox
                // all agree on — see EditBase::normalise().
                $clean[$field] = $value ? '1' : '0';

                continue;
            }

            $clean[$field] = is_int($value) || is_float($value) ? (string) $value : $value;
        }

        $this->merge(['base' => $clean]);
    }

    /**
     * What the client says it last saw, per field.
     *
     * ⚠️ AN UNKNOWN FIELD NAME IS NOT REFUSED HERE. Which fields an endpoint
     * writes is the service's fact, not this request's, and a list duplicated
     * here would start refusing the day a column is added. The service
     * intersects against what it actually writes, so a base entry naming
     * anything else is ignored rather than raising a conflict about a value
     * nothing was going to store.
     *
     * @return array<string, mixed>
     */
    public function baseValues(): array
    {
        $base = $this->validated('base');

        return is_array($base) ? $base : [];
    }

    /**
     * The validated payload with the base map taken back out of it.
     *
     * `base` is metadata ABOUT the edit and never a field of it; letting it
     * reach a service that fills from the payload would be one `$fillable`
     * entry away from a column called `base`.
     *
     * @return array<string, mixed>
     */
    public function edits(): array
    {
        return array_diff_key($this->validated(), array_flip(['base', 'fork']));
    }
}
