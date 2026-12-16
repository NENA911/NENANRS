#!/bin/bash
set -euo pipefail

state=/var/lib/nena-nrs-health
healthy=1
if ! /opt/nena-nrs/infra/systemd/maintain.sh check; then
  echo 'The NRS HTTPS check failed.' >&2
  healthy=0
fi
if [[ -e "$state/failed" ]]; then
  echo 'The NRS maintenance service recorded a failure.' >&2
  healthy=0
fi
if ! last_success=$(stat -c '%Y' "$state/last-success") || (( $(date +%s) - last_success >= 8 * 86400 )); then
  echo 'NRS maintenance has not completed successfully in the past eight days.' >&2
  healthy=0
fi
aws cloudwatch put-metric-data --region us-east-2 --namespace NENA/NRS \
  --metric-name Healthy --unit Count --value "$healthy" --no-cli-pager
echo "Published NRS health metric: $healthy"
