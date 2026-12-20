#!/usr/bin/env bash
# Run as root on the existing production VM.
set -euo pipefail
test -s /home/rishit007grey/team-dashboard/.env.release
test -f /root/.ssh/dashboard
docker volume inspect team-dashboard-release_postgres_data >/dev/null
install -d -m 700 /var/lib/dashboard-release
install -m 700 "$(dirname "$0")/deploy.sh" /usr/local/sbin/dashboard-deploy
/usr/local/sbin/dashboard-deploy
cat >/etc/cron.d/dashboard-deploy <<'CRON'
PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
* * * * * root /usr/local/sbin/dashboard-deploy 2>&1 | logger -t dashboard-deploy
CRON
chmod 644 /etc/cron.d/dashboard-deploy
systemctl enable --now cron
