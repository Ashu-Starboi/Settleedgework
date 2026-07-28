interface Env {
  GOOGLE_APPS_SCRIPT_URL?: string;
  VITE_GOOGLE_APPS_SCRIPT_URL?: string;
}

const jsonResponse = (body: unknown, status: number) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });

const cleanString = (value: unknown, maxLength = 500) =>
  typeof value === 'string' ? value.trim().slice(0, maxLength) : '';

const normalizePayload = (input: Record<string, unknown>) => ({
  submissionId: cleanString(input.submissionId, 100),
  testFlag: input.testFlag === true,
  fullName: cleanString(input.fullName, 120),
  phoneNumber: cleanString(input.phoneNumber, 10),
  city: cleanString(input.city, 120),
  debtType: cleanString(input.debtType, 80),
  outstandingAmount: cleanString(input.outstandingAmount, 20),
  overdueStatus: cleanString(input.overdueStatus, 80),
  hardshipReason: cleanString(input.hardshipReason, 120),
  leadSource: cleanString(input.leadSource, 100),
  landingPage: cleanString(input.landingPage, 1000),
  gclid: cleanString(input.gclid),
  gbraid: cleanString(input.gbraid),
  wbraid: cleanString(input.wbraid),
  campaignId: cleanString(input.campaignId, 100),
  adGroupId: cleanString(input.adGroupId, 100),
  keyword: cleanString(input.keyword),
  matchType: cleanString(input.matchType, 30),
  device: cleanString(input.device, 30),
});

const validatePayload = (payload: ReturnType<typeof normalizePayload>) => {
  if (!payload.submissionId) return 'Missing submission identifier.';
  if (!payload.fullName || !payload.city) return 'Please complete all required fields.';
  if (!/^[6-9]\d{9}$/.test(payload.phoneNumber)) return 'Please enter a valid phone number.';
  if (!payload.debtType || !payload.overdueStatus || !payload.hardshipReason) {
    return 'Please complete all required fields.';
  }

  const amount = Number(payload.outstandingAmount.replace(/\D/g, ''));
  if (!Number.isFinite(amount) || amount < 100000) return 'Outstanding amount is not eligible.';
  if (payload.overdueStatus === 'Not overdue') return 'The payment must already be overdue.';
  return null;
};

export const onRequestPost = async ({ request, env }: { request: Request; env: Env }) => {
  let input: Record<string, unknown>;
  try {
    input = await request.json();
  } catch {
    return jsonResponse({ success: false, message: 'Invalid request.' }, 400);
  }

  const payload = normalizePayload(input);
  const validationError = validatePayload(payload);
  if (validationError) {
    return jsonResponse({ success: false, message: validationError }, 400);
  }

  const endpoint = env.GOOGLE_APPS_SCRIPT_URL || env.VITE_GOOGLE_APPS_SCRIPT_URL;
  if (!endpoint || !endpoint.startsWith('https://script.google.com/')) {
    return jsonResponse({ success: false, message: 'Lead service is not configured.' }, 503);
  }

  try {
    const upstream = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(payload),
      redirect: 'follow',
    });

    if (!upstream.ok) {
      return jsonResponse({ success: false, message: 'Lead service did not accept the request.' }, 502);
    }

    const result = await upstream.json() as { success?: boolean; recorded?: boolean; duplicate?: boolean };
    if (result.success !== true || (result.recorded !== true && result.duplicate !== true)) {
      return jsonResponse({ success: false, message: 'Lead recording could not be confirmed.' }, 502);
    }

    return jsonResponse({
      success: true,
      recorded: result.recorded === true,
      duplicate: result.duplicate === true,
      submissionId: payload.submissionId,
    }, 200);
  } catch {
    return jsonResponse({ success: false, message: 'Lead service is temporarily unavailable.' }, 502);
  }
};

export const onRequest = () =>
  jsonResponse({ success: false, message: 'Method not allowed.' }, 405);
