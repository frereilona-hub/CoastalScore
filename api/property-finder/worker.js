/**
 * CoastalScore Property Finder — Cloudflare Worker
 *
 * POST /api/property-finder/resolve
 * Body: { listingUrl: string, addressCandidate?: string }
 *
 * This adapter NEVER scrapes Zillow. It accepts a Zillow listing URL, optionally
 * reads an address-shaped slug already present in that URL, then verifies an
 * exact address against Miami-Dade's public Property Appraiser GIS service.
 * Zillow listing data/API access requires separate approval/licensing.
 */

const GIS_BASE =
  "https://gisfs.miamidade.gov/mdarcgis/rest/services/MD_PA_PropertySearch/MapServer";

const ALLOWED_ORIGINS = new Set([
  "https://frereilona-hub.github.io",
  "http://localhost:8788",
  "http://127.0.0.1:8788"
]);

function json(data, status = 200, origin = "") {
  const headers = {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "access-control-allow-methods": "POST, OPTIONS",
    "access-control-allow-headers": "content-type",
    "vary": "Origin"
  };
  if (origin && ALLOWED_ORIGINS.has(origin)) headers["access-control-allow-origin"] = origin;
  return new Response(status === 204 ? null : JSON.stringify(data, null, 2), { status, headers });
}

function extractZillowSlugAddress(listingUrl) {
  const url = new URL(listingUrl);
  const parts = url.pathname.split("/").filter(Boolean);
  const index = parts.findIndex(part => part.toLowerCase() === "homedetails");
  if (index < 0 || !parts[index + 1]) return null;

  let slug = decodeURIComponent(parts[index + 1])
    .replace(/_zpid$/i, "")
    .replace(/-\d+$/i, "");

  // Zillow slugs commonly append city/state/ZIP after the street address.
  slug = slug.replace(
    /-(?:miami-beach|north-miami-beach|coral-gables|north-miami|south-miami|miami|hialeah|doral|homestead|aventura|sunny-isles-beach|key-biscayne|cutler-bay|pinecrest|surfside|bal-harbour|bay-harbor-islands|opa-locka|miami-gardens|sweetwater|west-miami|south-miami-heights)-fl-\d{5}$/i,
    ""
  );
  const candidate = slug.replace(/-/g, " ").replace(/\s+/g, " ").trim();
  return candidate && /^\d/.test(candidate) ? candidate : null;
}

function safeAddress(value) {
  if (typeof value !== "string") return null;
  let clean = value.trim().replace(/\s+/g, " ");
  if (!clean || clean.length > 160 || /[<>\u0000-\u001f]/.test(clean)) return null;
  clean = clean.replace(/,\s*(?:Miami Beach|North Miami Beach|Coral Gables|North Miami|South Miami|Miami|Hialeah|Doral|Homestead|Aventura|Sunny Isles Beach|Key Biscayne|Cutler Bay|Pinecrest|Surfside|Bal Harbour|Bay Harbor Islands|Opa Locka|Miami Gardens|Sweetwater|West Miami)\s*,?\s*FL(?:\s+\d{5})?$/i, "");
  clean = clean.replace(/,\s*FL\s+\d{5}$/i, "");
  return clean.trim();
}

async function queryArcGIS(layer, where, outFields) {
  const endpoint = new URL(`${GIS_BASE}/${layer}/query`);
  endpoint.search = new URLSearchParams({
    where,
    outFields,
    returnGeometry: "false",
    resultRecordCount: "5",
    f: "json"
  }).toString();

  const response = await fetch(endpoint.toString(), {
    headers: { "accept": "application/json" },
    signal: AbortSignal.timeout(10000)
  });
  if (!response.ok) throw new Error("county_gis_unavailable");
  const payload = await response.json();
  if (payload.error) throw new Error("county_gis_query_failed");
  return payload.features || [];
}

