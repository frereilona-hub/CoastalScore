# Connecteur cadastral V1 — Miami-Dade County

## Source identifiée

Service ArcGIS REST du Miami-Dade County Property Appraiser :

- Service : https://gisfs.miamidade.gov/mdarcgis/rest/services/MD_PA_PropertySearch/MapServer
- Couche 0 — `MDC.PaGis`: points d'adresse/folio, avec les champs `FOLIO`, `TRUE_SITE_ADDR` et `PARENT_FOLIO`.
- Couche 1 — `MDC.Parcel_poly`: polygones de parcelles, avec `FOLIO`, `PARCEL_STRAP`, `PARCEL`, `PID` et les dates de modification.

La page de métadonnées ArcGIS annonce les formats JSON et GeoJSON et expose les noms de champs ci-dessus. Vérifier les conditions d'utilisation, les limites de débit et la disponibilité du service avant une mise en production.

## Requêtes de lecture

Recherche par adresse dans la couche 0 (exemple de structure, l'adresse doit être échappée/encodée par le client HTTP) :

```http
GET https://gisfs.miamidade.gov/mdarcgis/rest/services/MD_PA_PropertySearch/MapServer/0/query
  ?where=TRUE_SITE_ADDR%20LIKE%20%27%25ONE%20BRICKELL%25%27
  &outFields=FOLIO,TRUE_SITE_ADDR,CONDO_FLAG,PARENT_FOLIO
  &returnGeometry=true
  &outSR=4326
  &f=json
```

Récupération du polygone de parcelle à partir du folio :

```http
GET https://gisfs.miamidade.gov/mdarcgis/rest/services/MD_PA_PropertySearch/MapServer/1/query
  ?where=FOLIO%20%3D%20%27FOLIO_FROM_MATCH%27
  &outFields=FOLIO,PARCEL_STRAP,PARCEL,PID,EDIT_DATE,MOD_DATE
  &returnGeometry=true
  &outSR=4326
  &f=json
```

Ces exemples sont des modèles de requêtes, pas des résultats testés ni une promesse de correspondance. En production, utiliser des paramètres HTTP séparés, un timeout court, une limite de résultats et une validation stricte de la réponse ArcGIS.

## Logique de correspondance recommandée

1. Obtenir une adresse candidate depuis un fournisseur de listing autorisé ou une adresse saisie/confirmée par l'utilisateur.
2. Normaliser l'adresse (suffixes de rue, direction, numéro d'unité) sans supprimer les informations d'unité.
3. Interroger la couche 0 et présenter les correspondances possibles, sans choisir arbitrairement si plusieurs folios sont retournés.
4. Si un folio unique est confirmé, interroger la couche 1 pour obtenir le polygone cadastral.
5. Conserver l'URL de la source, la date UTC de consultation, les champs utilisés et les éventuels avertissements.
6. Afficher l'identifiant de parcelle et la géométrie comme « correspondance candidate » tant que l'adresse et le folio n'ont pas été validés.

## Cas particuliers

- Les copropriétés peuvent avoir plusieurs unités et des folios parents/enfants : ne pas fusionner ces résultats.
- Une annonce peut masquer l'adresse exacte. Dans ce cas, ne pas effectuer de recherche à partir d'une simple zone ou d'un quartier comme si elle identifiait la parcelle.
- Le Property Appraiser précise que ses données peuvent évoluer et ne pas refléter immédiatement le dernier état du rôle fiscal.
- Cette source ne couvre que Miami-Dade. Chaque autre comté de Floride devra avoir son propre adaptateur cadastral.

## Références officielles

- Métadonnées ArcGIS : https://gisfs.miamidade.gov/mdarcgis/rest/services/MD_PA_PropertySearch/MapServer/layers
- Recherche officielle Property Appraiser : https://www.miamidadepa.gov/pa/real-estate/property-search.page
- Informations GIS du comté : https://www.miamidade.gov/global/service.page?Mduid_service=ser1468850841882434
