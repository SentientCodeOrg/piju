# PiJu

Task management for individuals, teams and workspaces, with registration and billing. Extracted from the Tasks module of Sentient OS.

The web app is PHP 8.5, Laravel 13, PostgreSQL 17, Redis, Vite and Sanctum, with React on Inertia. The phone (`apps/mobile`, React Native) and the desktop app (`apps/desktop`, Tauri) live in this repo and share `@piju/core` and `@piju/ui`.

## Run it

Postgres listens on **5433**, the test cluster on **5434**, Redis on **6380**.

```bash
docker compose up -d
composer setup
php artisan db:seed --class="Database\Seeders\DevSeeder"
php artisan serve --port=8100
```

Sign in at `/login` as `dev@piju.test` / `password`. `composer setup` copies `.env`, generates the key, migrates and builds the front end. After that, `npm run dev` is the Vite watcher.

`DevSeeder` writes one admin, one workspace, one space, three sections and six tasks. It stops if that admin already exists.

## Tests

PostgreSQL only. There is no SQLite fallback.

```bash
php artisan test --parallel
npm run test:web    # resources/js
npm run test:core   # packages/core
npm run test:ui     # packages/ui
npm run test:mobile
npm run desktop:test
```

A second PHP run beside one already going must name itself, or the two share a database and deadlock:

```bash
PIJU_TEST_SUFFIX=<you> php vendor/bin/phpunit tests/Tasks/BoardSortTest.php
```

`php artisan piju:test-db prune` drops the leftover `piju_test_<you>` databases.

## Where the rest is

[AGENTS.md](AGENTS.md) is the short list of rules. [docs/handbook/](docs/handbook/README.md) is the detail, one page per scope — read the pages a change touches.

## License

Copyright (C) 2026 Sentient Code.

PiJu is free software: you can redistribute it and/or modify it under the terms of the [GNU Affero General Public License v3.0](LICENSE) or later (`AGPL-3.0-or-later`).
