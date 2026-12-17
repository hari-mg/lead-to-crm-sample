# Runs INSIDE the throwaway n8n container started by hubspot_retry_check.py: no network, api.hubapi.com points at 127.0.0.1, where mock_hubspot.js
# counts every request. Made-up credentials. Sample project, made-up data.
export N8N_ENCRYPTION_KEY=throwaway-local-test-key-0003 N8N_DIAGNOSTICS_ENABLED=false N8N_PERSONALIZATION_ENABLED=false
export NODE_TLS_REJECT_UNAUTHORIZED=0
n8n start > /e2e/out/start1.log 2>&1 &
for i in $(seq 1 60); do wget -qO- http://127.0.0.1:5678/healthz >/dev/null 2>&1 && break; sleep 1; done
pkill -f "n8n start"; sleep 3
node /e2e/mock_hubspot.js > /e2e/out/mock_hubspot.log 2>&1 &
sleep 1
n8n import:credentials --input=/e2e/out/creds-hubspot.json 2>&1 | grep -v Migration | tail -1
for id in $HUBSPOT_IDS; do
  n8n import:workflow --input=/e2e/out/wf-$id.json >/dev/null 2>&1
  n8n execute --id=$id --rawOutput > /e2e/out/exec-$id.txt 2>/e2e/out/exec-$id.err
done
