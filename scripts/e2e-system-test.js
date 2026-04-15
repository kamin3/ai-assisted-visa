const baseUrl = process.env.TEST_BASE_URL || "http://127.0.0.1:3000";

const fixtures = [
  {
    id: "visa_business",
    code: "business_visa",
    name: { en: "Business Visa", ar: "تأشيرة أعمال" },
    description: {
      en: "For meetings, conferences, and short business trips.",
      ar: "للاجتماعات والمؤتمرات ورحلات العمل القصيرة."
    },
    category: "business",
    status: "active",
    flowPath: "examples/business-visa.flow.json"
  },
  {
    id: "visa_family",
    code: "family_visit_visa",
    name: { en: "Family Visit Visa", ar: "تأشيرة زيارة عائلية" },
    description: {
      en: "For visiting a family member or relative.",
      ar: "لزيارة أحد أفراد العائلة أو الأقارب."
    },
    category: "family",
    status: "active",
    flowPath: "examples/family-visit-visa.flow.json"
  },
  {
    id: "visa_medical",
    code: "medical_treatment_visa",
    name: { en: "Medical Treatment Visa", ar: "تأشيرة علاج طبي" },
    description: {
      en: "For medical appointments, treatment, or hospital visits.",
      ar: "للمواعيد الطبية أو العلاج أو زيارة المستشفى."
    },
    category: "medical",
    status: "active",
    flowPath: "examples/medical-visa.flow.json"
  },
  {
    id: "visa_transit",
    code: "transit_visa",
    name: { en: "Transit Visa", ar: "تأشيرة عبور" },
    description: {
      en: "For short stopovers and connecting flights through Qatar.",
      ar: "للتوقف القصير ورحلات المتابعة عبر قطر."
    },
    category: "transit",
    status: "active",
    flowPath: "examples/transit-visa.flow.json"
  }
];

const results = [];

await main();

