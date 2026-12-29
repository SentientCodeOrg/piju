<?php

namespace App\Console\Commands;

use App\Services\EditorEngine;
use App\Services\SystemAudit;
use App\Support\SystemSettings;
use Illuminate\Console\Command;

/**
 * The editor's rollout and kill switches (collaborative-editing plan D8, §6).
 *
 * ```bash
 * php artisan piju:editor                                # what is set
 * php artisan piju:editor --engine=prose:superadmins
 * php artisan piju:editor --collab=off --engine=rich     # the kill switch, in that order of meaning
 * php artisan piju:editor --phone=superadmins            # the phone app's live editing (phone plan M6)
 * ```
 *
 * ⚠️ A SHELL VERB, LIKE `piju:superadmin`, AND IT RECORDS ITSELF: one
 * `SystemAudit` row per call that changed something, with a null actor and
 * `details.command`, `before` and `after` (AGENTS.md: a superadmin verb that
 * changes something records itself).
 *
 * ⚠️ `--engine=rich` IS REFUSED WHILE COLLAB IS NOT `off`: the old editor
 * cannot join a room, so its readers would race one. Turn collab off first
 * (both flags in one call are judged together).
 */
class EditorSwitch extends Command
{
    protected $signature = 'piju:editor
                            {--engine= : rich, prose:superadmins or prose}
                            {--collab= : off, superadmins or on}
                            {--phone= : off, superadmins or on: who the phone app lets edit together}';

    protected $description = 'Show or set which editor readers get and whether they edit together';

    public function handle(SystemAudit $audit): int
    {
        $before = ['engine' => EditorEngine::engine(), 'collab' => EditorEngine::collab(), 'phone' => EditorEngine::phoneSetting()];
        $after = [
            'engine' => $this->option('engine') ?? $before['engine'],
            'collab' => $this->option('collab') ?? $before['collab'],
            'phone' => $this->option('phone') ?? $before['phone'],
        ];

        if (!in_array($after['engine'], EditorEngine::ENGINES, true)) {
            $this->error("Unknown engine '{$after['engine']}': use " . implode(', ', EditorEngine::ENGINES) . '.');

            return self::FAILURE;
        }

        if (!in_array($after['collab'], EditorEngine::COLLABS, true)) {
            $this->error("Unknown collab '{$after['collab']}': use " . implode(', ', EditorEngine::COLLABS) . '.');

            return self::FAILURE;
        }

        if (!in_array($after['phone'], EditorEngine::PHONES, true)) {
            $this->error("Unknown phone '{$after['phone']}': use " . implode(', ', EditorEngine::PHONES) . '.');

            return self::FAILURE;
        }

        if ($after['engine'] === 'rich' && $after['collab'] !== 'off') {
            $this->error('The old editor cannot join a room: set --collab=off before --engine=rich.');

            return self::FAILURE;
        }

        if ($after !== $before) {
            foreach (['engine' => EditorEngine::ENGINE_KEY, 'collab' => EditorEngine::COLLAB_KEY, 'phone' => EditorEngine::PHONE_KEY] as $field => $key) {
                if ($after[$field] !== $before[$field] && !SystemSettings::set($key, $after[$field])) {
                    $this->error("Could not write {$key}.");

                    return self::FAILURE;
                }
            }

            $audit->product(SystemAudit::EDITOR_SWITCHED, null, [
                'command' => 'piju:editor',
                'before' => $before,
                'after' => $after,
            ]);
        }

        $this->info("engine={$after['engine']} collab={$after['collab']} phone={$after['phone']}");

        return self::SUCCESS;
    }
}
