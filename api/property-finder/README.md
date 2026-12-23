# Backend Property Finder — Miami-Dade / Zillow

## État
Le Worker Cloudflare est prêt dans [worker.js](./worker.js). Il n'est pas encore déployé : GitHub Pages ne peut pas exécuter de code serveur.

## Premier connecteur
- Portail accepté : liens HTTPS `zillow.com` et `www.zillow.com`.
- Le Worker ne récupère pas le contenu des pages Zillow et ne contourne aucune protection.
- Il peut lire un candidat d'adresse déjà présent dans le chemin de l'URL Zillow, ou accepter une adresse fournie par l'utilisateur.
- Il vérifie ensuite cette adresse par correspondance exacte dans la couche officielle `MDC.PaGis` du Miami-Dade Property Appraiser.
- Il récupère le Folio et les attributs de parcelle depuis `MDC.Parcel_poly`.

## Déploiement Cloudflare Workers
1. Ouvrir un terminal sur le dépôt et s'authentifier au compte Cloudflare avec `npx wrangler login` (une validation dans le navigateur sera demandée).
2. Depuis la racine du dépôt, déployer avec `npx wrangler deploy --config api/property-finder/wrangler.toml`. Cette commande crée ou met à jour le Worker `coastalscore-property-finder`.
3. Copier l'URL HTTPS affichée par Wrangler.
4. Dans `property-finder.html`, remplacer `const API_BASE = "";` par cette URL.
5. Publier le changement sur GitHub Pages.
6. Tester avec une annonce Zillow Miami-Dade dont l'adresse publique est connue, puis comparer le résultat avec le Property Appraiser officiel.

Aucun secret n'est nécessaire pour le connecteur GIS public. Configurer une règle de limitation de débit Cloudflare avant toute utilisation publique.

## API
`POST /api/property-finder/resolve`

```json
{
  "listingUrl": "https://www.zillow.com/homedetails/...",
  "addressCandidate": "111 NW 1 ST"
}
```

Le champ `addressCandidate` est facultatif si le chemin Zillow contient un slug d'adresse reconnu.

## Statuts
- `matched` : une adresse et un Folio uniques ont été trouvés.
- `needs_address` : aucune adresse exploitable n'est disponible dans le lien.
- `needs_confirmation` : aucune correspondance exacte ou plusieurs candidats.
- `unsupported_source` : le domaine n'est pas Zillow.
- `temporarily_unavailable` / `source_error` : service GIS indisponible.

## Sources et limites
- Miami-Dade Property Appraiser : https://www.miamidadepa.gov/pa/real-estate/property-search.page
- Couche officielle adresse/Folio : https://gisfs.miamidade.gov/mdarcgis/rest/services/MD_PA_PropertySearch/MapServer/0
- Couche officielle parcelles : https://gisfs.miamidade.gov/mdarcgis/rest/services/MD_PA_PropertySearch/MapServer/1
- Conditions API Zillow : https://www.zillowgroup.com/developers/terms/

L'accès aux API Zillow est réservé aux utilisateurs préapprouvés et soumis à licence. Les conditions Zillow interdisent notamment l'extraction automatisée non autorisée. Ce connecteur ne doit donc pas être présenté comme une intégration API Zillow officielle. Pour une récupération automatique complète des champs d'annonce, CoastalScore devra obtenir un accès écrit/contractuel compatible avec son usage professionnel, ou utiliser un flux MLS/partenaire autorisé.

Le service GIS du comté précise que les données peuvent être mises à jour et ne constituent pas une garantie juridique des titres ou limites.
