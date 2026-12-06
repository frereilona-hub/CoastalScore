import { readFileSync } from "node:fs";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const inlineScripts = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)]
  .map((match) => match[1])
  .filter((source) => source.trim());

if (inlineScripts.length === 0) {
  throw new Error("No inline JavaScript found in index.html");
}

for (const [index, source] of inlineScripts.entries()) {
  try {
    new Function(source);
  } catch (error) {
    throw new Error("Inline script " + (index + 1) + " has a syntax error: " + error.message);
  }
}

const ids = [...html.matchAll(/\bid=["']([^"']+)["']/g)].map((match) => match[1]);
const duplicates = ids.filter((id, index) => ids.indexOf(id) !== index);
if (duplicates.length) {
  throw new Error("Duplicate HTML id(s): " + [...new Set(duplicates)].join(", "));
}

const references = [...html.matchAll(/getElementById\(['"]([^'"]+)['"]\)/g)].map((match) => match[1]);
const missing = [...new Set(references.filter((id) => !ids.includes(id)))];
if (missing.length) {
  throw new Error("Missing DOM element id(s): " + missing.join(", "));
}

for (const feature of ["loadDemoAddress", "loadDemoFinancialScenario", "requestFemaProxy", "saveCurrentProperty"]) {
  if (!html.includes(feature)) throw new Error("Expected feature is missing: " + feature);
}

console.log("CoastalScore validation passed: " + inlineScripts.length + " inline script(s), " + ids.length + " unique element id(s), and all literal DOM references resolved.");
