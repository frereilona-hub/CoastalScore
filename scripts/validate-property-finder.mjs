import { readFileSync } from "node:fs";

const html = readFileSync(new URL("../property-finder.html", import.meta.url), "utf8");
const inlineScripts = [...html.matchAll(/<script\\b[^>]*>([\\s\\S]*?)<\\/script>/gi)]
  .map((match) => match[1])
  .filter((source) => source.trim());

if (inlineScripts.length === 0) {
  throw new Error("No inline JavaScript found in property-finder.html");
}

for (const [index, source] of inlineScripts.entries()) {
  try {
    new Function(source);
  } catch (error) {
    throw new Error("Property Finder inline script " + (index + 1) + " has a syntax error: " + error.message);
  }
}

const ids = [...html.matchAll(/\\bid=["']([^"']+)["']/g)].map((match) => match[1]);
const duplicates = ids.filter((id, index) => ids.indexOf(id) !== index);
if (duplicates.length) {
  throw new Error("Duplicate Property Finder HTML id(s): " + [...new Set(duplicates)].join(", "));
}

const references = [...html.matchAll(/getElementById\\(['"]([^'"]+)['"]\\)/g)].map((match) => match[1]);
const missing = [...new Set(references.filter((id) => !ids.includes(id)))];
if (missing.length) {
  throw new Error("Missing Property Finder DOM element id(s): " + missing.join(", "));
}

console.log("Property Finder validation passed: " + inlineScripts.length + " inline script(s), " + ids.length + " unique element id(s).");
