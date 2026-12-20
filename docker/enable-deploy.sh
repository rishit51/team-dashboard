#!/usr/bin/env bash
# Run once as root with the existing production environment file as argument.
set -euo pipefail
test -s "${1:?Pass the path to your existing .env.release}"
test -f /root/.ssh/dashboard
test -f /opt/dashboard-code/docker/deploy.sh
docker volume inspect team-dashboard-release_postgres_data >/dev/null
if ! test -e /etc/dashboard.env; then
    install -m 600 "$1" /etc/dashboard.env
fi
sed -i '/^WEB_BIND=/d; /^WEB_PORT=/d' /etc/dashboard.env
printf '\nWEB_BIND=0.0.0.0\nWEB_PORT=80\n' >> /etc/dashboard.env
install -m 700 /opt/dashboard-code/docker/deploy.sh /usr/local/sbin/dashboard-deploy
cat >/etc/cron.d/dashboard-deploy <<'CRON'
PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
* * * * * root flock -n /run/dashboard-deploy.lock /usr/local/sbin/dashboard-deploy 2>&1 | logger -t dashboard-deploy
CRON
chmod 644 /etc/cron.d/dashboard-deploy
systemctl enable --now cron
