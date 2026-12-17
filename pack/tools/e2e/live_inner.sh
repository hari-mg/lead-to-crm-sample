# Runs INSIDE the throwaway n8n container (started by live_check.py): a real n8n with the real Lead intake file published,
# its credentials made up for the test, and no network at all. Sample project, made-up data.
export N8N_ENCRYPTION_KEY=throwaway-local-test-key-0001
export N8N_DIAGNOSTICS_ENABLED=false N8N_PERSONALIZATION_ENABLED=false
n8n start > /e2e/out/start1.log 2>&1 &
for i in $(seq 1 60); do wget -qO- http://127.0.0.1:5678/healthz >/dev/null 2>&1 && break; sleep 1; done
pkill -f "n8n start"; sleep 3
n8n import:credentials --input=/e2e/out/creds.json 2>&1 | grep -v Migration | tail -1
n8n import:workflow --input=/e2e/out/wf-live.json 2>&1 | tail -1
n8n publish:workflow --id=liveintake 2>&1 | grep -i "publishing"
node /e2e/mock_ai.js &
n8n start > /e2e/out/start2.log 2>&1 &
for i in $(seq 1 60); do wget -qO- http://127.0.0.1:5678/healthz >/dev/null 2>&1 && break; sleep 1; done
sleep 3
node /e2e/live_client.js $LIVE_ARGS
# the caller is answered before the run ends (Respond held / Respond not saved), and the Slack and Sheets nodes then retry with no network: wait for the end of the run
for i in $(seq 1 40); do grep -q "failed at" /e2e/out/start2.log && break; sleep 1; done
grep "failed at" /e2e/out/start2.log | head -5
