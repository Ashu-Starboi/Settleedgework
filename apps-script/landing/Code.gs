const ADMIN_EMAIL = "settleedge@gmail.com";
const LANDING_TAB_NAME = "SettleEdge Leads";
const ATTRIBUTION_HEADERS = [
  "Submission ID",
  "Test Flag",
  "Lead Source",
  "Landing Page",
  "GCLID",
  "GBRAID",
  "WBRAID",
  "Campaign ID",
  "Ad Group ID",
  "Keyword",
  "Match Type",
  "Device",
];

function doPost(e) {
  try {
    const data = JSON.parse((e && e.postData && e.postData.contents) || "{}");
    const lead = normalizeLead_(data);
    const validationError = validateLead_(lead);
    if (validationError) {
      return jsonResponse_({ success: false, recorded: false, message: validationError });
    }

    const sheet = getLandingSheet_();
    ensureAttributionHeaders_(sheet);

    if (findSubmissionRow_(sheet, lead.submissionId)) {
      return jsonResponse_({
        success: true,
        recorded: false,
        duplicate: true,
        submissionId: lead.submissionId,
      });
    }

    const leadScore = calculateLeadScore(lead);
    const leadGrade = getLeadGrade(leadScore, lead);
    const submittedAt = new Date();

    sheet.appendRow([
      submittedAt,
      lead.fullName,
      lead.phoneNumber,
      lead.city,
      lead.debtType,
      lead.outstandingAmount,
      lead.overdueStatus,
      lead.hardshipReason,
      leadScore,
      leadGrade,
      lead.submissionId,
      lead.testFlag,
      lead.leadSource,
      lead.landingPage,
      lead.gclid,
      lead.gbraid,
      lead.wbraid,
      lead.campaignId,
      lead.adGroupId,
      lead.keyword,
      lead.matchType,
      lead.device,
    ]);

    if (!lead.testFlag) {
      try {
        sendLeadEmail(lead, leadScore, leadGrade);
      } catch (emailError) {
        console.error("Lead recorded, but email notification failed: " + emailError);
      }
    }

    return jsonResponse_({
      success: true,
      recorded: true,
      duplicate: false,
      submissionId: lead.submissionId,
    });
  } catch (error) {
    console.error(error);
    return jsonResponse_({ success: false, recorded: false, message: String(error) });
  }
}

function normalizeLead_(data) {
  const fullName = clean_(data.fullName, 120);
  return {
    submissionId: clean_(data.submissionId, 100),
    testFlag: data.testFlag === true && /^CODEX\s/i.test(fullName),
    fullName: fullName,
    phoneNumber: clean_(data.phoneNumber || data.phone, 10),
    city: clean_(data.city, 120),
    debtType: clean_(data.debtType, 80),
    outstandingAmount: clean_(data.outstandingAmount, 20),
    overdueStatus: clean_(data.overdueStatus, 80),
    hardshipReason: clean_(data.hardshipReason, 120),
    leadSource: clean_(data.leadSource, 100),
    landingPage: clean_(data.landingPage, 1000),
    gclid: clean_(data.gclid, 500),
    gbraid: clean_(data.gbraid, 500),
    wbraid: clean_(data.wbraid, 500),
    campaignId: clean_(data.campaignId, 100),
    adGroupId: clean_(data.adGroupId, 100),
    keyword: clean_(data.keyword, 500),
    matchType: clean_(data.matchType, 30),
    device: clean_(data.device, 30),
  };
}

function validateLead_(lead) {
  if (!lead.submissionId) return "Missing submission identifier.";
  if (!lead.fullName || !lead.city || !lead.debtType || !lead.overdueStatus || !lead.hardshipReason) {
    return "Please complete all required fields.";
  }
  if (!/^[6-9]\d{9}$/.test(lead.phoneNumber)) return "Please enter a valid phone number.";
  const amount = Number(String(lead.outstandingAmount).replace(/\D/g, ""));
  if (!Number.isFinite(amount) || amount < 100000) return "Outstanding amount is not eligible.";
  if (lead.overdueStatus === "Not overdue") return "The payment must already be overdue.";
  return "";
}

