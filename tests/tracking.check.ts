import assert from 'node:assert/strict';
import { captureAttribution } from '../src/attribution';
import { onRequest, onRequestPost } from '../functions/api/lead';

const storage = new Map<string, string>();
(globalThis as any).window = {
  location: {
    search: '?utm_source=google&gclid=test-click&campaignid=123&keyword=loan%20settlement',
    origin: 'https://apply.example.com',
    pathname: '/eligibility',
  },
  sessionStorage: {
    getItem: (key: string) => storage.get(key) || null,
    setItem: (key: string, value: string) => storage.set(key, value),
  },
};

const attribution = captureAttribution();
assert.equal(attribution.leadSource, 'google');
assert.equal(attribution.gclid, 'test-click');
assert.equal(attribution.campaignId, '123');
assert.equal(attribution.keyword, 'loan settlement');
assert.equal(attribution.landingPage, 'https://apply.example.com/eligibility');

let upstreamCalls = 0;
const originalFetch = globalThis.fetch;
globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
  upstreamCalls += 1;
  const payload = JSON.parse(String(init?.body));
  assert.equal(payload.submissionId, 'submission-1');
  return new Response(JSON.stringify({ success: true, recorded: true, duplicate: false }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
}) as typeof fetch;

const validPayload = {
  submissionId: 'submission-1',
  testFlag: true,
  fullName: 'CODEX Controlled Test',
  phoneNumber: '9999999999',
  city: 'Test City',
  debtType: 'Credit card',
  outstandingAmount: '250000',
  overdueStatus: '90–180 days',
  hardshipReason: 'Job loss',
  ...attribution,
};

const accepted = await onRequestPost({
  request: new Request('https://apply.example.com/api/lead', {
    method: 'POST',
    body: JSON.stringify(validPayload),
  }),
  env: { GOOGLE_APPS_SCRIPT_URL: 'https://script.google.com/macros/s/test/exec' },
});
assert.equal(accepted.status, 200);
assert.equal((await accepted.json() as any).recorded, true);
assert.equal(upstreamCalls, 1);

const rejected = await onRequestPost({
  request: new Request('https://apply.example.com/api/lead', {
    method: 'POST',
    body: JSON.stringify({ ...validPayload, submissionId: 'submission-2', phoneNumber: '123' }),
  }),
  env: { GOOGLE_APPS_SCRIPT_URL: 'https://script.google.com/macros/s/test/exec' },
});
assert.equal(rejected.status, 400);
assert.equal(upstreamCalls, 1);

const methodRejected = onRequest();
assert.equal(methodRejected.status, 405);

globalThis.fetch = originalFetch;
console.log('Tracking checks passed.');
