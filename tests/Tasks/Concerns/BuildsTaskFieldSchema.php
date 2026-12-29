<?php

namespace Tests\Tasks\Concerns;

/**
 * A no-op, for the same reason as {@see \Tests\Concerns\BuildsTaskSchema}:
 * there is one baseline migration and the fixtures no longer build schema.
 *
 * Kept rather than deleted so the four test classes declaring it need no edit
 * in the move's diff.
 */
trait BuildsTaskFieldSchema
{
    /** @var array<int,string> */
    protected const FIELD_MIGRATIONS = [];

    protected function buildFieldSchema(): void
    {
        // The baseline migration already did.
    }
}