async function main() {
  await expectOk("health", api("/api/health"));
  await ensureVisaTypes();

  const germany = await recommend("out-of-scope Germany", "I need a visa for Germany for tourism.");
  expect((germany.recommendations || []).length === 0, "out-of-scope country has no recommendations");
  const germanyReply = germany.messages?.find((item) => item.sender === "assistant")?.message || "";
  expect(germanyReply.toLowerCase().includes("qatar"), "out-of-scope reply keeps Qatar context");
  expect(!germanyReply.toLowerCase().includes("tourist visa"), "out-of-scope reply does not recommend tourist visa");

  const business = await recommend("business", "I am from India, living in Qatar, and coming for a business meeting.");
  expectRecommendation("business active recommendation", business, "visa_business", true);
  const businessMemory = await api(`/api/conversations/${business.sessionId}/memory`);
  expect(businessMemory.memory.summary.includes("purpose: business"), "memory captures business purpose");
  expect(businessMemory.memory.recentTurns.length >= 3, "memory keeps recent turns");

  const family = await recommend("family", "I am from Jordan, living in Qatar, and I want to visit my family.");
  expectRecommendation("family active recommendation", family, "visa_family", true);

  const selected = await selectVisa(family.sessionId, "visa_family");
  expect(selected.currentAgent === "visa_specific", "family handoff agent");
  expect(selected.currentState?.id === "travel_party", "family asks travel party first");
  const familyParty = await submitState(selected.applicationId, "travel_party", {
    travel_party: "alone"
  });
  expect(familyParty.currentState?.id === "collect_family_visit", "family flow start state");

  const medical = await recommend("medical", "I am from Oman, living in Muscat, and coming to Qatar for hospital treatment.");
  expectRecommendation("medical active recommendation", medical, "visa_medical", true);
  const selectedMedical = await selectVisa(medical.sessionId, "visa_medical");
  expect(selectedMedical.currentState?.id === "travel_party", "medical asks travel party first");
  const medicalParty = await submitState(selectedMedical.applicationId, "travel_party", {
    travel_party: "with_dependents",
    dependent_count: "2",
    dependent_names: "Sara, Omar"
  });
  expect(medicalParty.currentState?.id === "collect_medical_visit", "medical flow starts after party intake");
  const medicalDetails = await submitState(selectedMedical.applicationId, "collect_medical_visit", {
    hospital_name: "Hamad Medical Corporation",
    appointment_reference: "MED-123"
  });
  expect(medicalDetails.currentState?.id === "upload_passport", "medical reaches passport upload");
  const medicalUpload = await uploadPassport(selectedMedical.applicationId);
  expect(medicalUpload.currentState?.id === "upload_dependent_passport_0", "medical asks first dependent passport");
  const firstDependentUpload = await uploadDocument(selectedMedical.applicationId, "dependent_passport", "sara-passport.jpg");
  expect(firstDependentUpload.currentState?.id === "upload_dependent_passport_1", "medical asks second dependent passport");
  const secondDependentUpload = await uploadDocument(selectedMedical.applicationId, "dependent_passport", "omar-passport.jpg");
  expect(secondDependentUpload.currentState?.id === "collect_medical_accommodation", "medical reaches accommodation after dependent passports");
  expect(hasSubFields(secondDependentUpload.currentState, "accommodation_option", "hotel_near_hospital"), "medical accommodation has hotel subfields");
  const medicalAccommodation = await submitState(selectedMedical.applicationId, "collect_medical_accommodation", {
    accommodation_option: "hotel_near_hospital",
    hotel_booking_reference: "HOTEL-MED-789"
  });
  expect(medicalAccommodation.status === "submitted", "medical accommodation completes flow");
  const applications = await api("/api/applications");
  const savedMedical = applications.applications.find((application) => application.id === selectedMedical.applicationId);
  expect(savedMedical?.travelParty?.dependentCount === 2, "application saved dependent count");
  expect(savedMedical?.dependents?.every((dependent) => dependent.passportUploaded), "application saved dependent passports");

  const transit = await recommend("transit", "I have a connecting flight and a long layover in Doha.");
  expectRecommendation("transit active recommendation", transit, "visa_transit", true);
  const selectedTransit = await selectVisa(transit.sessionId, "visa_transit");
  expect(selectedTransit.currentState?.id === "travel_party", "transit asks travel party first");
  await submitState(selectedTransit.applicationId, "travel_party", { travel_party: "alone" });
  const transitDetails = await submitState(selectedTransit.applicationId, "collect_transit_details", {
    layover_hours: "12",
    onward_ticket_reference: "QR-ONWARD-321"
  });
  expect(transitDetails.currentState?.id === "collect_transit_accommodation", "transit reaches accommodation");
  expect(hasSubFields(transitDetails.currentState, "accommodation_option", "airport_hotel"), "transit accommodation has airport hotel subfields");

  const tourist = await recommend("tourist", "I am from India, living in Qatar, and coming for tourism.");
  expectRecommendation("tourist active recommendation", tourist, "visa_tourist", true);
  const selectedTourist = await selectVisa(tourist.sessionId, "visa_tourist");
  expect(selectedTourist.currentState?.id === "travel_party", "tourist asks travel party first");
  await submitState(selectedTourist.applicationId, "travel_party", { travel_party: "alone" });
  const tripDetails = await submitState(selectedTourist.applicationId, "collect_trip_intent", {
    purpose_of_visit: "tourism",
    planned_arrival_date: "2026-06-01",
    stay_duration_days: "7"
  });
  expect(tripDetails.currentState?.id === "upload_passport", "tourist reaches passport upload");
  expect(tripDetails.currentState?.type === "document", "passport step is document state");
  const upload = await uploadPassport(selectedTourist.applicationId);
  expect(upload.documentStatus === "uploaded", "passport upload accepted");
  expect(upload.fromStateId === "upload_passport", "passport upload from state");
  expect(upload.currentState?.id === "select_accommodation_option", "branch resolves to accommodation question");
  expect(upload.currentState?.type === "form", "accommodation question is applicant-facing form");
  expect(hasSubFields(upload.currentState, "accommodation_option", "hosted_by_family_or_friend"), "tourist accommodation has host subfields");
  const touristAccommodation = await submitState(selectedTourist.applicationId, "select_accommodation_option", {
    accommodation_option: "hosted_by_family_or_friend",
    host_email: "host@example.com",
    host_relationship: "friend"
  });
  expect(touristAccommodation.status === "submitted", "tourist accommodation completes flow");

  await patch("/api/visa-types/visa_business", { status: "inactive" });
  const inactiveBusiness = await recommend(
    "business after deactivation",
    "I am from India, living in Qatar, and coming for a business meeting."
  );
  expectRecommendation("business inactive recommendation removed", inactiveBusiness, "visa_business", false);
  const inactiveReply = inactiveBusiness.messages?.find((item) => item.sender === "assistant")?.message || "";
  expect(!inactiveReply.toLowerCase().includes("business visa"), "inactive reply does not recommend business visa");

  const visaTypes = await api("/api/visa-types");
  const businessVisa = visaTypes.visaTypes.find((visaType) => visaType.id === "visa_business");
  expect(businessVisa?.status === "inactive", "business visa status inactive");

  await patch("/api/visa-types/visa_medical", { status: "inactive" });
  const inactiveMedical = await recommend(
    "medical after deactivation",
    "I am coming to Qatar for hospital treatment."
  );
  expectRecommendation("medical inactive recommendation removed", inactiveMedical, "visa_medical", false);
  const inactiveMedicalReply = inactiveMedical.messages?.find((item) => item.sender === "assistant")?.message || "";
  expect(!inactiveMedicalReply.toLowerCase().includes("medical treatment visa"), "inactive reply does not recommend medical visa");

  console.log(JSON.stringify({ ok: true, results }, null, 2));
}

