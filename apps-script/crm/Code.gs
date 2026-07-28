const LANDING_SHEET_ID = "17rC7NBRT4G9g9CjKs2aQrrn3GiGAm52r7bwP0sRYo0s";
const CRM_SHEET_ID = "1YHp0iWesBHlI6d-0d0vsdDJMOrcv-hJMMFswoPvlQ9o";
const LANDING_TAB_NAME = "SettleEdge Leads";
const CRM_TAB_NAME = "LeadPipeline";

const CRM_HEADERS = [
  "leadId", "sourceTimestamp", "fullName", "phoneNumber", "city", "debtType",
  "outstandingAmount", "overdueStatus", "hardshipReason", "leadScore", "leadGrade",
  "status", "followUpTime", "notes", "activityLog", "updatedAt", "testFlag",
  "leadSource", "landingPage", "gclid", "gbraid", "wbraid", "campaignId",
  "adGroupId", "keyword", "matchType", "device", "qualifiedAt",
  "consultationBookedAt", "payingClientAt", "clientRevenue", "uploadEligible",
  "conversionUploadStatus", "conversionUploadError", "lastUploadAt"
];

function syncLandingLeadsToCRM() {
  const landingSS = SpreadsheetApp.openById(LANDING_SHEET_ID);
  const crmSS = SpreadsheetApp.openById(CRM_SHEET_ID);
  const landingSheet = landingSS.getSheetByName(LANDING_TAB_NAME);
  const crmSheet = crmSS.getSheetByName(CRM_TAB_NAME);
  if (!landingSheet) throw new Error("Landing tab not found: " + LANDING_TAB_NAME);
  if (!crmSheet) throw new Error("CRM tab not found: " + CRM_TAB_NAME);
  ensureCRMHeaders_(crmSheet);

  const landingValues = landingSheet.getDataRange().getValues();
  if (landingValues.length <= 1) return;
  const landingHeaders = landingValues[0].map(h => String(h).trim());
  const crmValues = crmSheet.getDataRange().getValues();
  const existingLeadIds = new Set();
  if (crmValues.length > 1) {
    for (let i = 1; i < crmValues.length; i++) {
      const id = String(crmValues[i][0] || "").trim();
      if (id) existingLeadIds.add(id);
    }
  }

  const newRows = [];
  for (let i = 1; i < landingValues.length; i++) {
    const row = landingValues[i];
    const timestamp = getByHeader_(row, landingHeaders, "Timestamp");
    const fullName = getByHeader_(row, landingHeaders, "Full Name");
    const phoneNumber = normalizePhone_(getByHeader_(row, landingHeaders, "Phone Number"));
    if (!phoneNumber && !fullName) continue;

    const submissionId = String(getByHeader_(row, landingHeaders, "Submission ID") || "").trim();
    const leadId = submissionId || createLeadId_(timestamp, phoneNumber, fullName);
    if (existingLeadIds.has(leadId)) continue;

    const testValue = getByHeader_(row, landingHeaders, "Test Flag");
    const testFlag = testValue === true || String(testValue).toUpperCase() === "TRUE";
    const gclid = getByHeader_(row, landingHeaders, "GCLID");
    const gbraid = getByHeader_(row, landingHeaders, "GBRAID");
    const wbraid = getByHeader_(row, landingHeaders, "WBRAID");
    const clickIdPresent = Boolean(gclid || gbraid || wbraid);

    newRows.push([
      leadId,
      timestamp,
      fullName,
      phoneNumber,
      getByHeader_(row, landingHeaders, "City"),
      getByHeader_(row, landingHeaders, "Debt Type"),
      getByHeader_(row, landingHeaders, "Outstanding Amount"),
      getByHeader_(row, landingHeaders, "Overdue Status"),
      getByHeader_(row, landingHeaders, "Hardship Reason"),
      getByHeader_(row, landingHeaders, "Lead Score"),
      getByHeader_(row, landingHeaders, "Lead Grade"),
      "New",
      "",
      "",
      JSON.stringify([{ timestamp: new Date().toISOString(), action: "Lead imported from landing page sheet" }]),
      new Date(),
      testFlag,
      getByHeader_(row, landingHeaders, "Lead Source"),
      getByHeader_(row, landingHeaders, "Landing Page"),
      gclid,
      gbraid,
      wbraid,
      getByHeader_(row, landingHeaders, "Campaign ID"),
      getByHeader_(row, landingHeaders, "Ad Group ID"),
      getByHeader_(row, landingHeaders, "Keyword"),
      getByHeader_(row, landingHeaders, "Match Type"),
      getByHeader_(row, landingHeaders, "Device"),
      "", "", "", "",
      !testFlag && clickIdPresent,
      "", "", ""
    ]);
    existingLeadIds.add(leadId);
  }

  if (newRows.length > 0) {
    crmSheet.getRange(crmSheet.getLastRow() + 1, 1, newRows.length, CRM_HEADERS.length).setValues(newRows);
  }
  Logger.log("Sync complete. New leads added: " + newRows.length);
}

function doGet(e) {
  try {
    const action = (e && e.parameter && e.parameter.action) || "getLeads";
    if (action === "getLeads") return getCRMLeads_();
    return jsonResponse_({ success: false, message: "Unknown action: " + action });
  } catch (error) {
    return jsonResponse_({ success: false, message: error.toString() });
  }
}

