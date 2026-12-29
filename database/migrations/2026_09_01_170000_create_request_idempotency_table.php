<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * One row per write a client may send more than once.
 *
 * ⚠️ THIS TABLE WAS LOST IN THE PORT, AND ITS ABSENCE IS SILENT BY DESIGN.
 * {@see \App\Http\Middleware\IdempotentWrite} treats any database failure that
 * is not a duplicate key as "let the write through" — an idempotency guard that
 * turns into an outage is worse than a duplicate. So with no table the
 * middleware degrades to nothing at all, every route carrying it answers
 * normally, and the only visible symptom is the one nobody is watching for:
 * a replayed write executing twice. Measured 2026-09-01 — the middleware's own
 * suite ran the work twice and reported 200.
 *
 * ⚠️ WHY IT EXISTS. The offline outbox holds writes that never left the machine
 * and replays them when the network comes back. Two things make a replay arrive
 * twice however careful the client is, and neither is fixable in the browser:
 *
 *   - **A reply that is lost is indistinguishable from a request that was.** A
 *     replay whose response dies on the way back is retried, and the server has
 *     already done the work.
 *   - **Two tabs.** The queue is shared through localStorage, whose
 *     read-modify-write is not atomic, so the lease that stops both draining is
 *     a lease and not a lock. It narrows the window; it cannot close it.
 *
 * The case with teeth is completing a REPEATING task: each completion spawns a
 * successor, so a duplicate grows a row nobody added.
 *
 * ⚠️ `key` IS THE PRIMARY KEY RATHER THAN AN AUTO-INCREMENT WITH A UNIQUE INDEX
 * ON IT. The only access path is "have I seen this key", and the claim that
 * makes the whole mechanism work is an INSERT that must FAIL on a duplicate — a
 * surrogate id would make that insert always succeed and leave a race with
 * extra steps.
 *
 * ⚠️ NO `tenant_id`, AND THAT IS A CORRECTNESS DECISION RATHER THAN AN
 * OMISSION. It is recorded in {@see \App\Support\Tenancy\Rls::UNPROTECTED} with
 * the argument; the short version is that row-level security filters SELECT,
 * so a replay arriving after the reader switched workspace would fail to
 * claim the key (the index is global) AND fail to read the stored answer
 * (the policy is not) — a 425 for ever, on a queue that drains in order.
 */
return new class extends Migration
{
    /**
     * Run the migrations.
     *
     * @return void
     */
    public function up(): void
    {
        if (Schema::hasTable('request_idempotency')) {
            return;
        }

        Schema::create('request_idempotency', function (Blueprint $table): void {
            // Client-generated, bounded and validated by the middleware before
            // it ever reaches here; 64 is room for a UUID or a 32-byte hex.
            //
            // ⚠️ COLLATE "C" — BYTE ORDER, NAMED RATHER THAN INHERITED. On
            // Postgres this is belt and braces rather than the correctness
            // fix it was on MySQL: every collation initdb produces is
            // DETERMINISTIC, and under a deterministic collation two strings
            // that are not byte-identical are never equal, so `aB…` and `Ab…`
            // cannot collide into one claim the way they would under
            // utf8mb4_unicode_ci. What naming "C" buys is that the guarantee
            // stops depending on the cluster's LC_COLLATE and on nobody ever
            // pointing this column at an ICU collation created
            // `deterministic = false`, where they WOULD be one key and the
            // second caller would be handed the first one's answer.
            $table->string('key', 64)->collation('C')->primary();

            // ⚠️ THE PERSON, NOT THE WORKSPACE. A key belongs to whoever
            // minted it; the middleware refuses one presented by anybody else
            // rather than answering it, because handing back a stored response
            // would tell one person what happened to another's write.
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();

            // What was replayed, kept so a stored answer can be sanity-checked
            // against the request asking for it — a key reused against another
            // endpoint is a client bug, and answering it from here would hide
            // it.
            $table->string('method', 10);
            $table->string('path', 255);

            // ⚠️ NULL MEANS IN FLIGHT. The row is inserted BEFORE the request
            // runs, which is what makes the claim atomic; a second arrival that
            // finds a null status knows the first is still working and is told
            // to come back rather than being given an answer nobody has yet.
            //
            // `smallint` because Postgres has no unsigned integers, and an HTTP
            // status is three digits either way.
            $table->smallInteger('status')->nullable();
            $table->text('response')->nullable();

            // ⚠️ timestamptz, per the schema rules — the product spans time
            // zones by definition, and the pruner's window is a correctness
            // setting rather than a disk one.
            $table->timestampTz('created_at')->useCurrent();
            $table->timestampTz('completed_at')->nullable();

            // For the pruner, which deletes by age and nothing else.
            $table->index('created_at', 'request_idempotency_created_at_index');
        });
    }

    /**
     * Reverse the migrations.
     *
     * @return void
     */
    public function down(): void
    {
        Schema::dropIfExists('request_idempotency');
    }
};
