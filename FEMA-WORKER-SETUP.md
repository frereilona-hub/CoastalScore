# Configuration du relais FEMA de CoastalScore

Le navigateur peut rencontrer des erreurs lors de l’appel direct au service FEMA NFHL. GitHub Pages étant un hébergement statique, il ne peut pas servir de relais sécurisé. Le Cloudflare Worker transmet la requête au service public FEMA et ajoute les en-têtes CORS nécessaires au site CoastalScore.

## Créer le Worker (si ce n’est pas déjà fait)

1. Connectez-vous à Cloudflare et ouvrez **Workers & Pages**.
2. Choisissez **Create application → Create Worker**.
3. Nommez-le `coastalscore-fema`, puis déployez-le.
4. Ouvrez **Edit code**, remplacez le code d’exemple par l’intégralité du fichier `fema-worker.js` de ce dépôt, puis cliquez sur **Deploy**.
5. L’adresse du Worker doit être de la forme `https://coastalscore-fema.<votre-sous-domaine>.workers.dev`.

## Mettre à jour le Worker après une modification

Modifier `fema-worker.js` sur GitHub **ne met pas automatiquement à jour** le Worker hébergé chez Cloudflare. Si le Worker existe déjà, ouvrez **Workers & Pages → coastalscore-fema → Edit code**, remplacez le code déployé par le contenu complet et actuel de `fema-worker.js`, puis cliquez sur **Deploy**.

Le site CoastalScore est actuellement configuré pour appeler :

```
https://coastalscore-fema.frereilona.workers.dev/
```

## Tester le Worker

Ouvrez cette adresse dans un navigateur :

```
https://coastalscore-fema.frereilona.workers.dev/?lat=25.7617&lon=-80.1918
```

Une réponse correcte est un objet JSON contenant notamment `source`, `queriedAt` et `features`. Une liste `features` vide ne prouve pas l’absence de risque d’inondation.

## Relier le Worker à CoastalScore

Le site utilise déjà l’adresse du Worker indiquée plus haut. Si vous choisissez un autre nom d’hôte, modifiez la constante `FEMA_WORKER_URL` dans `index.html`, puis publiez à nouveau le site.

Ne partagez jamais de mot de passe Cloudflare, de jeton API ou de secret dans le dépôt GitHub ou dans une conversation.
