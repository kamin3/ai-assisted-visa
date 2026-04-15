export function extractFacts(message) {
  const text = message.toLowerCase();
  const facts = {};
  const targetCountry = extractTargetCountry(text);
  if (targetCountry) {
    facts.targetCountry = targetCountry;
    facts.isQatarVisaScope = targetCountry === "qatar";
    if (targetCountry !== "qatar") {
      facts.outOfScopeCountry = targetCountry;
    }
  }

  const nationalityMatch = text.match(/\b(from|nationality is|nationality:)\s+([a-zA-Z ]{2,40})/);
  if (nationalityMatch) {
    facts.nationality = nationalityMatch[2].trim();
  }

  if (text.includes("tourism") || text.includes("tourist") || text.includes("holiday")) {
    facts.purposeOfVisit = "tourism";
  } else if (text.includes("business") || text.includes("meeting") || text.includes("conference") || text.includes("work trip")) {
    facts.purposeOfVisit = "business";
  } else if (text.includes("family") || text.includes("relative") || text.includes("visit my")) {
    facts.purposeOfVisit = "family_visit";
  } else if (text.includes("medical") || text.includes("hospital") || text.includes("clinic") || text.includes("treatment")) {
    facts.purposeOfVisit = "medical_treatment";
  } else if (text.includes("transit") || text.includes("layover") || text.includes("connecting flight") || text.includes("stopover")) {
    facts.purposeOfVisit = "transit";
  }

  return facts;
}

export function recommendVisaTypes(visaTypes, facts) {
  const activeVisaTypes = visaTypes.filter((visaType) => visaType.status === "active");

  if (!facts.purposeOfVisit || facts.isQatarVisaScope === false) {
    return [];
  }

  return activeVisaTypes
    .filter((visaType) => {
      if (facts.purposeOfVisit === "tourism") {
        return visaType.code.includes("tourist");
      }
      if (facts.purposeOfVisit === "business") {
        return visaType.code.includes("business") || visaType.category === "business";
      }
      if (facts.purposeOfVisit === "family_visit") {
        return visaType.code.includes("family") || visaType.category === "family";
      }
      if (facts.purposeOfVisit === "medical_treatment") {
        return visaType.code.includes("medical") || visaType.category === "medical";
      }
      if (facts.purposeOfVisit === "transit") {
        return visaType.code.includes("transit") || visaType.category === "transit";
      }
      return false;
    })
    .map((visaType) => ({
      visaTypeId: visaType.id,
      code: visaType.code,
      name: visaType.name,
      reason: `Your purpose of visit is ${facts.purposeOfVisit}.`
    }));
}

function extractTargetCountry(text) {
  const patterns = [
    /\b(?:visa|entry permit)\s+(?:for|to)\s+([a-z][a-z ]{1,40})\b/,
    /\b(?:travel|travelling|traveling|visit|visiting|coming|entering|go|going|fly|flying)\s+(?:to|in)\s+([a-z][a-z ]{1,40})\b/
  ];

  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (!match) continue;
    const country = normalizeCountry(match[1]);
    if (country) return country;
  }

  if (/\bqatar\b|\bdoha\b/.test(text)) {
    return "qatar";
  }
  return null;
}

function normalizeCountry(value) {
  const clean = value
    .replace(/[?.!,].*$/, "")
    .replace(/\b(for|with|because|and|but|from|living|residing|as|on)\b.*$/, "")
    .trim();
  const aliases = {
    doha: "qatar",
    qatar: "qatar",
    germany: "germany",
    france: "france",
    "united states": "united states",
    usa: "united states",
    america: "united states",
    uk: "united kingdom",
    "united kingdom": "united kingdom",
    canada: "canada",
    australia: "australia",
    saudi: "saudi arabia",
    "saudi arabia": "saudi arabia",
    uae: "united arab emirates",
    "united arab emirates": "united arab emirates"
  };
  return aliases[clean] || null;
}