function sqlString(value) {
  return value.replace(/'/g, "''");
}

async function resolve(request) {
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object") {
    return { status: "invalid_request", message: "Le corps JSON est invalide." };
  }

  let listing;
  try {
    listing = new URL(String(body.listingUrl || ""));
  } catch {
    return { status: "invalid_url", message: "Collez une URL d'annonce complète." };
  }

  if (listing.protocol !== "https:" || !["zillow.com", "www.zillow.com"].includes(listing.hostname)) {
    return {
      status: "unsupported_source",
      message: "Pour cette première version, seuls les liens HTTPS de Zillow sont acceptés."
    };
  }

  const manualAddress = safeAddress(body.addressCandidate);
  const slugAddress = extractZillowSlugAddress(listing.toString());
  const addressCandidate = manualAddress || slugAddress;

  if (!addressCandidate) {
    return {
      status: "needs_address",
      source: "Zillow",
      message: "Le lien Zillow ne contient pas d'adresse exploitable. Saisissez l'adresse affichée sur l'annonce pour rechercher la parcelle officielle.",
      listingUrl: listing.toString()
    };
  }

  const where = `UPPER(TRUE_SITE_ADDR) = UPPER('${sqlString(addressCandidate)}')`;
  const addressFeatures = await queryArcGIS(0, where, "FOLIO,TRUE_SITE_ADDR,CONDO_FLAG,PARENT_FOLIO");

  if (addressFeatures.length === 0) {
    return {
      status: "needs_confirmation",
      source: "Miami-Dade Property Appraiser GIS",
      addressCandidate,
      message: "Aucune correspondance exacte n'a été trouvée dans la couche d'adresses officielle. Vérifiez l'orthographe, l'orientation et le type de rue."
    };
  }

  if (addressFeatures.length !== 1) {
    return {
      status: "needs_confirmation",
      source: "Miami-Dade Property Appraiser GIS",
      addressCandidate,
      candidates: addressFeatures.map(feature => ({
        address: feature.attributes.TRUE_SITE_ADDR,
        folio: feature.attributes.FOLIO
      })),
      message: "Plusieurs correspondances ont été trouvées. Une confirmation humaine est nécessaire."
    };
  }

  const attributes = addressFeatures[0].attributes || {};
  const folio = attributes.FOLIO;
  if (!folio) {
    return {
      status: "insufficient_data",
      addressCandidate,
      message: "L'adresse correspond, mais aucun identifiant cadastral n'a été renvoyé."
    };
  }

  const parcelFeatures = await queryArcGIS(
    1,
    `FOLIO = '${sqlString(String(folio))}'`,
    "FOLIO,PARCEL_STRAP,PID,TTRRSS,PARCEL,CONDOFLG"
  );

  if (parcelFeatures.length !== 1) {
    return {
      status: "needs_confirmation",
      address: attributes.TRUE_SITE_ADDR,
      folio,
      message: "L'adresse est confirmée dans la couche officielle, mais la parcelle n'a pas pu être confirmée de façon unique."
    };
  }

  const parcel = parcelFeatures[0].attributes || {};
  return {
    status: "matched",
    listing: { source: "Zillow", title: null, url: listing.toString() },
    address: {
      formatted: attributes.TRUE_SITE_ADDR,
      confidence: 1,
      verified: true,
      source: "Miami-Dade Property Appraiser GIS"
    },
    parcel: {
      parcelId: String(folio),
      jurisdiction: "Miami-Dade County, FL",
      source: "Miami-Dade Property Appraiser GIS",
      parcelStrap: parcel.PARCEL_STRAP || null,
      pid: parcel.PID || null,
      confidence: 1,
      verified: true
    },
    evidence: [
      {
        source: "Miami-Dade Property Appraiser GIS — MDC.PaGis (Layer 0)",
        sourceUrl: `${GIS_BASE}/0`,
        checkedAt: new Date().toISOString(),
        description: "Correspondance exacte et unique de TRUE_SITE_ADDR.",
        supports: ["address", "folio"]
      },
      {
        source: "Miami-Dade Property Appraiser GIS — MDC.Parcel_poly (Layer 1)",
        sourceUrl: `${GIS_BASE}/1`,
        checkedAt: new Date().toISOString(),
        description: "Correspondance unique du FOLIO dans la couche parcellaire.",
        supports: ["parcel"]
      }
    ],
    warnings: [],
    checkedAt: new Date().toISOString(),
    disclaimer: "Vérification informative. Le Property Appraiser précise que ses données peuvent évoluer et ne remplacent pas une vérification juridique du titre ou des limites."
  };
}

export default {
  async fetch(request) {
    const origin = request.headers.get("Origin") || "";
    const url = new URL(request.url);

    if (request.method === "OPTIONS") {
      return json({ ok: true }, 204, origin);
    }
    if (url.pathname !== "/api/property-finder/resolve") {
      return json({ status: "not_found" }, 404, origin);
    }
    if (request.method !== "POST") {
      return json({ status: "method_not_allowed" }, 405, origin);
    }
    if (origin && !ALLOWED_ORIGINS.has(origin)) {
      return json({ status: "origin_not_allowed" }, 403);
    }

    try {
      return json(await resolve(request), 200, origin);
    } catch (error) {
      const status = error && error.name === "TimeoutError" ? "temporarily_unavailable" : "source_error";
      return json({
        status,
        message: "Le service cadastral est momentanément indisponible. Réessayez plus tard."
      }, 502, origin);
    }
  }
};
