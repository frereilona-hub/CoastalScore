# Property Finder — architecture V1

## Objectif produit
À partir d'une URL d'annonce, identifier le bien, retrouver une adresse candidate, puis proposer la parcelle cadastrale correspondante. Une adresse ou une parcelle ne doit jamais être présentée comme certaine sans preuve et niveau de confiance.

## Parcours
1. **URL reçue** : valider le format et normaliser l'URL.
2. **Identification de la source** : reconnaître le domaine et choisir un adaptateur autorisé.
3. **Extraction** : récupérer uniquement les données publiquement accessibles et autorisées (flux partenaire/API, données structurées ou page autorisée). Ne pas contourner connexion, CAPTCHA, paywall ou protection anti-robot.
4. **Résolution d'adresse** : exploiter l'adresse extraite, puis géocoder avec une source adaptée au pays.
5. **Parcelle** : interroger la source cadastrale officielle du territoire concerné et comparer les géométries/adresses.
6. **Résultat** : afficher l'adresse candidate, la parcelle, les sources, la date de vérification et un score de confiance explicable. Si les éléments sont insuffisants, demander une confirmation humaine.

## Réponse API proposée
`POST /api/property-finder/resolve`

Requête :
```json
{ "listingUrl": "https://...", "countryCode": "US" }
```

Réponse en cas de correspondance :
```json
{
  "status": "matched",
  "listing": { "source": "provider-name", "title": null },
  "address": {
    "formatted": "candidate address",
    "confidence": 0.0,
    "verified": false
  },
  "parcel": {
    "id": null,
    "source": null,
    "confidence": 0.0,
    "verified": false
  },
  "evidence": [],
  "warnings": []
}
```

États possibles : `matched`, `needs_confirmation`, `unsupported_source`, `insufficient_data`, `temporarily_unavailable`.

## Architecture modulaire
- **Source adapters** : un adaptateur par portail ou flux partenaire. Pas de scraping universel supposé fonctionner partout.
- **Address resolver** : normalisation et géocodage avec pays/région explicites.
- **Parcel resolver** : connecteur cadastral par juridiction (les États-Unis et la France n'ont pas le même système).
- **Evidence & confidence** : conserver les sources, dates, correspondances et raisons du score.
- **Audit & privacy** : minimiser les données conservées, éviter les données personnelles non nécessaires et respecter les conditions d'utilisation des sources.

## Décisions importantes
- CoastalScore commence par son marché initial : biens en Floride / États-Unis. Le cadastre français pourra être un adaptateur distinct, pas une hypothèse cachée dans le moteur.
- Un lien d'annonce seul ne garantit pas que l'adresse exacte soit publiée. Certaines annonces masquent volontairement l'adresse ; dans ce cas le produit doit le signaler et ne pas inventer une localisation précise.
- Le prototype GitHub Pages actuel est une interface statique. La résolution réelle nécessite un backend déployé et des accès aux sources choisies.
- Aucun jeton API ou secret ne doit être placé dans le HTML public ou dans le dépôt.

## Critères d'acceptation V1
- Refuser les URL malformées et les protocoles autres que HTTPS.
- Identifier si la source est prise en charge.
- Ne jamais afficher une adresse comme vérifiée sans source probante.
- Afficher « à confirmer » si plusieurs adresses/parcelles sont plausibles.
- Conserver une trace des sources et de la date de vérification.