function getCRMLeads_() {
  const crmSS = SpreadsheetApp.openById(CRM_SHEET_ID);
  const sheet = crmSS.getSheetByName(CRM_TAB_NAME);
  if (!sheet) throw new Error("CRM tab not found: " + CRM_TAB_NAME);
  ensureCRMHeaders_(sheet);
  const values = sheet.getDataRange().getValues();
  if (values.length <= 1) return jsonResponse_({ success: true, leads: [] });

  const headers = values[0].map(h => String(h).trim());
  const leads = [];
  for (let i = 1; i < values.length; i++) {
    const lead = {};
    headers.forEach((header, index) => { lead[header] = values[i][index] ?? ""; });
    if (lead.activityLog) {
      try { lead.activityLog = JSON.parse(lead.activityLog); } catch (error) { lead.activityLog = []; }
    } else {
      lead.activityLog = [];
    }
    leads.push(lead);
  }
  return jsonResponse_({ success: true, count: leads.length, leads });
}

function doPost(e) {
  try {
    const data = JSON.parse((e && e.postData && e.postData.contents) || "{}");
    if (data.action === "updateLead") return updateCRMLead_(data);
    return jsonResponse_({ success: false, message: "Unknown POST action: " + data.action });
  } catch (error) {
    return jsonResponse_({ success: false, message: error.toString() });
  }
}

function updateCRMLead_(data) {
  const leadId = String(data.leadId || "").trim();
  if (!leadId) throw new Error("Missing leadId");
  const crmSS = SpreadsheetApp.openById(CRM_SHEET_ID);
  const sheet = crmSS.getSheetByName(CRM_TAB_NAME);
  if (!sheet) throw new Error("CRM tab not found: " + CRM_TAB_NAME);
  ensureCRMHeaders_(sheet);

  const values = sheet.getDataRange().getValues();
  const headers = values[0].map(h => String(h).trim());
  const leadIdIndex = headers.indexOf("leadId");
  if (leadIdIndex === -1) throw new Error("leadId column not found");

  let rowNumber = -1;
  for (let i = 1; i < values.length; i++) {
    if (String(values[i][leadIdIndex] || "").trim() === leadId) {
      rowNumber = i + 1;
      break;
    }
  }
  if (rowNumber === -1) throw new Error("Lead not found for leadId: " + leadId);

  const row = values[rowNumber - 1].slice(0, CRM_HEADERS.length);
  while (row.length < CRM_HEADERS.length) row.push("");
  const oldStatus = String(row[11] || "");
  const newStatus = data.status === undefined ? oldStatus : clean_(data.status, 80);
  if (data.status !== undefined) row[11] = newStatus;
  if (data.followUpTime !== undefined) row[12] = clean_(data.followUpTime, 120);
  if (data.notes !== undefined) row[13] = clean_(data.notes, 5000);
  if (data.activityLog !== undefined) {
    row[14] = Array.isArray(data.activityLog) ? JSON.stringify(data.activityLog) : clean_(data.activityLog, 10000);
  }
  if (data.clientRevenue !== undefined) {
    const revenue = Number(String(data.clientRevenue).replace(/[^0-9.-]/g, ""));
    row[30] = Number.isFinite(revenue) && revenue >= 0 ? revenue : "";
  }

  const now = new Date();
  if (newStatus !== oldStatus) {
    if (newStatus === "Qualified lead" && !row[27]) row[27] = now;
    if (newStatus === "Consultation booked" && !row[28]) row[28] = now;
    if (newStatus === "Paying client" && !row[29]) row[29] = now;
  }
  const clickIdPresent = Boolean(row[19] || row[20] || row[21]);
  row[31] = row[16] !== true && clickIdPresent && ["Qualified lead", "Consultation booked", "Paying client"].includes(newStatus);
  row[15] = now;
  sheet.getRange(rowNumber, 1, 1, CRM_HEADERS.length).setValues([row]);

  return jsonResponse_({ success: true, message: "Lead updated successfully", leadId, rowNumber });
}

function ensureCRMHeaders_(sheet) {
  const currentHeaders = sheet.getRange(1, 1, 1, CRM_HEADERS.length).getValues()[0].map(h => String(h || "").trim());
  for (let i = 0; i < CRM_HEADERS.length; i++) {
    if (currentHeaders[i] && currentHeaders[i] !== CRM_HEADERS[i]) {
      throw new Error("Unexpected CRM header in column " + (i + 1) + ": " + currentHeaders[i]);
    }
  }
  sheet.getRange(1, 1, 1, CRM_HEADERS.length).setValues([CRM_HEADERS]);
}

function getByHeader_(row, headers, headerName) {
  const index = headers.indexOf(headerName);
  return index === -1 ? "" : (row[index] || "");
}

function normalizePhone_(phone) {
  return String(phone || "").replace(/\D/g, "");
}

function createLeadId_(timestamp, phoneNumber, fullName) {
  const raw = `${timestamp}_${phoneNumber}_${fullName}`;
  const digest = Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, raw, Utilities.Charset.UTF_8);
  return digest.map(byte => {
    const value = byte < 0 ? byte + 256 : byte;
    return ("0" + value.toString(16)).slice(-2);
  }).join("");
}

function clean_(value, maxLength) {
  if (value === null || value === undefined) return "";
  return String(value).trim().slice(0, maxLength || 500);
}

function jsonResponse_(data) {
  return ContentService.createTextOutput(JSON.stringify(data)).setMimeType(ContentService.MimeType.JSON);
}

function testSyncLandingLeadsToCRM() {
  syncLandingLeadsToCRM();
}

function createAutoSyncTrigger() {
  ScriptApp.getProjectTriggers().forEach(trigger => {
    if (trigger.getHandlerFunction() === "syncLandingLeadsToCRM") ScriptApp.deleteTrigger(trigger);
  });
  ScriptApp.newTrigger("syncLandingLeadsToCRM").timeBased().everyMinutes(1).create();
  Logger.log("Auto-sync trigger created: syncLandingLeadsToCRM every 1 minute");
}
