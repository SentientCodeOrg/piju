<?php

namespace App\Http\Concerns;

use Illuminate\Http\Request;

/**
 * Reading a request input that the caller can make non-scalar.
 *
 * `?token=x` and `?token[]=x` are both valid query strings, and PHP parses the
 * second one into an ARRAY. Every consumer here expects a scalar, and each of
 * the three ways it consumes one turns an array into an uncaught error rather
 * than into "no such value":
 *
 *  - a bound query parameter — the driver cannot bind an array;
 *  - a `string`-typed parameter — TypeError;
 *  - `(string) $value` — "Array to string conversion" is only a *warning*, but
 *    Laravel's error handler promotes warnings to ErrorException, so it is a
 *    500 too. That third shape is the one that reads as harmless. It is not.
 *
 * The value degrades to the caller's default, because the code downstream of
 * every call site already has a path for "not found" / "no such slug" and that
 * is exactly what an unusable value should take.
 *
 * Deliberately a helper and NOT a middleware that flattens all input: several
 * endpoints legitimately receive arrays — `columns[]` on the column-settings
 * endpoints, `ids[]` on the bulk acts — and a blanket rule would break them.
 */
trait ReadsScalarRequestInput
{
    /**
     * An input from the query string or the body, as a string.
     *
     * @param Request $request
     * @param string  $key
     * @param string  $default Returned when the value is absent or not scalar.
     * @return string
     */
    protected function scalarInput(Request $request, string $key, string $default = ''): string
    {
        return $this->scalarValue($request->input($key), $default);
    }

    /**
     * An input from the query string only, as a string.
     *
     * Separate from scalarInput() so that a handler which deliberately refuses
     * to read a value out of the body — because the link it serves is a GET and
     * accepting a POST field would widen it — keeps saying so.
     *
     * @param Request $request
     * @param string  $key
     * @param string  $default Returned when the value is absent or not scalar.
     * @return string
     */
    protected function scalarQuery(Request $request, string $key, string $default = ''): string
    {
        return $this->scalarValue($request->query($key), $default);
    }

    /**
     * The scalar rule itself: strings and numbers pass, everything else is the
     * default.
     *
     * Arrays are the reachable case from a query string. JSON bodies can also
     * carry null, booleans and objects, and none of those is a token, a slug or
     * a search term either.
     *
     * @param mixed  $value
     * @param string $default
     * @return string
     */
    protected function scalarValue(mixed $value, string $default = ''): string
    {
        if (is_string($value)) {
            return $value;
        }

        if (is_int($value) || is_float($value)) {
            return (string) $value;
        }

        return $default;
    }

    /**
     * A request value as an int, or the default when it cannot be one.
     *
     * `(int) $array` is 1. Silently, with no diagnostic of any kind — unlike
     * the string cast, which at least raises a warning. So `?id[]=x` does not
     * mean "no id", it means `id=1`, and every guard written as `if (!$id)`
     * waves it through.
     *
     * Never a 500 and never an escalation: anyone who can send `?id[]=x` can
     * send `?id=1`, and RLS answers the second one exactly as it answers the
     * first. What it is, is a malformed request being silently read as a
     * specific valid one. 0 is the honest answer, and it is what the callers
     * already treat as "absent" — the same shape as '' for the string rule.
     *
     * Takes the value rather than the key, so the call site keeps its own read:
     * input(), query(), get() and post() are not interchangeable, and several
     * of these defaults are expressions that must still apply when the value is
     * merely absent.
     *
     * @param mixed $value
     * @param int   $default
     * @return int
     */
    protected function intValue(mixed $value, int $default = 0): int
    {
        return is_scalar($value) ? (int) $value : $default;
    }

    /**
     * The same, for the handful of amounts that are cast to float.
     *
     * `(float) $array` is 1.0, and an amount of 1.0 standing in for a value
     * nobody sent is worse than nothing: the callers here refuse a zero amount.
     *
     * @param mixed $value
     * @param float $default
     * @return float
     */
    protected function floatValue(mixed $value, float $default = 0.0): float
    {
        return is_scalar($value) ? (float) $value : $default;
    }
}
