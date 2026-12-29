#!/bin/bash
set -e

# The application tree is bind-mounted from the host, so these directories may
# be absent on a first boot and are always owned by whoever last wrote them.
mkdir -p /var/www/html/bootstrap/cache \
         /var/www/html/storage/framework/cache/data \
         /var/www/html/storage/framework/sessions \
         /var/www/html/storage/framework/views \
         /var/www/html/storage/app/private \
         /var/www/html/storage/logs

chown -R www-data:www-data /var/www/html/bootstrap/cache /var/www/html/storage
chmod -R 775 /var/www/html/bootstrap/cache /var/www/html/storage

# Pre-create the supervisor logs as www-data. Supervisor runs as root and
# appends without changing ownership, so a root-created file here would be one
# the application could never truncate again.
for logfile in queue-worker.log scheduler.log reverb.log inertia-ssr.log; do
    touch "/var/www/html/storage/logs/$logfile"
    chown www-data:www-data "/var/www/html/storage/logs/$logfile"
done

# Migrations, caches and the asset build belong to the deploy hook, not here.
# This runs on every container start, including an unplanned restart, and a
# restart must never migrate.
echo "[entrypoint] Starting Supervisor (queue worker, scheduler, Reverb, SSR)..."
supervisord -c /etc/supervisor/supervisord.conf

echo "[entrypoint] Ready."
exec "$@"
