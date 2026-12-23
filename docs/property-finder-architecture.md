# Property Finder — architecture V1.1

## Objectif
À partir d'une URL d'annonce, identifier une adresse candidate, la vérifier dans une source officielle, puis retrouver l'identifiant cadastral correspondant. Ne jamais présenter une adresse ou une parcelle comme certaine sans preuve.

## Premier périmètre : Miami-Dade, Floride
- Portail de départ : Zillow (reconnaissance du domaine uniquement).
- Source officielle adresse/Folio : Miami-Dade Property Appraiser, couche ArcGIS `MDC.PaGis` (Layer 0), champs `TRUE_SITE_ADDR` et `FOLIO`.
- Source officielle parcelle : couche ArcGIS `MDC.Parcel_poly` (Layer 1), champs `FOLIO`, `PARCEL_STRAP`, `PID`.
- Les deux couches sont publiées par le service GIS du Miami-Dade Property Appraiser et exposent les capacités de requête JSON/GeoJSON.

## Flux actuel
1. Valider que l'URL est HTTPS et appartient exactement à `zillow.com` ou `www.zillow.com`.
2. Ne pas télécharger ni scraper la page Zillow. Extraire uniquement un candidat d'adresse déjà présent dans le slug de l'URL, si reconnaissable, ou accepter une adresse saisie par l'utilisateur.
3. Interroger le Layer 0 sur une égalité exacte de `TRUE_SITE_ADDR`.
4. Si une seule adresse correspond, récupérer son `FOLIO`.
5. Interroger le Layer 1 sur ce Folio.
6. Renvoyer `matched` uniquement si la correspondance est unique dans les deux couches. Sinon renvoyer `needs_address`, `needs_confirmation` ou une erreur explicite.

## API
`POST /api/property-finder/resolve`

Requête :
```json
{ "listingUrl": "https://www.zillow.com/homedetails/...", "addressCandidate": "111 NW 1 ST" }
```

Le champ `addressCandidate` est facultatif. Il peut être extrait du slug Zillow, mais un slug n'est qu'un indice et ne remplace pas la vérification GIS.

## Contrat de réponse
- `matched` : adresse officielle, Folio, attributs de parcelle, sources, horodatage.
- `needs_address` : le lien ne contient pas d'adresse exploitable.
- `needs_confirmation` : zéro ou plusieurs correspondances exactes.
- `unsupported_source` : portail non pris en charge.
- `temporarily_unavailable` / `source_error` : erreur de source externe.

## Limites juridiques et techniques
- Les conditions Zillow interdisent l'extraction automatisée non autorisée. Son API est destinée aux utilisateurs préapprouvés et son usage est contractuel. L'outil ne scrape donc pas Zillow.
- Pour récupérer automatiquement le contenu complet d'une annonce, CoastalScore doit obtenir un accès écrit/licencié compatible avec un service commercial destiné aux professionnels, ou intégrer un flux MLS/partenaire autorisé.
- Les annonces peuvent masquer l'adresse. Le produit doit alors demander une adresse ou afficher « localisation non confirmée ».
- Les données du Property Appraiser sont informatives et peuvent évoluer ; elles ne remplacent pas une vérification juridique.
- Le Worker ne fait des requêtes sortantes que vers le service GIS fixe du comté, et jamais vers une URL arbitraire fournie par l'utilisateur (protection SSRF de base).

## Déploiement
Voir [api/property-finder/README.md](../api/property-finder/README.md). Le Worker doit être déployé séparément de GitHub Pages. L'URL du Worker doit ensuite être configurée dans `property-finder.html`.
