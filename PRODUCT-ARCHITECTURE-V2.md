# CoastalScore V2 — Architecture produit

> Document de référence produit et technique. Version de travail : 22 décembre 2026.
> Périmètre de départ : immobilier résidentiel en Floride, pilote Miami.
> Statut : architecture cible, pas une déclaration de fonctionnalités déjà opérationnelles.

## 1. Vision produit

CoastalScore aide les professionnels de l'immobilier et les investisseurs à mieux comprendre une propriété avant une décision d'achat ou d'investissement, en réunissant trois angles complémentaires :

1. **Property Intelligence** — caractéristiques du bien, marché et quartier.
2. **Climate Intelligence** — exposition aux aléas climatiques et qualité des preuves.
3. **Financial Intelligence** — scénarios de coûts, revenus, financement et sensibilité financière.

Promesse : *Know the property. Understand the risk. Invest smarter.*

CoastalScore est un outil d'aide à la décision. Il ne remplace ni une inspection, ni un devis d'assurance, ni une expertise juridique, fiscale, immobilière ou climatique.

## 2. État de départ constaté dans le prototype

Le dépôt contient déjà une application monopage bilingue avec les espaces suivants :

- Vue d'ensemble ;
- Analyse du bien ;
- Comparer les biens ;
- Portefeuille immobilier ;
- Simulations financières ;
- Assistant CoastalScore ;
- Méthodologie et sources.

Fonctionnalités déjà présentes dans le prototype, à préserver et tester :

- recherche/géocodage d'adresse en Floride ;
- screening ponctuel FEMA via un relais Cloudflare Worker ;
- calculateur de scénarios locatifs à partir d'hypothèses saisies ;
- scénario de baisse/sensibilité et simulation simplifiée de financement ;
- sauvegarde locale dans le navigateur et comparaison ;
- interface français/anglais et informations de méthodologie.

Limites à ne pas masquer :

- le screening FEMA porte sur un point géographique, pas sur la parcelle ni l'empreinte du bâtiment ;
- absence de résultat FEMA ne signifie pas absence de risque ;
- aucun Climate Risk Score global validé n'est actuellement calculé ;
- les valeurs d'assurance, taxes, loyers, HOA et entretien sont des hypothèses saisies, pas des devis ou estimations de marché vérifiées ;
- l'assistant actuel est guidé/par règles et n'est pas connecté à un modèle IA en direct ;
- les biens sauvegardés sont stockés localement, sans compte synchronisé ;
- pas de système de comptes professionnels, paiement ou abonnement en production.

## 3. Architecture fonctionnelle cible

### 3.1 Property Intelligence

Objectif : établir un profil documenté du bien et de son environnement.

Sous-modules :
- **Property Profile** : adresse normalisée, coordonnées, type, surface, année, nombre de chambres/salles de bains lorsque la source est disponible.
- **Market Context** : prix et transactions comparables uniquement avec une source/licence adaptée ; période et couverture visibles.
- **Neighborhood** : population, revenus, logements et évolution démographique à une échelle géographique explicite.
- **Amenities & Accessibility** : écoles, services, transports et temps/distance calculés avec une méthode documentée.
- **Safety Context** : statistiques publiques disponibles, date, géographie et limites de comparaison clairement affichées.
- **Rental Context** : loyers comparables et demande locative uniquement lorsqu'une source fiable et réutilisable est disponible.

Sortie : fiche propriété, indicateurs de contexte et niveau de couverture des données. Ne pas produire de note de qualité immobilière tant qu'une méthodologie et des données suffisantes ne sont pas validées.

### 3.2 Climate Intelligence

Objectif : documenter l'exposition aux aléas sans confondre dépistage cartographique et expertise du bâtiment.

