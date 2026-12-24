# Déployer le Census Worker — guide pas à pas

Ce Worker active deux fonctions de CoastalScore V2 :
- la correspondance d'une adresse avec un secteur statistique Census ;
- les statistiques ACS 2020–2024 de ce secteur via Census Reporter.

Aucune clé API Census n'est nécessaire. Le Worker ne sert pas à la recherche FEMA : celle-ci conserve son Worker séparé.

## 1. Créer le Worker dans Cloudflare

1. Ouvrir https://dash.cloudflare.com/ et se connecter.
2. Ouvrir **Workers & Pages**.
3. Choisir **Create application** puis **Create Worker** (le libellé peut varier légèrement).
4. Nommer le Worker `coastalscore-census`.
5. Cliquer sur **Deploy** pour créer le Worker de départ.
6. Ouvrir **Edit code**.
7. Remplacer tout le code de démonstration par le contenu complet du fichier `census-worker.js` de ce dépôt.
8. Cliquer sur **Deploy** pour publier le Worker.

Fichier source : https://github.com/frereilona-hub/CoastalScore/blob/development/financial-engine-hardening/census-worker.js

## 2. Régler la variable d'origine autorisée

Dans le Worker Cloudflare :
1. Ouvrir **Settings** puis **Variables and Secrets**.
2. Ajouter une variable de type **Text**.
3. Nom : `ALLOWED_ORIGIN`
4. Valeur exacte : `https://frereilona-hub.github.io`
5. Enregistrer et cliquer sur **Deploy** si Cloudflare le demande.

Attention : ne pas ajouter de barre oblique finale à la valeur. Ce n'est pas un secret ; c'est l'adresse du site autorisé à appeler le Worker.

## 3. Copier l'adresse du Worker

Cloudflare fournit une adresse du type :

`https://coastalscore-census.<ton-sous-domaine>.workers.dev`

Copier l'adresse réelle affichée dans le tableau de bord. Ne pas reprendre l'exemple ci-dessus comme si c'était une vraie adresse.

## 4. Brancher CoastalScore V2

Dans l'interface V2, dans **Data connections / Connexions aux données** :
1. Coller cette adresse dans **Census data Worker URL / URL du Worker de données Census**.
2. Laisser le champ FEMA vide pour le moment si son Worker n'est pas encore déployé.
3. Saisir une adresse réelle à Miami et lancer l'analyse.
4. Vérifier que l'adresse est retrouvée, que le repère apparaît et que la carte Neighborhood Intelligence affiche les statistiques ACS avec leur source.

Le même champ Census est utilisé pour le géocodage et les statistiques de quartier.

## 5. Contrôles à effectuer avant validation

- Le Worker répond depuis l'origine du site.
- Une adresse de Miami renvoie une correspondance plausible.
- Un identifiant de Census tract est retourné.
- Les statistiques du quartier s'affichent avec leur lien de source.
- Une donnée absente reste indiquée comme indisponible, jamais comme zéro.

Les tests automatisés du dépôt utilisent des réponses simulées : ils ne prouvent pas à eux seuls que le Worker ou les services externes fonctionnent en production.

## Coût

Le code et les sources sont conçus pour commencer sans clé API payante. Cloudflare propose un niveau gratuit, mais les quotas et conditions peuvent évoluer ; vérifier le tableau de bord et les limites du compte avant un usage intensif.
