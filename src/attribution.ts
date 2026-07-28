export interface AttributionData {
  leadSource: string;
  landingPage: string;
  gclid: string;
  gbraid: string;
  wbraid: string;
  campaignId: string;
  adGroupId: string;
  keyword: string;
  matchType: string;
  device: string;
}

const STORAGE_KEY = 'settleedge_ad_attribution_v1';
const MAX_FIELD_LENGTH = 500;

const clean = (value: string | null | undefined, maxLength = MAX_FIELD_LENGTH) =>
  (value || '').trim().slice(0, maxLength);

const readStoredAttribution = (): Partial<AttributionData> => {
  try {
    const stored = window.sessionStorage.getItem(STORAGE_KEY);
    return stored ? JSON.parse(stored) : {};
  } catch {
    return {};
  }
};

export const captureAttribution = (): AttributionData => {
  const params = new URLSearchParams(window.location.search);
  const stored = readStoredAttribution();
  const param = (name: string, fallback = '') => clean(params.get(name) || fallback);

  const clickIdPresent = Boolean(params.get('gclid') || params.get('gbraid') || params.get('wbraid'));
  const attribution: AttributionData = {
    leadSource: param('utm_source', stored.leadSource || (clickIdPresent ? 'google' : '')),
    landingPage: clean(`${window.location.origin}${window.location.pathname}`, 1000),
    gclid: param('gclid', stored.gclid),
    gbraid: param('gbraid', stored.gbraid),
    wbraid: param('wbraid', stored.wbraid),
    campaignId: param('campaignid', stored.campaignId),
    adGroupId: param('adgroupid', stored.adGroupId),
    keyword: param('keyword', stored.keyword),
    matchType: param('matchtype', stored.matchType),
    device: param('device', stored.device),
  };

  try {
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(attribution));
  } catch {
    // Attribution remains available for the current render even if storage is unavailable.
  }

  return attribution;
};

export const createSubmissionId = () => {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }

  return `lead-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
};
