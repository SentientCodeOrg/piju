<?php

use App\Support\Tenancy\Rls;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * The task schema, authored rather than migrated.
 *
 * 52 tables, from the 54 live in Sentient OS at `92971c669` — `teams` and
 * `team_members` are not here because the scaffold's tenancy migration already
 * created them: this product's roster IS its team, so they merge rather
 * than arriving twice.
 *
 * ⚠️ THIS IS NOT A PORT OF THE 103 MIGRATIONS. They do not travel. This is one
 * baseline written with the names and types the product wants, and the data
 * arrives through an export mapped onto it. No `RENAME TABLE` is ever executed.
 *
 * What changed on the way across, and why:
 *
 *  - **`task_` prefix dropped.** The whole application is the task app.
 *    `task_events` became `activity`, NOT `events` — event would also mean a
 *    domain event and a calendar event. `task_notifications` became `alerts`,
 *    because Laravel reserves `notifications`.
 *  - **`bigint` identity keys.** The signed `int` habit broke Sentient OS's
 *    production deploys three times.
 *  - **`timestamptz`, never naive.** A multi-tenant product spans zones.
 *  - **`jsonb`, not `json`.**
 *  - **`rank` is NOT NULL DEFAULT `''`, and the default is half the fix.**
 *    Postgres sorts NULL *last* ascending where MySQL and SQLite sort it first,
 *    and the ordering code documents relying on first — so a nullable `rank`
 *    would move every unranked row from the top of a board to the bottom.
 *
 *    NOT NULL alone is not enough: the ordering work is mid-transition and not
 *    every insert writes a rank yet. An empty string is what makes both true at
 *    once — it cannot be NULL, and it sorts FIRST ascending exactly where NULL
 *    used to on MySQL, so an unranked row keeps its old position and ties fall
 *    through to `position` as they always did.
 *  - **`visibility` says `tenant`, not `module`.** There is no module gate here;
 *    the whole application is the module. Production uses only `private` and
 *    `team`, so nothing is stranded.
 *  - **`client_token` uniques stay GLOBAL.** Never `(tenant_id, client_token)`:
 *    the active tenant is exactly what changed while an offline write sat in
 *    the queue, so tenant-scoping turns an idempotent replay into a double
 *    write. Unique constraints ignore row-level security, so the global index
 *    still catches a replay from an organisation the original is invisible in.
 *  - **The Projects link is vestigial, and kept for one release only.**
 *    `spaces.project_id` and `tasks.project_activity_id` survive as nullable
 *    columns pointing at nothing: measured 0 rows on all three Sentient OS
 *    instances, and this product has no Projects module.
 *
 *    They are here because removing them means removing 48 references across
 *    14 files, and doing that BEFORE a single test passes is removing them
 *    blind. Get the suite green, then delete the field with the suite watching
 *    — which is the whole reason the tests were brought across.
 *  - **Categories C and D carry no `tenant_id` and get no policy.** Your week,
 *    your Google account, your running timer and your home are yours across
 *    every organisation. Category D additionally points *into* an organisation
 *    and does so with a SOFT reference — no foreign key — swept in the service.
 */