async function ensureVisaTypes() {
  const existing = await api("/api/visa-types");
  for (const fixture of fixtures) {
    const found = existing.visaTypes.find((visaType) => visaType.id === fixture.id);
    if (found) {
      await patch(`/api/visa-types/${fixture.id}`, fixture);
      results.push({ step: `updated ${fixture.code}`, ok: true });
    } else {
      await post("/api/visa-types", fixture);
      results.push({ step: `added ${fixture.code}`, ok: true });
    }
  }
}

async function recommend(label, message) {
  const session = await post("/api/conversations", { language: "en" });
  const greeting = session.messages?.[0]?.message || "";
  expect(greeting.startsWith("Hello, I am Hayyat."), `${label} greeting first`);

  const response = await post(`/api/conversations/${session.sessionId}/messages`, { message });
  results.push({
    step: `${label} bot reply`,
    ok: true,
    reply: response.messages?.find((item) => item.sender === "assistant")?.message,
    recommendations: response.recommendations?.map((item) => item.code)
  });
  return { sessionId: session.sessionId, ...response };
}

async function selectVisa(sessionId, visaTypeId) {
  const response = await post(`/api/conversations/${sessionId}/select-visa`, { visaTypeId });
  results.push({
    step: `selected ${visaTypeId}`,
    ok: true,
    currentAgent: response.currentAgent,
    currentState: response.currentState?.id
  });
  return response;
}

async function submitState(applicationId, stateId, payload) {
  const response = await post(`/api/applications/${applicationId}/state/${stateId}/submit`, { payload });
  results.push({
    step: `submitted ${stateId}`,
    ok: true,
    currentState: response.currentState?.id
  });
  return response;
}

async function uploadPassport(applicationId) {
  return uploadDocument(applicationId, "passport", "passport-sample.jpg");
}

async function uploadDocument(applicationId, documentType, fileName) {
  const response = await post(`/api/applications/${applicationId}/documents`, {
    documentType,
    fileName,
    contentType: "image/jpeg",
    size: 12345,
    dataUrl: "data:image/jpeg;base64,ZmFrZS1wYXNzcG9ydA=="
  });
  results.push({
    step: `uploaded ${documentType}`,
    ok: true,
    documentStatus: response.documentStatus,
    toStateId: response.toStateId
  });
  return response;
}

function expectRecommendation(step, response, visaTypeId, shouldExist) {
  const found = response.recommendations?.some((item) => item.visaTypeId === visaTypeId) || false;
  expect(found === shouldExist, step);
}

function hasSubFields(state, parentField, value) {
  const field = state?.fields?.find((item) => item.key === parentField);
  return Boolean(field?.subFields?.some((group) => group.showWhen?.equals === value && group.fields?.length));
}

async function api(path) {
  const response = await fetch(`${baseUrl}${path}`);
  return parseResponse(response, path);
}

async function post(path, payload) {
  const response = await fetch(`${baseUrl}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload)
  });
  return parseResponse(response, path);
}

async function patch(path, payload) {
  const response = await fetch(`${baseUrl}${path}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload)
  });
  return parseResponse(response, path);
}

async function parseResponse(response, path) {
  const body = await response.json();
  if (!response.ok) {
    throw new Error(`${path} failed with ${response.status}: ${JSON.stringify(body)}`);
  }
  return body;
}

async function expectOk(step, promise) {
  await promise;
  results.push({ step, ok: true });
}

function expect(condition, step) {
  if (!condition) {
    throw new Error(`Assertion failed: ${step}`);
  }
  results.push({ step, ok: true });
}