function getLandingSheet_() {
  const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = spreadsheet.getSheetByName(LANDING_TAB_NAME);
  if (!sheet) throw new Error('Landing sheet "' + LANDING_TAB_NAME + '" was not found.');
  return sheet;
}

function ensureAttributionHeaders_(sheet) {
  const startColumn = 11;
  const current = sheet.getRange(1, startColumn, 1, ATTRIBUTION_HEADERS.length).getDisplayValues()[0];
  for (let i = 0; i < ATTRIBUTION_HEADERS.length; i++) {
    const found = clean_(current[i], 100);
    if (found && found !== ATTRIBUTION_HEADERS[i]) {
      throw new Error("Unexpected header in column " + (startColumn + i) + ": " + found);
    }
  }
  sheet.getRange(1, startColumn, 1, ATTRIBUTION_HEADERS.length).setValues([ATTRIBUTION_HEADERS]);
}

function findSubmissionRow_(sheet, submissionId) {
  if (sheet.getLastRow() < 2) return 0;
  const match = sheet
    .getRange(2, 11, sheet.getLastRow() - 1, 1)
    .createTextFinder(submissionId)
    .matchEntireCell(true)
    .findNext();
  return match ? match.getRow() : 0;
}

function clean_(value, maxLength) {
  if (value === null || value === undefined) return "";
  return String(value).trim().slice(0, maxLength || 500);
}

function calculateLeadScore(data) {
  let score = 0;
  if (["Credit card", "Personal loan", "NBFC loan", "Multiple loans"].indexOf(data.debtType) !== -1) score += 2;

  const amount = Number(String(data.outstandingAmount).replace(/\D/g, ""));
  if (amount >= 200000 && amount <= 1000000) score += 3;
  else if (amount >= 100000 && amount < 200000) score += 1;
  else if (amount > 1000000) score += 2;

  if (data.overdueStatus === "More than 180 days" || data.overdueStatus === "90–180 days") score += 3;
  else if (data.overdueStatus === "60–90 days") score += 2;
  else if (data.overdueStatus === "30–60 days") score += 1;

  if (["Job loss", "Business loss", "Salary reduction", "Medical or family emergency", "Multiple loan burden"].indexOf(data.hardshipReason) !== -1) score += 2;
  return score;
}

function getLeadGrade(score, data) {
  const amount = Number(String(data.outstandingAmount).replace(/\D/g, ""));
  if (data.overdueStatus === "Not overdue" || amount < 50000) return "Low Priority";
  if (score >= 8) return "A-Grade: Call Immediately";
  if (score >= 5) return "B-Grade: Follow Up";
  return "Low Priority";
}

function sendLeadEmail(data, leadScore, leadGrade) {
  const subject = "New SettleEdge lead: " + data.fullName + " (Grade " + leadGrade + ")";
  const body = [
    "A new lead was recorded.",
    "",
    "Name: " + data.fullName,
    "Phone: " + data.phoneNumber,
    "City: " + data.city,
    "Debt type: " + data.debtType,
    "Outstanding amount: " + data.outstandingAmount,
    "Overdue status: " + data.overdueStatus,
    "Hardship reason: " + data.hardshipReason,
    "Lead score: " + leadScore,
    "Lead grade: " + leadGrade,
    "Submission ID: " + data.submissionId,
  ].join("\n");
  MailApp.sendEmail(ADMIN_EMAIL, subject, body);
}

function jsonResponse_(payload) {
  return ContentService.createTextOutput(JSON.stringify(payload)).setMimeType(ContentService.MimeType.JSON);
}

function testDoPost() {
  return doPost({
    postData: {
      contents: JSON.stringify({
        submissionId: "codex-manual-" + Date.now(),
        testFlag: true,
        fullName: "CODEX Controlled Test",
        phoneNumber: "9999999999",
        city: "Test City",
        debtType: "Credit Card",
        outstandingAmount: "250000",
        overdueStatus: "90–180 days",
        hardshipReason: "Job loss",
        leadSource: "controlled_test",
      }),
    },
  });
}
