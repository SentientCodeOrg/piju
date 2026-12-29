<?php

namespace App\Services\System;

use App\Support\Formatter;
use App\Support\Tenancy\Reporting;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Facades\DB;

/**
 * The desktop and phone installs the product can see: every live device
 * token an app has named itself on — see
 * {@see \App\Http\Middleware\RecordAppClient}. Read over `pgsql_reporting`,
 * like the rest of /system.
 *
 * ⚠️ AN INSTALL IS A SIGNED-IN DEVICE, NOT A DOWNLOAD. Signing out revokes the
 * token and the row goes; an app installed and never signed in is invisible.
 */
final class AppInstalls
{
    /** The two /system tabs, and the `client_app` words each lists. */
    public const KINDS = [
        'desktop' => ['desktop'],
        'mobile' => ['ios', 'android'],
    ];

    /** The person page's cap — the one its other tables use. */
    private const PER_PERSON = 25;

    /**
     * @return array{installs: int, week: int, month: int, byApp: array<string, int>}
     */
    public function stats(string $kind): array
    {
        $row = $this->live($kind)->selectRaw(
            "count(*) as installs,
             count(*) filter (where p.last_used_at > now() - interval '7 days') as week,
             count(*) filter (where p.last_used_at > now() - interval '30 days') as month"
        )->first();

        $byApp = $this->live($kind)->groupBy('p.client_app')
            ->selectRaw('p.client_app, count(*) as n')->pluck('n', 'client_app')
            ->map(static fn ($n): int => (int) $n)->all();

        return [
            'installs' => (int) $row->installs,
            'week' => (int) $row->week,
            'month' => (int) $row->month,
            'byApp' => $byApp,
        ];
    }

    /**
     * Installs per build, newest-seen first.
     *
     * @return array<int, array{app: string, version: string, installs: int, last_seen: ?string}>
     */
    public function versions(string $kind): array
    {
        return $this->live($kind)
            ->leftJoin('ota_updates as o', 'o.update_id', '=', 'p.client_update')
            ->groupBy('p.client_app', 'p.client_version', 'o.commit_time')
            ->selectRaw('p.client_app, p.client_version, o.commit_time as ota_at, count(*) as installs, max(p.last_used_at) as last_seen')
            ->orderByRaw('max(p.last_used_at) desc nulls last')
            ->get()
            ->map(static fn (object $row): array => [
                'app' => (string) $row->client_app,
                'version' => self::versionLabel($row->client_version, $row->ota_at),
                'installs' => (int) $row->installs,
                'last_seen' => $row->last_seen,
            ])->all();
    }

    /**
     * One page of installs, most recently used first.
     *
     * @return array{rows: array<int, array<string, mixed>>, pager: Pager}
     */
    public function page(string $kind, mixed $askedPage): array
    {
        $pager = Pager::from($askedPage, $this->live($kind)->count());

        $rows = $this->withPerson($this->live($kind))
            ->orderByRaw('p.last_used_at desc nulls last')->orderByDesc('p.id')
            ->offset($pager->offset())->limit($pager->perPage)
            ->get()->map(fn (object $row): array => $this->shape($row))->all();

        return ['rows' => $rows, 'pager' => $pager];
    }

    /**
     * Every app one person is signed in on, most recently used first.
     *
     * @return array<int, array<string, mixed>>
     */
    public function forUser(int $userId): array
    {
        return $this->withPerson($this->live(null))
            ->where('p.tokenable_id', $userId)
            ->orderByRaw('p.last_used_at desc nulls last')->orderByDesc('p.id')
            ->limit(self::PER_PERSON)
            ->get()->map(fn (object $row): array => $this->shape($row))->all();
    }

    /** "1.0.0 · update of 30 Sep 2026" — the store version, then the OTA bundle running on it. */
    public static function versionLabel(?string $version, ?string $otaAt): string
    {
        if ($version === null) {
            return '—';
        }

        return $otaAt === null
            ? $version
            : $version . ' · ' . __('app.system_apps_update', ['date' => Formatter::date($otaAt)]);
    }

    private function live(?string $kind): Builder
    {
        return DB::connection(Reporting::CONNECTION)
            ->table('personal_access_tokens as p')
            ->where('p.tokenable_type', \App\Models\User::class)
            ->whereIn('p.client_app', $kind === null ? array_merge(...array_values(self::KINDS)) : self::KINDS[$kind])
            ->where(static fn (Builder $q) => $q->whereNull('p.expires_at')->orWhere('p.expires_at', '>', now()));
    }

    private function withPerson(Builder $query): Builder
    {
        return $query
            ->join('users as u', 'u.id', '=', 'p.tokenable_id')
            ->leftJoin('ota_updates as o', 'o.update_id', '=', 'p.client_update')
            ->select([
                'p.id', 'p.name as device', 'p.client_app', 'p.client_version', 'p.created_at', 'p.last_used_at',
                'o.commit_time as ota_at', 'u.id as user_id', 'u.email',
                DB::raw("coalesce(nullif(u.full_name, ''), u.name) as person"),
            ]);
    }

    private function shape(object $row): array
    {
        return [
            'id' => (int) $row->id,
            'user_id' => (int) $row->user_id,
            'person' => (string) $row->person,
            'email' => (string) $row->email,
            'device' => (string) $row->device,
            'app' => (string) $row->client_app,
            'version' => self::versionLabel($row->client_version, $row->ota_at),
            'created' => $row->created_at,
            'last_used' => $row->last_used_at,
        ];
    }
}