return new class extends Migration
{
    public function up(): void
    {
        // C — was `task_activity_reads`
        Schema::create('activity_reads', function (Blueprint $t) {
            $t->id();
            $t->bigInteger('user_id');
            $t->timestampTz('last_seen_at')->nullable();
            $t->timestampTz('updated_at')->nullable();
            $t->unique(['user_id'], 'uq_activity_read_user');
        });

        // A — was `task_attachments`
        Schema::create('attachments', function (Blueprint $t) {
            $t->id();
            $t->foreignId('tenant_id')->constrained()->cascadeOnDelete();
            $t->bigInteger('task_id');
            $t->bigInteger('comment_id')->nullable();
            $t->string('filename', 255);
            $t->string('original_name', 255);
            $t->string('mime_type', 127)->nullable();
            $t->bigInteger('size_bytes');
            $t->string('storage_path', 500);
            $t->char('sha256', 64)->nullable();
            $t->bigInteger('uploaded_by')->nullable();
            $t->timestampTz('created_at')->nullable();
            $t->index(['comment_id'], 'idx_attachments_comment');
            $t->index(['task_id'], 'idx_attachments_task');
            $t->index(['uploaded_by'], 'idx_attachments_uploader');
        });

        // C — was `task_board_preferences`
        Schema::create('board_preferences', function (Blueprint $t) {
            $t->id();
            $t->bigInteger('user_id')->default(0);
            $t->string('details', 191)->default('');
            $t->timestampTz('updated_at')->nullable();
            $t->unique(['user_id'], 'uq_board_pref');
        });

        // D — was `task_calendar_feeds`
        Schema::create('calendar_feeds', function (Blueprint $t) {
            $t->id();
            $t->bigInteger('user_id');
            $t->char('token', 64);
            $t->string('kind', 20);
            $t->string('scope', 20)->nullable();
            $t->bigInteger('space_id')->nullable();
            $t->string('name', 120);
            $t->boolean('include_completed')->default(false);
            $t->boolean('include_time_blocks')->default(false);
            $t->timestampTz('last_used_at')->nullable();
            $t->timestampTz('created_at')->nullable();
            $t->timestampTz('updated_at')->nullable();
            $t->index(['space_id'], 'fk_calendar_feed_space');
            $t->index(['user_id'], 'idx_calendar_feed_user');
            $t->unique(['token'], 'uq_calendar_feed_token');
        });

        // C — was `task_calendar_preferences`
        Schema::create('calendar_preferences', function (Blueprint $t) {
            $t->id();
            $t->bigInteger('user_id')->default(0);
            $t->string('mode', 10)->default('month');
            $t->smallInteger('span')->nullable();
            $t->string('details', 191)->default('');
            $t->timestampTz('updated_at')->nullable();
            $t->unique(['user_id'], 'uq_calendar_pref');
        });

        // C — was `task_calendar_subscriptions`
        Schema::create('calendar_subscriptions', function (Blueprint $t) {
            $t->id();
            $t->bigInteger('user_id');
            $t->string('name', 120);
            $t->text('url');
            $t->string('color', 7)->nullable();
            $t->boolean('is_shown')->default(true);
            $t->string('etag', 255)->nullable();
            $t->string('last_modified', 255)->nullable();
            $t->timestampTz('last_synced_at')->nullable();
            $t->string('last_error', 255)->nullable();
            $t->timestampTz('last_error_at')->nullable();
            $t->timestampTz('created_at')->nullable();
            $t->timestampTz('updated_at')->nullable();
            $t->index(['user_id'], 'idx_calendar_subscription_user');
        });

        // B — was `task_column_preferences`
        Schema::create('column_preferences', function (Blueprint $t) {
            $t->id();
            $t->foreignId('tenant_id')->constrained()->cascadeOnDelete();
            $t->bigInteger('user_id');
            $t->bigInteger('space_id')->default(0);
            $t->text('columns');
            $t->timestampTz('updated_at')->nullable();
            $t->index(['space_id'], 'idx_col_pref_space');
            $t->unique(['user_id', 'space_id'], 'uq_col_pref');
        });

        // B — was `task_comment_reactions`
        Schema::create('comment_reactions', function (Blueprint $t) {
            $t->id();
            $t->foreignId('tenant_id')->constrained()->cascadeOnDelete();
            $t->bigInteger('comment_id');
            $t->bigInteger('user_id');
            $t->string('emoji', 32);
            $t->timestampTz('created_at')->nullable();
            $t->index(['user_id'], 'fk_comment_reactions_user');
            $t->index(['comment_id'], 'idx_comment_reactions_comment');
            $t->unique(['comment_id', 'user_id', 'emoji'], 'uq_comment_reaction');
        });

        // A — was `task_comments`
        Schema::create('comments', function (Blueprint $t) {
            $t->id();
            $t->foreignId('tenant_id')->constrained()->cascadeOnDelete();
            $t->bigInteger('task_id');
            $t->bigInteger('user_id')->nullable();
            $t->string('client_token', 64)->nullable();
            $t->text('body');
            $t->timestampTz('created_at')->nullable();
            $t->timestampTz('edited_at')->nullable();
            $t->timestampTz('pinned_at')->nullable();
            $t->bigInteger('pinned_by')->nullable();
            $t->timestampTz('deleted_at')->nullable();
            $t->index(['pinned_by'], 'fk_comments_pinned_by');
            $t->index(['user_id'], 'idx_comments_user');
            $t->index(['task_id', 'pinned_at'], 'idx_comments_pinned');
            $t->index(['task_id', 'created_at'], 'idx_comments_task');
            $t->unique(['client_token'], 'uq_comments_client_token');
        });

        // C — was `task_compose_preferences`
        Schema::create('compose_preferences', function (Blueprint $t) {
            $t->id();
            $t->bigInteger('user_id');
            $t->string('default_priority', 20)->nullable();
            $t->string('default_due', 20)->nullable();
            $t->timestampTz('updated_at')->nullable();
            $t->bigInteger('default_duration_minutes')->nullable();
            $t->smallInteger('work_starts_minute')->nullable();
            $t->smallInteger('work_ends_minute')->nullable();
            $t->unique(['user_id'], 'uq_compose_pref');
        });

        // C — was `task_day_closes`
        Schema::create('day_closes', function (Blueprint $t) {
            $t->id();
            $t->bigInteger('user_id');
            $t->date('day');
            $t->text('note')->nullable();
            $t->timestampTz('closed_at');
            $t->unique(['user_id', 'day'], 'uq_day_closes_user_day');
        });

        // A — was `task_dependencies`
        Schema::create('dependencies', function (Blueprint $t) {
            $t->id();
            $t->foreignId('tenant_id')->constrained()->cascadeOnDelete();
            $t->bigInteger('blocker_task_id');
            $t->bigInteger('blocked_task_id');
            $t->string('client_token', 64)->nullable();
            $t->bigInteger('created_by')->nullable();
            $t->timestampTz('created_at')->nullable();
            $t->index(['blocked_task_id'], 'idx_dependency_blocked');
            $t->index(['blocker_task_id'], 'idx_dependency_blocker');
            $t->unique(['client_token'], 'uq_dependencies_client_token');
            $t->unique(['blocker_task_id', 'blocked_task_id'], 'uq_dependency');
        });

        // C — was `task_digest_log`
        Schema::create('digest_log', function (Blueprint $t) {
            $t->id();
            $t->bigInteger('user_id');
            $t->date('digest_date');
            $t->bigInteger('item_count')->default(0);
            $t->timestampTz('sent_at')->useCurrent();
            $t->index(['digest_date'], 'idx_tdl_digest_date');
            $t->unique(['user_id', 'digest_date'], 'uq_tdl_user_date');
        });

        // A — was `task_events`
        Schema::create('activity', function (Blueprint $t) {
            $t->id();
            $t->foreignId('tenant_id')->constrained()->cascadeOnDelete();
            $t->bigInteger('task_id')->nullable();
            $t->bigInteger('user_id')->nullable();
            $t->string('event_type', 40);
            $t->jsonb('payload')->nullable();
            $t->timestampTz('created_at')->nullable();
            $t->bigInteger('space_id')->nullable();
            $t->index(['user_id'], 'idx_events_user');
            $t->index(['user_id', 'event_type', 'id'], 'idx_events_user_type');
            $t->index(['task_id', 'created_at'], 'idx_events_task');
            $t->index(['event_type'], 'idx_events_type');
            $t->index(['created_at', 'id'], 'idx_events_when');
        });

        // A — was `task_field_definitions`
        Schema::create('field_definitions', function (Blueprint $t) {
            $t->id();
            $t->foreignId('tenant_id')->constrained()->cascadeOnDelete();
            $t->bigInteger('space_id');
            $t->string('name', 60);
            $t->string('client_token', 64)->nullable();
            $t->string('type', 20)->default('text');
            $t->string('template_key', 40)->nullable();
            $t->text('options')->nullable();
            $t->string('rank', 255)->default('');
            $t->bigInteger('created_by')->nullable();
            $t->timestampTz('created_at')->nullable();
            $t->timestampTz('updated_at')->nullable();
            $t->index(['created_by'], 'fk_field_user');
            $t->index(['space_id', 'rank'], 'idx_field_definitions_rank');
            $t->index(['space_id', 'template_key'], 'idx_field_template');
            $t->unique(['client_token'], 'uq_field_definitions_client_token');
        });

        // A — was `task_field_values`
        Schema::create('field_values', function (Blueprint $t) {
            $t->id();
            $t->foreignId('tenant_id')->constrained()->cascadeOnDelete();
            $t->bigInteger('task_id');
            $t->bigInteger('field_id');
            $t->text('value')->nullable();
            $t->bigInteger('updated_by')->nullable();
            $t->timestampTz('updated_at')->nullable();
            $t->index(['updated_by'], 'fk_field_value_user');
            $t->index(['field_id'], 'idx_field_value_field');
            $t->unique(['task_id', 'field_id'], 'uq_field_value');
        });

        // C — was `task_focus_preferences`
        Schema::create('focus_preferences', function (Blueprint $t) {
            $t->id();
            $t->bigInteger('user_id');
            $t->bigInteger('focus_minutes');
            $t->bigInteger('break_minutes');
            $t->boolean('log_time');
            $t->timestampTz('updated_at')->nullable();
            $t->unique(['user_id'], 'uq_focus_pref');
        });

        // B — was `task_followers`
        Schema::create('followers', function (Blueprint $t) {
            $t->id();
            $t->foreignId('tenant_id')->constrained()->cascadeOnDelete();
            $t->bigInteger('task_id');
            $t->bigInteger('user_id');
            $t->timestampTz('created_at')->nullable();
            $t->index(['user_id'], 'idx_followers_user');
            $t->unique(['task_id', 'user_id'], 'uq_follower');
        });

        // C — was `task_goal_preferences`
        Schema::create('goal_preferences', function (Blueprint $t) {
            $t->id();
            $t->bigInteger('user_id');
            $t->bigInteger('daily_goal');
            $t->bigInteger('weekly_goal');
            $t->timestampTz('updated_at')->nullable();
            $t->boolean('goals_off')->default(false);
            $t->bigInteger('grace_days')->default(0);
            $t->unique(['user_id'], 'uq_goal_pref');
        });

        // C — was `task_google_accounts`
        Schema::create('google_accounts', function (Blueprint $t) {
            $t->id();
            $t->bigInteger('user_id');
            $t->string('account_email', 190);
            $t->text('refresh_token')->nullable();
            $t->string('scope', 255)->default('');
            $t->date('sync_window_from')->nullable();
            $t->date('sync_window_to')->nullable();
            $t->timestampTz('last_synced_at')->nullable();
            $t->string('last_error', 255)->nullable();
            $t->timestampTz('last_error_at')->nullable();
            $t->timestampTz('created_at')->nullable();
            $t->timestampTz('updated_at')->nullable();
            $t->unique(['user_id'], 'uq_google_account_user');
        });

        // C — was `task_google_calendars`
        Schema::create('google_calendars', function (Blueprint $t) {
            $t->id();
            $t->bigInteger('account_id');
            $t->string('google_calendar_id', 255);
            $t->string('summary', 255);
            $t->string('color', 7)->nullable();
            $t->boolean('is_primary')->default(false);
            $t->boolean('is_shown')->default(true);
            $t->timestampTz('created_at')->nullable();
            $t->timestampTz('updated_at')->nullable();
            $t->unique(['account_id', 'google_calendar_id'], 'uq_google_calendar');
        });

        // C — was `task_google_events`
        Schema::create('google_events', function (Blueprint $t) {
            $t->id();
            $t->bigInteger('account_id');
            $t->bigInteger('calendar_id');
            $t->string('google_event_id', 255);
            $t->string('title', 255)->default('');
            $t->date('start_date');
            $t->date('end_date');
            $t->time('start_time')->nullable();
            $t->time('end_time')->nullable();
            $t->boolean('all_day')->default(false);
            $t->bigInteger('duration_minutes')->nullable();
            $t->string('html_link', 500)->nullable();
            $t->timestampTz('google_updated_at')->nullable();
            $t->timestampTz('created_at')->nullable();
            $t->timestampTz('updated_at')->nullable();
            $t->index(['account_id', 'start_date'], 'idx_google_event_window');
            $t->unique(['calendar_id', 'google_event_id'], 'uq_google_event');
        });

        // C — was `task_home_preferences`
        Schema::create('home_preferences', function (Blueprint $t) {
            $t->id();
            $t->bigInteger('user_id');
            $t->text('cards');
            $t->text('links')->nullable();
            $t->timestampTz('updated_at')->nullable();
            $t->unique(['user_id'], 'uq_home_pref');
        });

        // D — was `task_home_space_cards`
        Schema::create('home_space_cards', function (Blueprint $t) {
            $t->id();
            $t->bigInteger('user_id');
            $t->bigInteger('space_id');
            $t->bigInteger('slot');
            $t->timestampTz('created_at')->nullable();
            $t->timestampTz('updated_at')->nullable();
            $t->index(['space_id'], 'idx_home_space_cards_space');
            $t->unique(['user_id', 'slot'], 'uq_home_space_card');
        });

        // A — was `task_label_note`
        Schema::create('label_note', function (Blueprint $t) {
            $t->id();
            $t->foreignId('tenant_id')->constrained()->cascadeOnDelete();
            $t->bigInteger('note_id');
            $t->bigInteger('label_id');
            $t->timestampTz('created_at')->nullable();
            $t->index(['label_id'], 'idx_label_note_label');
            $t->unique(['note_id', 'label_id'], 'uq_note_label');
        });

        // A — was `task_label_task`
        Schema::create('label_task', function (Blueprint $t) {
            $t->id();
            $t->foreignId('tenant_id')->constrained()->cascadeOnDelete();
            $t->bigInteger('task_id');
            $t->bigInteger('label_id');
            $t->timestampTz('created_at')->nullable();
            $t->index(['label_id'], 'idx_label_label');
            $t->unique(['task_id', 'label_id'], 'uq_label');
        });

        // A — was `task_labels`
        Schema::create('labels', function (Blueprint $t) {
            $t->id();
            $t->foreignId('tenant_id')->constrained()->cascadeOnDelete();
            $t->bigInteger('space_id')->nullable();
            $t->string('name', 60);
            $t->string('client_token', 64)->nullable();
            $t->string('color', 20)->nullable();
            $t->timestampTz('created_at')->nullable();
            $t->bigInteger('created_by')->nullable();
            $t->index(['created_by'], 'idx_labels_created_by');
            $t->index(['space_id'], 'idx_labels_space');
            $t->unique(['client_token'], 'uq_labels_client_token');
        });

        // D — was `task_mail_messages`
        Schema::create('mail_messages', function (Blueprint $t) {
            $t->id();
            $t->bigInteger('user_id');
            $t->string('message_id', 255);
            $t->bigInteger('task_id')->nullable();
            $t->string('reason', 40)->nullable();
            $t->smallInteger('attempts')->default(0);
            $t->timestampTz('received_at');
            $t->unique(['user_id', 'message_id'], 'uq_mail_messages_user_message');
        });

        // C — was `task_mail_tokens`
        Schema::create('mail_tokens', function (Blueprint $t) {
            $t->id();
            $t->bigInteger('user_id');
            $t->string('token', 64);
            $t->boolean('enabled')->default(true);
            $t->timestampTz('created_at')->nullable();
            $t->timestampTz('updated_at')->nullable();
            $t->unique(['user_id'], 'uq_mail_tokens_user');
            $t->unique(['token'], 'uq_mail_tokens_token');
        });

        // A — was `task_note_folders`
        Schema::create('note_folders', function (Blueprint $t) {
            $t->id();
            $t->foreignId('tenant_id')->constrained()->cascadeOnDelete();
            $t->bigInteger('space_id');
            $t->string('name', 120);
            $t->string('client_token', 64)->nullable();
            $t->bigInteger('created_by')->nullable();
            $t->timestampTz('created_at')->nullable();
            $t->timestampTz('updated_at')->nullable();
            $t->string('rank', 255)->default('');
            $t->index(['space_id', 'rank'], 'idx_note_folders_rank');
            $t->unique(['space_id', 'name'], 'uq_note_folder_name');
            $t->unique(['client_token'], 'uq_note_folders_client_token');
        });

        // A — was `task_notes`
        Schema::create('notes', function (Blueprint $t) {
            $t->id();
            $t->foreignId('tenant_id')->constrained()->cascadeOnDelete();
            $t->bigInteger('space_id');
            $t->bigInteger('folder_id')->nullable();
            $t->string('title', 200);
            $t->string('client_token', 64)->nullable();
            $t->text('body')->nullable();
            $t->bigInteger('created_by')->nullable();
            $t->bigInteger('updated_by')->nullable();
            $t->bigInteger('converted_from_task_id')->nullable();
            $t->timestampTz('pinned_at')->nullable();
            $t->timestampTz('created_at')->nullable();
            $t->timestampTz('updated_at')->nullable();
            $t->timestampTz('deleted_at')->nullable();
            $t->string('rank', 255)->default('');
            $t->index(['space_id', 'folder_id', 'rank'], 'idx_notes_folder_rank');
            $t->index(['space_id', 'deleted_at', 'updated_at'], 'idx_notes_space');
            $t->unique(['client_token'], 'uq_notes_client_token');
        });

        // B — was `task_notification_batches`
        Schema::create('alert_batches', function (Blueprint $t) {
            $t->id();
            $t->foreignId('tenant_id')->constrained()->cascadeOnDelete();
            $t->bigInteger('user_id');
            $t->bigInteger('space_id');
            $t->string('event', 40);
            $t->bigInteger('task_id')->nullable();
            $t->string('subject_line', 255);
            $t->string('actor_name', 191)->default('');
            $t->string('link_path', 255)->nullable();
            $t->timestampTz('created_at')->nullable();
            $t->index(['user_id', 'created_at'], 'idx_batch_user');
        });

        // B — was `task_notifications`
        Schema::create('alerts', function (Blueprint $t) {
            $t->id();
            $t->foreignId('tenant_id')->constrained()->cascadeOnDelete();
            $t->bigInteger('task_id')->nullable();
            $t->bigInteger('space_id');
            $t->bigInteger('user_id');
            $t->string('event', 40);
            $t->timestampTz('created_at')->nullable();
            $t->index(['user_id', 'created_at'], 'idx_notifications_user');
            $t->index(['space_id'], 'idx_notifications_space');
            $t->index(['task_id'], 'idx_notifications_task');
        });

        // C — was `task_preferences`
        Schema::create('preferences', function (Blueprint $t) {
            $t->id();
            $t->bigInteger('user_id');
            $t->string('key', 64);
            $t->jsonb('value')->nullable();
            $t->timestampTz('created_at')->nullable();
            $t->timestampTz('updated_at')->nullable();
            $t->unique(['user_id', 'key'], 'uq_pref');
        });

        // A — was `task_recurrences`
        Schema::create('recurrences', function (Blueprint $t) {
            $t->id();
            $t->foreignId('tenant_id')->constrained()->cascadeOnDelete();
            $t->bigInteger('task_id');
            $t->string('frequency', 10);
            $t->bigInteger('interval')->default(1);
            $t->string('weekdays', 20)->nullable();
            $t->string('mode', 20)->default('after_completion');
            $t->date('next_run_on')->nullable();
            $t->date('ends_on')->nullable();
            $t->bigInteger('max_occurrences')->nullable();
            $t->bigInteger('occurrences')->default(0);
            $t->bigInteger('created_by')->nullable();
            $t->timestampTz('created_at')->nullable();
            $t->timestampTz('updated_at')->nullable();
            $t->index(['created_by'], 'fk_recurrence_user');
            $t->index(['mode', 'next_run_on'], 'idx_recurrence_due');
            $t->unique(['task_id'], 'uq_recurrence_task');
        });

        // B — was `task_saved_views`
        Schema::create('saved_views', function (Blueprint $t) {
            $t->id();
            $t->foreignId('tenant_id')->constrained()->cascadeOnDelete();
            $t->bigInteger('space_id');
            $t->bigInteger('user_id')->nullable();
            $t->bigInteger('created_by')->nullable();
            $t->string('visibility', 10)->default('private');
            $t->string('name', 120);
            $t->string('view', 20);
            $t->string('scope', 16)->nullable();
            $t->text('state');
            $t->boolean('is_default')->default(false);
            $t->timestampTz('created_at')->nullable();
            $t->timestampTz('updated_at')->nullable();
            $t->index(['user_id'], 'fk_saved_views_user');
            $t->index(['created_by'], 'fk_saved_views_author');
            $t->index(['space_id', 'user_id'], 'idx_saved_view_scope');
        });

        // A — was `task_sections`
        Schema::create('sections', function (Blueprint $t) {
            $t->id();
            $t->foreignId('tenant_id')->constrained()->cascadeOnDelete();
            $t->bigInteger('space_id');
            $t->string('name', 120);
            $t->string('client_token', 64)->nullable();
            $t->string('rank', 255)->default('');
            $t->boolean('is_done_section')->default(false);
            $t->timestampTz('created_at')->nullable();
            $t->bigInteger('created_by')->nullable();
            $t->timestampTz('updated_at')->nullable();
            $t->bigInteger('updated_by')->nullable();
            $t->timestampTz('deleted_at')->nullable();
            $t->bigInteger('wip_limit')->nullable();
            $t->index(['created_by'], 'idx_sections_created_by');
            $t->index(['space_id', 'rank'], 'idx_sections_rank');
            $t->index(['updated_by'], 'idx_sections_updated_by');
            $t->unique(['client_token'], 'uq_sections_client_token');
        });

        // A — was `task_space_links`
        Schema::create('space_links', function (Blueprint $t) {
            $t->id();
            $t->foreignId('tenant_id')->constrained()->cascadeOnDelete();
            $t->bigInteger('task_id');
            $t->bigInteger('space_id');
            $t->bigInteger('section_id')->nullable();
            $t->string('rank', 255)->default('');
            $t->boolean('is_home')->default(false);
            $t->boolean('is_listed')->default(true);
            $t->timestampTz('linked_at')->nullable();
            $t->bigInteger('linked_by')->nullable();
            $t->index(['task_id', 'is_home'], 'idx_space_links_home');
            $t->index(['space_id', 'is_listed', 'section_id', 'rank'], 'idx_space_links_rank');
            $t->unique(['task_id', 'space_id'], 'uq_space_link');
        });

        // A — was `task_space_members`
        Schema::create('space_members', function (Blueprint $t) {
            $t->id();
            $t->foreignId('tenant_id')->constrained()->cascadeOnDelete();
            $t->bigInteger('space_id');
            $t->bigInteger('user_id');
            $t->string('client_token', 64)->nullable();
            $t->enum('role', ['owner', 'editor', 'commenter', 'viewer'])->default('editor');
            $t->bigInteger('created_by')->nullable();
            $t->timestampTz('created_at')->nullable();
            $t->index(['user_id'], 'idx_space_members_user');
            $t->index(['created_by'], 'idx_space_members_created_by');
            $t->unique(['space_id', 'user_id'], 'uq_space_member');
            $t->unique(['client_token'], 'uq_space_members_client_token');
        });

        // D — was `task_space_pins`
        Schema::create('space_pins', function (Blueprint $t) {
            $t->id();
            $t->bigInteger('user_id');
            $t->bigInteger('space_id');
            $t->string('rank', 255)->default('');
            $t->timestampTz('created_at')->nullable();
            $t->index(['space_id'], 'fk_space_pins_space');
            $t->index(['user_id', 'rank'], 'idx_space_pins_rank');
            $t->unique(['user_id', 'space_id'], 'uq_space_pin');
        });

        // A — was `task_space_teams`
        Schema::create('space_teams', function (Blueprint $t) {
            $t->id();
            $t->foreignId('tenant_id')->constrained()->cascadeOnDelete();
            $t->bigInteger('space_id');
            $t->bigInteger('team_id');
            $t->enum('role', ['editor', 'commenter', 'viewer'])->default('editor');
            $t->bigInteger('created_by')->nullable();
            $t->timestampTz('created_at')->nullable();
            $t->index(['created_by'], 'idx_space_teams_created_by');
            $t->index(['team_id'], 'idx_space_teams_team');
            $t->unique(['space_id', 'team_id'], 'uq_space_team');
        });

        // A — was `task_spaces`
        Schema::create('spaces', function (Blueprint $t) {
            $t->id();
            $t->foreignId('tenant_id')->constrained()->cascadeOnDelete();
            $t->string('name', 160);
            $t->text('description')->nullable();
            $t->string('color', 20)->nullable();
            $t->string('icon', 60)->nullable();
            $t->bigInteger('owner_user_id')->nullable();
            $t->bigInteger('project_id')->nullable();   // vestigial — see the note above
            $t->bigInteger('personal_user_id')->nullable();
            $t->bigInteger('demo_user_id')->nullable();
            $t->enum('visibility', ['private', 'team', 'tenant'])->default('private');
            $t->timestampTz('archived_at')->nullable();
            $t->timestampTz('created_at')->nullable();
            $t->bigInteger('created_by')->nullable();
            $t->timestampTz('updated_at')->nullable();
            $t->bigInteger('updated_by')->nullable();
            $t->timestampTz('deleted_at')->nullable();
            $t->bigInteger('deleted_by')->nullable();
            $t->index(['archived_at'], 'idx_spaces_archived');
            $t->index(['created_by'], 'idx_spaces_created_by');
            $t->index(['owner_user_id'], 'idx_spaces_owner');
            $t->index(['updated_by'], 'idx_spaces_updated_by');
            $t->index(['visibility'], 'idx_spaces_visibility');
            $t->unique(['demo_user_id'], 'uq_spaces_demo');
            $t->unique(['personal_user_id'], 'uq_spaces_personal');
        });

        // C — was `task_subscription_events`
        Schema::create('subscription_events', function (Blueprint $t) {
            $t->id();
            $t->bigInteger('subscription_id');
            $t->bigInteger('user_id');
            $t->string('uid', 255)->default('');
            $t->string('title', 255)->default('');
            $t->date('start_date');
            $t->date('end_date');
            $t->time('start_time')->nullable();
            $t->time('end_time')->nullable();
            $t->boolean('all_day')->default(false);
            $t->bigInteger('duration_minutes')->nullable();
            $t->timestampTz('created_at')->nullable();
            $t->timestampTz('updated_at')->nullable();
            $t->index(['subscription_id'], 'idx_subscription_event_sub');
            $t->index(['user_id', 'start_date'], 'idx_subscription_event_window');
        });

        // D — was `task_time_block_recurrences`
        Schema::create('time_block_recurrences', function (Blueprint $t) {
            $t->id();
            $t->bigInteger('user_id');
            $t->bigInteger('task_id')->nullable();
            $t->string('title', 255)->nullable();
            $t->time('start_time');
            $t->bigInteger('duration_minutes');
            $t->string('frequency', 10);
            $t->bigInteger('interval')->default(1);
            $t->string('weekdays', 20)->nullable();
            $t->date('anchor_date');
            $t->date('spawned_until')->nullable();
            $t->date('ends_on')->nullable();
            $t->timestampTz('created_at')->nullable();
            $t->timestampTz('updated_at')->nullable();
            $t->index(['user_id'], 'time_block_recurrences_user_id_index');
            $t->index(['spawned_until'], 'time_block_recurrences_spawned_until_index');
        });

        // D — was `task_time_blocks`
        Schema::create('time_blocks', function (Blueprint $t) {
            $t->id();
            $t->bigInteger('user_id');
            $t->bigInteger('task_id')->nullable();
            $t->bigInteger('recurrence_id')->nullable();
            $t->boolean('detached')->default(false);
            $t->string('title', 255)->nullable();
            $t->string('client_token', 64)->nullable();
            $t->date('block_date');
            $t->time('start_time');
            $t->bigInteger('duration_minutes');
            $t->timestampTz('completed_at')->nullable();
            $t->timestampTz('created_at')->nullable();
            $t->timestampTz('updated_at')->nullable();
            $t->index(['user_id', 'block_date'], 'time_blocks_user_id_block_date_index');
            $t->index(['recurrence_id'], 'time_blocks_recurrence_id_index');
            $t->index(['task_id'], 'time_blocks_id_index');
            $t->unique(['user_id', 'client_token'], 'uq_time_blocks_user_token');
            $t->unique(['recurrence_id', 'block_date'], 'uq_time_blocks_recurrence_date');
        });

        // A — was `task_time_entries`
        Schema::create('time_entries', function (Blueprint $t) {
            $t->id();
            $t->foreignId('tenant_id')->constrained()->cascadeOnDelete();
            $t->bigInteger('task_id');
            $t->bigInteger('user_id');
            $t->string('client_token', 64)->nullable();
            $t->bigInteger('minutes');
            $t->date('entry_date');
            $t->string('note', 255)->nullable();
            $t->timestampTz('created_at')->nullable();
            $t->bigInteger('created_by')->nullable();
            $t->timestampTz('updated_at')->nullable();
            $t->bigInteger('updated_by')->nullable();
            $t->timestampTz('deleted_at')->nullable();
            $t->bigInteger('deleted_by')->nullable();
            $t->timestampTz('started_at')->nullable();
            $t->bigInteger('block_id')->nullable();
            $t->index(['created_by'], 'fk_time_created_by');
            $t->index(['deleted_by'], 'fk_time_deleted_by');
            $t->index(['updated_by'], 'fk_time_updated_by');
            $t->index(['user_id', 'entry_date'], 'idx_time_user_date');
            $t->index(['block_id'], 'idx_time_entries_block');
            $t->index(['task_id', 'deleted_at'], 'idx_time_task');
            $t->unique(['client_token'], 'uq_time_entries_client_token');
        });

        // D — was `task_time_runs`
        Schema::create('time_runs', function (Blueprint $t) {
            $t->id();
            $t->bigInteger('user_id');
            $t->bigInteger('task_id');
            $t->timestampTz('started_at');
            $t->timestampTz('created_at')->nullable();
            $t->index(['task_id'], 'fk_time_run_task');
            $t->unique(['user_id'], 'uq_time_run_user');
        });

        // B — was `task_view_preferences`
        Schema::create('view_preferences', function (Blueprint $t) {
            $t->id();
            $t->foreignId('tenant_id')->constrained()->cascadeOnDelete();
            $t->bigInteger('user_id');
            $t->bigInteger('space_id')->default(0);
            $t->string('view', 20);
            $t->timestampTz('updated_at')->nullable();
            $t->index(['space_id'], 'idx_view_pref_space');
            $t->unique(['user_id', 'space_id'], 'uq_view_pref');
        });

        // B — was `task_view_states`
        Schema::create('view_states', function (Blueprint $t) {
            $t->id();
            $t->foreignId('tenant_id')->constrained()->cascadeOnDelete();
            $t->bigInteger('user_id');
            $t->bigInteger('space_id');
            $t->string('view', 20);
            $t->text('state');
            $t->timestampTz('updated_at')->nullable();
            $t->index(['space_id'], 'fk_view_states_space');
            $t->unique(['user_id', 'space_id', 'view'], 'uq_view_state');
        });

        // C — was `task_week_closes`
        Schema::create('week_closes', function (Blueprint $t) {
            $t->id();
            $t->bigInteger('user_id');
            $t->date('monday');
            $t->text('note')->nullable();
            $t->timestampTz('closed_at');
            $t->unique(['user_id', 'monday'], 'uq_week_closes_user_monday');
        });

        // C — was `task_week_intentions`
        Schema::create('week_intentions', function (Blueprint $t) {
            $t->id();
            $t->bigInteger('user_id');
            $t->date('monday');
            $t->smallInteger('position');
            $t->string('title', 160);
            $t->boolean('held')->default(false);
            $t->timestampTz('created_at')->nullable();
            $t->timestampTz('updated_at')->nullable();
            $t->unique(['user_id', 'monday', 'position'], 'uq_week_intentions_user_monday_position');
        });

        // A — was `tasks`
        Schema::create('tasks', function (Blueprint $t) {
            $t->id();
            $t->foreignId('tenant_id')->constrained()->cascadeOnDelete();
            $t->bigInteger('space_id');
            $t->bigInteger('parent_task_id')->nullable();
            $t->bigInteger('project_activity_id')->nullable();   // vestigial — see the note above
            $t->string('title', 255);
            $t->string('client_token', 64)->nullable();
            $t->text('description')->nullable();
            $t->string('source_url', 2048)->nullable();
            $t->string('type', 20)->default('task');
            $t->string('approval_status', 20)->nullable();
            $t->bigInteger('assigned_to')->nullable();
            $t->date('start_date')->nullable();
            $t->date('due_date')->nullable();
            $t->time('due_time')->nullable();
            $t->bigInteger('duration_minutes')->nullable();
            $t->bigInteger('reminder_offset_minutes')->nullable();
            $t->timestampTz('remind_at')->nullable();
            $t->timestampTz('reminder_sent_at')->nullable();
            $t->enum('priority', ['low', 'medium', 'high', 'urgent'])->default('medium');
            $t->timestampTz('completed_at')->nullable();
            $t->bigInteger('completed_by')->nullable();
            $t->timestampTz('created_at')->nullable();
            $t->bigInteger('created_by')->nullable();
            $t->timestampTz('updated_at')->nullable();
            $t->bigInteger('updated_by')->nullable();
            $t->timestampTz('deleted_at')->nullable();
            $t->bigInteger('deleted_by')->nullable();
            $t->boolean('repeats_with_parent')->default(false);
            $t->index(['assigned_to', 'completed_at'], 'idx_tasks_assignee_open');
            $t->index(['completed_by'], 'idx_tasks_completed_by');
            $t->index(['created_by'], 'idx_tasks_created_by');
            $t->index(['due_date'], 'idx_tasks_due_date');
            $t->index(['parent_task_id'], 'idx_tasks_parent');
            $t->index(['reminder_sent_at', 'remind_at'], 'idx_tasks_reminder_scan');
            $t->index(['space_id', 'type'], 'idx_tasks_space_type');
            $t->index(['updated_by'], 'idx_tasks_updated_by');
            $t->unique(['client_token'], 'uq_tasks_client_token');
        });

        // Categories A and B only. C and D are deliberately unprotected — see
        // Rls::UNPROTECTED, and the guard in SchemaGuardTest that insists every
        // unprotected table has a recorded reason.
        foreach (self::PROTECTED_TABLES as $table) {
            Rls::protect($table);
        }

        // V1 INVARIANT, expressed declaratively, and the whole of what
        // cross-organisation sharing will later relax.
        //
        // A link row lives in the same tenant as both the task and the space it
        // joins. A composite foreign key says so in the database rather than in
        // a service: `(task_id, tenant_id)` can only reference a task that is
        // itself in that tenant.
        //
        // When a task may belong to spaces in two organisations at once, THESE
        // TWO CONSTRAINTS are the change — dropped in one place — rather than a
        // schema migration. See separation §7.
        DB::statement('ALTER TABLE tasks  ADD CONSTRAINT tasks_id_tenant_uq  UNIQUE (id, tenant_id)');
        DB::statement('ALTER TABLE spaces ADD CONSTRAINT spaces_id_tenant_uq UNIQUE (id, tenant_id)');

        DB::statement(<<<'SQL'
            ALTER TABLE space_links
              ADD CONSTRAINT space_links_task_in_same_tenant
              FOREIGN KEY (task_id, tenant_id) REFERENCES tasks (id, tenant_id) ON DELETE CASCADE
        SQL);

        DB::statement(<<<'SQL'
            ALTER TABLE space_links
              ADD CONSTRAINT space_links_space_in_same_tenant
              FOREIGN KEY (space_id, tenant_id) REFERENCES spaces (id, tenant_id) ON DELETE CASCADE
        SQL);
    }

    /** @var array<int,string> */
    public const PROTECTED_TABLES = [
        'attachments',
        'column_preferences',
        'comment_reactions',
        'comments',
        'dependencies',
        'activity',
        'field_definitions',
        'field_values',
        'followers',
        'label_note',
        'label_task',
        'labels',
        'note_folders',
        'notes',
        'alert_batches',
        'alerts',
        'recurrences',
        'saved_views',
        'sections',
        'space_links',
        'space_members',
        'space_teams',
        'spaces',
        'time_entries',
        'view_preferences',
        'view_states',
        'tasks',
    ];

    public function down(): void
    {
        foreach (array_reverse(self::TABLES) as $table) {
            Schema::dropIfExists($table);
        }
    }

    /** @var array<int,string> */
    public const TABLES = [
        'activity_reads',
        'attachments',
        'board_preferences',
        'calendar_feeds',
        'calendar_preferences',
        'calendar_subscriptions',
        'column_preferences',
        'comment_reactions',
        'comments',
        'compose_preferences',
        'day_closes',
        'dependencies',
        'digest_log',
        'activity',
        'field_definitions',
        'field_values',
        'focus_preferences',
        'followers',
        'goal_preferences',
        'google_accounts',
        'google_calendars',
        'google_events',
        'home_preferences',
        'home_space_cards',
        'label_note',
        'label_task',
        'labels',
        'mail_messages',
        'mail_tokens',
        'note_folders',
        'notes',
        'alert_batches',
        'alerts',
        'preferences',
        'recurrences',
        'saved_views',
        'sections',
        'space_links',
        'space_members',
        'space_pins',
        'space_teams',
        'spaces',
        'subscription_events',
        'time_block_recurrences',
        'time_blocks',
        'time_entries',
        'time_runs',
        'view_preferences',
        'view_states',
        'week_closes',
        'week_intentions',
        'tasks',
    ];
};