Sous-modules :
- **Flood** : FEMA NFHL et, si nécessaire, données locales officielles ; type de zone, source, version/date, méthode d'intersection et limites.
- **Hurricane & Wind** : données officielles historiques et/ou scénarios appropriés, avec distinction entre historique, aléa et projection.
- **Heat** : indicateurs de chaleur et période de référence.
- **Sea Level & Coastal Exposure** : scénarios et horizons temporels clairement indiqués.
- **Historical Events** : événements observés, sans prétendre qu'ils prédisent le dommage futur.
- **Evidence & Confidence** : précision géographique, fraîcheur, couverture et qualité de chaque donnée.

Sortie : tableau des expositions et, uniquement après validation d'une méthodologie, Climate Risk Score. Un résultat manquant doit être « inconnu / non évalué », jamais automatiquement « faible risque ».

### 3.3 Financial Intelligence

Objectif : rendre les hypothèses économiques transparentes et testables.

Sous-modules :
- **Acquisition** : prix, frais et apport saisis par l'utilisateur.
- **Operating Costs** : assurance, taxes, HOA, entretien, gestion, vacance et autres charges.
- **Income** : loyer mensuel et autres revenus, avec source ou mention « hypothèse utilisateur ».
- **Financing** : apport, taux, durée, mensualité et service de la dette.
- **Metrics** : revenu net d'exploitation, cash-flow, rendement brut/net, cash-on-cash et DSCR lorsque les entrées le permettent.
- **Sensitivity** : scénarios prudents, centraux et favorables, explicitement présentés comme simulations et non prévisions.

Sortie : tableau de calcul reproductible, hypothèses modifiables et explication des formules. Les assurances ne sont jamais présentées comme des devis.

### 3.4 Smart Map

- carte centrée sur la propriété et son contexte ;
- couches activables pour les données climatiques disponibles ;
- légende, source, date et échelle géographique pour chaque couche ;
- sélection de propriétés et accès à leur fiche ;
- aucun code couleur ne doit suggérer une précision supérieure à celle de la donnée.

### 3.5 Reports & Compare

- comparaison côte à côte de plusieurs propriétés ;
- rapport exportable présentant les données, hypothèses, scores validés, sources et limites ;
- date de génération et date de chaque source ;
- distinction visuelle entre donnée vérifiée, donnée estimée et saisie utilisateur ;
- export PDF seulement après vérification de la cohérence du rapport.

### 3.6 CoastalScore Assistant

Assistant explicatif alimenté par les données réellement disponibles dans l'analyse courante.
- cite les champs et sources utilisés ;
- indique explicitement les données manquantes ;
- ne crée ni valeur d'assurance, ni prix de marché, ni score absent ;
- répond aux questions et propose des vérifications à effectuer ;
- toute intégration d'un modèle externe doit respecter confidentialité, coût et conditions d'utilisation.

### 3.7 Professional Workspace

À développer après validation du besoin :
- comptes individuels et organisations ;
- rôles et permissions ;
- clients et propriétés sauvegardées ;
- historique des analyses et rapports partagés ;
- portefeuilles et alertes ;
- gestion des abonnements uniquement après validation de la demande et du coût de service.

## 4. Parcours principal

1. L'utilisateur saisit une adresse.
2. CoastalScore géocode et confirme l'adresse/coordonnée proposée.
3. Le système indique quelles sources couvrent réellement cette localisation.
4. Les moteurs Property, Climate et Financial collectent/calculent leurs résultats séparément.
5. Chaque indicateur présente valeur, unité, source, date, méthode, statut et niveau de confiance.
6. L'utilisateur modifie ses hypothèses financières ou compare des propriétés.
7. Le rapport résume les éléments favorables, les risques, les inconnues et les vérifications recommandées.

## 5. Modèle de données cible

Tables/logiques principales (à adapter au backend retenu) :

