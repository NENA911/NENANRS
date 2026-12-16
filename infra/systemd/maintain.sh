#!/bin/bash
set -euo pipefail

state=/var/lib/nena-nrs-health
tools=/opt/nena-nrs-maintenance
active=$tools/certbot-current
mode=${1:?Specify update, verify, alert, or renew}

record_success() {
  date -u +%FT%TZ > "$state/last-success"
  rm -f "$state/failed" "$state/reboot-pending"
}

check_site() {
  local ip=${NRS_PUBLIC_IP:?Set NRS_PUBLIC_IP}
  local base="https://$ip"
  local -a curl_options=(--fail --silent --show-error --max-time 15 --retry 3 --retry-connrefused --connect-to "$ip:443:127.0.0.1:443")
  curl "${curl_options[@]}" --location "$base/" | grep -F 'NRS Registries' >/dev/null
  curl "${curl_options[@]}" "$base/nrs/registry/_registries.xml" | grep -F '<registry ' >/dev/null
  curl "${curl_options[@]}" "$base/admin/login" | grep -F 'NRS Login' >/dev/null
}

case "$mode" in
  alert)
    install -d -m 0755 "$state"
    date -u +%FT%TZ > "$state/failed"
    logger -p daemon.err -t nena-nrs-maintenance 'NRS maintenance failed. See the maintenance service journal.'
    exit
    ;;
  renew)
    # Serialize renewal and testing so they cannot contend for the Certbot state lock.
    exec 9>/run/nena-nrs-certbot.lock
    flock -w 240 9
    certbot=$active/bin/certbot
    [[ -x "$certbot" ]] || certbot=/opt/certbot/bin/certbot
    exec "$certbot" renew --quiet --deploy-hook 'systemctl reload nginx'
    ;;
  verify)
    check_site
    record_success
    exit
    ;;
  check)
    check_site
    exit
    ;;
  update) ;;
  *) exit 2 ;;
esac

install -d -m 0755 "$state" "$tools"
echo 'Checking the current recovery points before maintenance.'
# A successful run either creates today's protected copy or confirms it already exists.
systemctl start nena-nrs-backup.service

echo 'Applying current Amazon Linux 2023 RPM updates.'
kernel_package=$(rpm -qf "/boot/vmlinuz-$(uname -r)" --qf '%{NAME}')
old_kernel=$(rpm -q "$kernel_package")
dnf -y upgrade --releasever=latest
new_kernel=$(rpm -q "$kernel_package")

echo 'Preparing and auditing a separate Certbot environment.'
candidate=$tools/certbot-a
if [[ $(readlink "$active" || true) == "$candidate" ]]; then candidate=$tools/certbot-b; fi
/usr/bin/python3.12 -m venv --clear "$candidate"
"$candidate/bin/python" -m pip --disable-pip-version-check install --upgrade pip 'certbot>=5.4,<6'
"$candidate/bin/python" -m pip check
/usr/bin/python3.12 -m venv "$tools/audit"
"$tools/audit/bin/python" -m pip --disable-pip-version-check install --upgrade pip pip-audit
site_packages=$("$candidate/bin/python" -c 'import sysconfig; print(sysconfig.get_path("purelib"))')
"$tools/audit/bin/pip-audit" --path "$site_packages" --progress-spinner off --timeout 20
(
  flock -w 240 9
  "$candidate/bin/certbot" renew --dry-run --no-random-sleep-on-renew
  ln -sfn "$candidate" "$active.next"
  mv -Tf "$active.next" "$active"
) 9>/run/nena-nrs-certbot.lock

echo 'Restarting services and verifying HTTPS.'
nginx -t
systemctl restart nena-nrs.service nginx.service
check_site
reboot_needed=0
if dnf -q needs-restarting -r; then
  :
else
  result=$?
  if [[ $result == 1 ]]; then reboot_needed=1; else exit "$result"; fi
fi
if [[ "$old_kernel" != "$new_kernel" || "$reboot_needed" == 1 ]]; then
  touch "$state/reboot-pending"
  systemctl --no-block reboot
else
  record_success
fi
