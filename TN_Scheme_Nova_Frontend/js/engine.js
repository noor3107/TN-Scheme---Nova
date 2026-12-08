/*
 * TN Scheme-Nova — Frontend engine
 * ---------------------------------
 * This file replaces the old Python/FastAPI backend.
 * Everything (scheme list, stats, eligibility check, document analysis)
 * now runs inside the browser using the data in js/schemes-data.js.
 */

(function () {
  "use strict";

  const ALL_SCHEMES = window.SCHEMES_DATA || [];

  // ---------- Helpers ----------

  function clone(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  function toBool(v) {
    if (typeof v === "boolean") return v;
    if (v === null || v === undefined) return null;
    if (typeof v === "string") {
      const x = v.toLowerCase();
      if (["yes", "true", "1"].includes(x)) return true;
      if (["no", "false", "0"].includes(x)) return false;
    }
    return Boolean(v);
  }

  function isBlank(v) {
    return v === null || v === undefined || v === "";
  }

  // Returns the first rule value that is set, for the given names
  function rule(scheme, ...names) {
    const r = scheme.rules || {};
    for (const n of names) {
      if (r[n] !== null && r[n] !== undefined) return r[n];
    }
    return null;
  }

  function loadRows(scope, q, category) {
    q = (q || "").toLowerCase();
    return ALL_SCHEMES.filter(function (s) {
      if (scope && s.scope !== scope) return false;
      if (category && s.category !== category) return false;
      if (q) {
        const hay = [s.name, s.short, s.category, s.audience, s.description, s.benefit]
          .map(function (x) { return x || ""; })
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    }).map(clone);
  }

  // ---------- Eligibility scoring ----------

  function evaluate(s, p) {
    const rules = s.rules || {};
    let score = 48;
    const reasons = [];
    const warnings = [];
    let hardFail = false;

    if (rules.manual) {
      score = 51;
      reasons.push("This scheme needs current official verification; your profile is being used for relevance ranking only.");
    }

    // Age
    let age = isBlank(p.age) ? null : parseInt(p.age, 10);
    if (Number.isNaN(age)) age = null;
    const minAge = rule(s, "minAge");
    const maxAge = rule(s, "maxAge");
    if (minAge !== null && age !== null) {
      if (age >= Number(minAge)) {
        score += 7;
        reasons.push("Age meets the listed minimum of " + minAge + ".");
      } else {
        hardFail = true;
        warnings.push("Listed minimum age is " + minAge + ".");
      }
    }
    if (maxAge !== null && age !== null) {
      if (age <= Number(maxAge)) {
        score += 7;
        reasons.push("Age is within the listed limit of " + maxAge + ".");
      } else {
        hardFail = true;
        warnings.push("Listed maximum age is " + maxAge + ".");
      }
    }

    // Gender
    const gender = p.gender;
    if (rules.gender && gender && gender !== "Prefer not to disclose") {
      if (rules.gender.includes(gender)) {
        score += 11;
        reasons.push("Gender eligibility condition appears to match.");
      } else {
        hardFail = true;
        warnings.push("Gender eligibility condition may not match.");
      }
    }

    // Tamil Nadu residence
    if (rules.resident === true && !isBlank(p.resident)) {
      if (toBool(p.resident)) {
        score += 7;
        reasons.push("Tamil Nadu residence condition appears to match.");
      } else {
        hardFail = true;
        warnings.push("Tamil Nadu residence is required by the encoded criteria.");
      }
    }

    // Community / social category
    const communities = rules.community || rules.communities;
    const community = p.community;
    if (communities && community && community !== "Prefer not to disclose") {
      const norm = function (x) {
        return String(x).toUpperCase().replace(/\//g, "").replace(/ /g, "");
      };
      const matched = communities.some(function (x) {
        return norm(community) === norm(x) || norm(community).includes(norm(x));
      });
      if (matched) {
        score += 13;
        reasons.push("Community / social-category condition appears to match.");
      } else {
        hardFail = true;
        warnings.push("Community / social-category condition may not match this scheme.");
      }
    }

    // Disability
    if (rules.disability === true && !isBlank(p.disability)) {
      if (toBool(p.disability)) {
        score += 11;
        reasons.push("Disability-related condition appears to match.");
      } else {
        hardFail = true;
        warnings.push("This scheme is intended for eligible differently abled beneficiaries or qualifying caregivers.");
      }
    }

    // Income
    let income = isBlank(p.income) ? null : parseFloat(p.income);
    if (Number.isNaN(income)) income = null;
    const maxIncome = rule(s, "maxIncome", "incomeMax");
    if (maxIncome && income !== null) {
      if (income <= Number(maxIncome)) {
        score += 7;
        reasons.push("Income appears to be within the encoded limit.");
      } else {
        hardFail = true;
        warnings.push("Income appears above the encoded limit.");
      }
    }

    // Education
    const minEdu = rule(s, "minEducation", "minEdu");
    if (minEdu !== null && !isBlank(p.educationLevel)) {
      let edu = parseInt(p.educationLevel, 10);
      if (Number.isNaN(edu)) edu = 0;
      if (edu >= Number(minEdu)) {
        score += 6;
        reasons.push("Education condition appears to match.");
      } else {
        hardFail = true;
        warnings.push("Minimum education condition may not be met.");
      }
    }

    // Experience
    const minExp = rule(s, "minExperience", "minExp");
    if (minExp !== null && !isBlank(p.experience)) {
      let yrs = parseFloat(p.experience);
      if (Number.isNaN(yrs)) yrs = 0;
      if (yrs >= Number(minExp)) {
        score += 6;
        reasons.push("Relevant experience condition appears to match.");
      } else {
        hardFail = true;
        warnings.push("Required experience may not be met.");
      }
    }

    // Keyword relevance
    const hay = ["need", "business", "occupation", "stage", "businessSector", "maritalStatus", "rural", "student", "farmer"]
      .map(function (k) { return p[k] === undefined || p[k] === null ? "" : String(p[k]); })
      .join(" ")
      .toLowerCase();
    const keywords = (s.keywords || []).map(function (x) { return String(x).toLowerCase(); });
    const hits = keywords.filter(function (k) { return k && hay.includes(k); }).length;
    score += Math.min(13, hits * 3);
    if (hits) reasons.push("Your stated need or background is relevant to this scheme.");

    let status;
    if (hardFail) {
      score = Math.min(score, 38);
      status = "unlikely";
    } else if (score >= 72) {
      status = "strong";
    } else if (score >= 55) {
      status = "possible";
    } else {
      status = "verify";
    }

    return {
      status: status,
      score: Math.round(Math.max(0, Math.min(100, score))),
      reasons: reasons.slice(0, 7),
      warnings: warnings.slice(0, 7)
    };
  }

  // ---------- Recommended documents ----------

  function recommendedDocuments(s) {
    const rules = s.rules || {};
    const text = ((s.name || "") + " " + (s.category || "") + " " + (s.audience || "") + " " + (s.keywords || []).join(" ")).toLowerCase();
    const has = function (list) { return list.some(function (k) { return text.includes(k); }); };
    const docs = [];
    const add = function (name, purpose) {
      if (!docs.some(function (d) { return d.name === name; })) docs.push({ name: name, purpose: purpose });
    };

    add("Government photo ID / age proof", "Helps pre-fill name, date of birth or age and gender when printed on the document.");

    if (rules.resident || text.includes("tamil nadu")) {
      add("Residence / nativity proof or family ration card", "Helps verify Tamil Nadu residence or family-address information when relevant.");
    }
    if (rules.community || rules.communities || has(["sc/st", "sc ", "st ", "bc", "mbc", "minority", "community", "tribal"])) {
      add("Community / social-category certificate", "Recommended when eligibility depends on SC, ST, BC, BCM, MBC/DNC, minority or another notified category.");
    }
    if (rule(s, "maxIncome", "incomeMax") || has(["income", "weaker", "scholarship", "pension", "welfare"])) {
      add("Income certificate", "Helps pre-fill annual family income where an income ceiling or priority condition applies.");
    }
    if (rule(s, "minEducation", "minEdu") !== null || has(["student", "scholarship", "education", "college", "school"])) {
      add("Education / marksheet / bonafide certificate", "Helps pre-fill qualification, study level or institution-related information.");
    }
    if (rules.disability || has(["disabled", "disability", "differently abled"])) {
      add("Disability certificate / UDID", "Helps confirm disability-related eligibility fields when applicable.");
    }
    if (rule(s, "minExperience", "minExp") !== null || has(["artisan", "trade", "experience", "craft"])) {
      add("Trade / experience certificate", "Helps pre-fill experience or occupation details for skill- or trade-based schemes.");
    }
    if (s.scope === "entrepreneur" || has(["enterprise", "business", "startup", "msme", "loan", "subsidy"])) {
      add("Business / project document", "Project report, Udyam details, quotation or existing-business proof can help capture business stage, sector and funding need.");
    }
    if (has(["farmer", "agriculture", "horticulture", "crop", "irrigation"])) {
      add("Farmer / land record", "Patta, chitta or another relevant farmer/land record can help capture farming context where required.");
    }
    if (has(["widow", "marriage", "girl child", "family"])) {
      add("Relevant family-status certificate", "Use only when the scheme specifically depends on marital, widow, guardian or family-status information.");
    }
    return docs.slice(0, 7);
  }

  function withDocs(s) {
    s.recommended_documents = recommendedDocuments(s);
    return s;
  }

  // ---------- Document analysis ----------

  function classifyDocument(name, text) {
    const x = (name + " " + text.slice(0, 1500)).toLowerCase();
    const has = function (list) { return list.some(function (k) { return x.includes(k); }); };
    if (has(["community certificate", "scheduled caste", "scheduled tribe", "backward class", "mbc", "dnc"])) return "Community / social-category document";
    if (x.includes("income certificate") || x.includes("annual income")) return "Income document";
    if (has(["disability certificate", "udid", "differently abled"])) return "Disability document";
    if (has(["mark sheet", "marksheet", "bonafide", "degree", "diploma", "school", "college"])) return "Education document";
    if (has(["ration card", "family card", "nativity", "residence certificate"])) return "Residence / family document";
    if (has(["udyam", "project report", "gstin", "enterprise", "quotation"])) return "Business / enterprise document";
    return "Identity / supporting document";
  }

  function parseProfile(text) {
    const low = text.replace(/\s+/g, " ").toLowerCase();
    const out = {};
    const src = {};
    let m;

    // Age, or age from date of birth
    m = low.match(/\bage\s*[:\-]?\s*(\d{1,3})\b/);
    if (m) {
      const a = parseInt(m[1], 10);
      if (a >= 1 && a <= 120) {
        out.age = a;
        src.age = "Printed age";
      }
    }
    if (!("age" in out)) {
      m = low.match(/(?:date of birth|dob)\s*[:\-]?\s*(\d{1,2})[\-\/.](\d{1,2})[\-\/.](\d{4})/);
      if (m) {
        const d = parseInt(m[1], 10);
        const mo = parseInt(m[2], 10);
        const y = parseInt(m[3], 10);
        const dob = new Date(y, mo - 1, d);
        if (dob.getFullYear() === y && dob.getMonth() === mo - 1 && dob.getDate() === d) {
          const today = new Date();
          let age = today.getFullYear() - y;
          if (today.getMonth() + 1 < mo || (today.getMonth() + 1 === mo && today.getDate() < d)) age -= 1;
          out.age = age;
          src.age = "Date of birth";
        }
      }
    }

    // Gender
    if (/\bfemale\b|\bwoman\b/.test(low)) {
      out.gender = "Female";
      src.gender = "Printed gender";
    } else if (/\btransgender\b/.test(low)) {
      out.gender = "Transgender";
      src.gender = "Printed gender";
    } else if (/\bmale\b|\bman\b/.test(low)) {
      out.gender = "Male";
      src.gender = "Printed gender";
    }

    // Community
    const communityPatterns = [
      ["SC", /scheduled caste|\bsc\b/],
      ["ST", /scheduled tribe|\bst\b/],
      ["MBC/DNC", /mbc\s*\/?\s*dnc|most backward|denotified/],
      ["BCM", /backward class muslim|\bbcm\b/],
      ["BC", /backward class|\bbc\b/],
      ["Minority", /minority community/]
    ];
    for (const [val, pat] of communityPatterns) {
      if (pat.test(low)) {
        out.community = val;
        src.community = "Community document text";
        break;
      }
    }

    if (low.includes("tamil nadu") || low.includes("tamilnadu")) {
      out.resident = "Yes";
      src.resident = "Tamil Nadu address / document text";
    }
    if (["disability certificate", "person with disability", "differently abled", "udid"].some(function (k) { return low.includes(k); })) {
      out.disability = "Yes";
      src.disability = "Disability-related document text";
    }

    // Income
    m = low.match(/(?:annual|family|total)?\s*income[^\d]{0,25}(?:rs\.?|₹)?\s*([\d,]{4,12})/);
    if (m) {
      const n = parseInt(m[1].replace(/,/g, ""), 10);
      if (!Number.isNaN(n)) {
        out.income = n;
        src.income = "Printed income";
      }
    }

    // Education
    const higher = ["degree", "b.e", "b.tech", "bsc", "b.sc", "ba ", "b.a", "bcom", "diploma", "iti", "higher secondary", "hsc", "12th"];
    const degree = ["degree", "b.e", "b.tech", "bsc", "b.sc", "b.a", "bcom"];
    if (higher.some(function (k) { return low.includes(k); })) {
      out.educationLevel = degree.some(function (k) { return low.includes(k); }) ? "4" : "3";
      src.educationLevel = "Education document text";
    } else if (["10th", "sslc", "8th", "ninth"].some(function (k) { return low.includes(k); })) {
      out.educationLevel = "1";
      src.educationLevel = "Education document text";
    }

    // Occupation hints
    if (["farmer", "agriculturist", "patta", "chitta"].some(function (k) { return low.includes(k); })) {
      out.occupation = "Farmer";
      out.farmer = "Yes";
      src.occupation = "Farming document text";
    }
    if (["student", "bonafide", "college", "school"].some(function (k) { return low.includes(k); })) {
      out.student = "Yes";
      src.student = "Education document text";
    }
    if (["udyam", "enterprise", "proprietor", "business", "gstin"].some(function (k) { return low.includes(k); })) {
      out.occupation = "Self-employed";
      src.occupation = "Business document text";
    }

    return { profile: out, sources: src };
  }

  // Reads text from a text-based PDF using pdf.js (loaded from CDN)
  async function readPdfText(file) {
    if (!window.pdfjsLib) return "";
    try {
      window.pdfjsLib.GlobalWorkerOptions.workerSrc =
        "https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.worker.min.js";
      const buffer = await file.arrayBuffer();
      const pdf = await window.pdfjsLib.getDocument({ data: buffer }).promise;
      const pages = Math.min(pdf.numPages, 25);
      const parts = [];
      for (let i = 1; i <= pages; i++) {
        const page = await pdf.getPage(i);
        const content = await page.getTextContent();
        parts.push(content.items.map(function (it) { return it.str; }).join(" "));
      }
      return parts.join("\n");
    } catch (e) {
      console.error(e);
      return "";
    }
  }

  async function analyzeDocuments(formData) {
    const files = formData.getAll("files");
    const ocrTexts = formData.getAll("ocr_texts");
    if (!files.length) throw new Error("Add at least one document or camera capture.");

    const combined = [];
    const docs = [];
    const list = files.slice(0, 12);

    for (let i = 0; i < list.length; i++) {
      const f = list[i];
      const name = f.name || "document-" + (i + 1);
      const type = (f.type || "").toLowerCase();
      const lowerName = name.toLowerCase();
      let text = "";

      if (type.includes("pdf") || lowerName.endsWith(".pdf")) {
        text = await readPdfText(f);
      } else if (type.startsWith("text/") || lowerName.endsWith(".txt") || lowerName.endsWith(".csv")) {
        text = await f.text();
      }
      if (i < ocrTexts.length && String(ocrTexts[i]).trim()) {
        text += "\n" + ocrTexts[i];
      }

      combined.push(text);
      docs.push({
        name: name,
        type: classifyDocument(name, text),
        characters_read: text.trim().length,
        status: text.trim() ? "read" : "needs-manual-review"
      });
    }

    const parsed = parseProfile(combined.join("\n"));
    return {
      profile: parsed.profile,
      field_sources: parsed.sources,
      documents: docs,
      privacy: "Documents are processed in your browser and are not uploaded or stored.",
      note: "Extracted values are suggestions. Review and correct every field before eligibility checking."
    };
  }

  // ---------- "API" routes (same paths the old backend had) ----------

  async function handle(path, opts) {
    opts = opts || {};
    const url = new URL(path, "http://local");
    const route = url.pathname;
    const params = url.searchParams;
    const method = (opts.method || "GET").toUpperCase();

    if (route === "/api/stats") {
      return {
        total: ALL_SCHEMES.length,
        entrepreneur: ALL_SCHEMES.filter(function (s) { return s.scope === "entrepreneur"; }).length,
        tn: ALL_SCHEMES.filter(function (s) { return s.scope === "tn"; }).length,
        categories: new Set(ALL_SCHEMES.map(function (s) { return s.category; })).size
      };
    }

    if (route === "/api/schemes") {
      const limit = parseInt(params.get("limit") || "500", 10);
      const data = loadRows(params.get("scope"), params.get("q"), params.get("category")).map(withDocs);
      return { count: data.length, items: data.slice(0, limit) };
    }

    if (route.startsWith("/api/schemes/")) {
      const id = decodeURIComponent(route.slice("/api/schemes/".length));
      const found = loadRows().find(function (s) { return s.id === id; });
      if (!found) throw new Error("Scheme not found");
      return withDocs(found);
    }

    if (route === "/api/eligibility/check" && method === "POST") {
      const req = JSON.parse(opts.body || "{}");
      const profile = req.profile || {};
      const items = loadRows(req.scope);

      if (req.scheme_id) {
        const found = items.find(function (s) { return s.id === req.scheme_id; });
        if (!found) throw new Error("Scheme not found");
        return { scheme: withDocs(found), result: evaluate(found, profile) };
      }

      const ranked = items.map(function (s) {
        return { scheme: withDocs(s), result: evaluate(s, profile) };
      });
      ranked.sort(function (a, b) { return b.result.score - a.result.score; });
      return { count: ranked.length, matches: ranked.slice(0, 80) };
    }

    if (route === "/api/documents/analyze" && method === "POST") {
      return analyzeDocuments(opts.body);
    }

    throw new Error("Unknown route: " + route);
  }

  window.NovaEngine = { handle: handle, evaluate: evaluate, recommendedDocuments: recommendedDocuments };
})();