- `users`, `organizations`, `organization_members`
- `properties`, `property_addresses`, `property_features`
- `analyses`, `analysis_runs`
- `data_sources`, `source_versions`, `data_observations`
- `climate_observations`, `property_observations`, `financial_assumptions`
- `score_definitions`, `score_versions`, `score_results`
- `saved_properties`, `portfolios`, `portfolio_properties`
- `reports`, `report_shares`
- `audit_events`, `subscriptions` (plus tard)

Champs transversaux recommandés pour une observation : source, identifiant source, géographie/résolution, valeur, unité, date d'observation, date de collecte, période de validité, méthode, licence/conditions, statut de validation et limites.

## 6. Règles de score et de qualité

- Ne jamais afficher un score si les données ou la méthode ne permettent pas de le justifier.
- Séparer les scores : Property (attractivité), Climate Risk (risque), Financial Risk (risque).
- Documenter les sous-indicateurs, pondérations, normalisation, traitement des données manquantes et version de formule.
- Un score de risque élevé signifie plus de risque ; un score d'attractivité élevé signifie meilleure attractivité. Les sens doivent toujours être explicités.
- Afficher un niveau de confiance distinct du score.
- Ne pas calculer de score global avant validation par des tests et des professionnels.
- Toute modification de méthode doit créer une nouvelle version de score et permettre de reproduire un ancien résultat.

## 7. Architecture technique progressive

### Prototype actuel
Conserver temporairement l'application HTML/CSS/JavaScript et le relais FEMA existants. Corriger et tester avant une migration.

### MVP validable
Séparer progressivement :
- interface web ;
- couche de services/API ;
- adaptateurs de sources de données ;
- moteur de calcul déterministe et testé ;
- stockage persistant sécurisé si les comptes deviennent nécessaires.

Une base PostgreSQL/PostGIS et un backend géré peuvent être évalués au moment où les comptes, historiques et analyses multi-utilisateurs deviennent nécessaires. Ne pas ajouter de dépendances payantes avant d'avoir un besoin démontré.

## 8. Priorités de livraison

### V2 — pilote Miami
1. Fiabiliser le parcours d'adresse et les coordonnées.
2. Rendre le screening FEMA traçable et compréhensible.
3. Améliorer les calculs financiers et les tests de formules.
4. Créer une fiche d'analyse unifiée avec les trois sections, même si certaines données sont « non disponibles ».
5. Ajouter une carte et un rapport transparent si les données le permettent.
6. Tester sur 10 propriétés et faire relire les résultats par des professionnels.

### V3 — validation professionnelle
1. Comparateur enrichi.
2. Sources de quartier et de marché sous licence adaptée.
3. Espace utilisateur/organisation.
4. Historique synchronisé et rapports partageables.
5. Assistant connecté aux données réelles.

### Évolutions ultérieures
- portefeuille multi-propriétés et alertes ;
- API professionnelle ;
- extension à d'autres régions de Floride puis à d'autres États ;
- intégrations partenaires et offres entreprise.

## 9. Critères de réussite du pilote

- 10 propriétés de Miami testées avec des adresses confirmées ;
- résultats FEMA comparés aux sources officielles et limites documentées ;
- calculs financiers vérifiés sur des cas manuels ;
- au moins 5 entretiens avec des agents/investisseurs ;
- problèmes de compréhension et données demandées consignés ;
- preuve d'intérêt commercial mesurée par un engagement concret (test répété, pilote, lettre d'intention ou paiement), pas seulement un compliment.

## 10. Principes non négociables

1. Exactitude et transparence avant apparence.
2. Sources et dates visibles.
3. Aucune donnée fictive présentée comme réelle.
4. Aucune promesse de prédiction ou de garantie d'investissement.
5. Protection des données et permissions dès l'ajout de comptes.
6. Dépenses proportionnées à la validation du besoin.
7. Préserver le prototype existant et faire évoluer le produit par étapes.

---
**Décision de produit proposée :** Miami comme marché pilote, anglais comme langue principale avec français conservé, identité visuelle premium et technologique. Ces choix restent révisables après les entretiens utilisateurs.
