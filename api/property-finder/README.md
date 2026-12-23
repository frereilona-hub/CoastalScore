# Backend Property Finder

Ce dossier accueillera le service serveur appelé par l'interface `property-finder.html`.

## Avant tout déploiement
1. Choisir l'hébergeur backend (Cloudflare Workers, Vercel Functions ou autre).
2. Sélectionner les portails d'annonces et leurs API/flux autorisés.
3. Sélectionner les fournisseurs de géocodage et les sources cadastrales pour la Floride.
4. Configurer les secrets uniquement dans l'environnement de l'hébergeur.
5. Ajouter des protections SSRF, limites de débit, journalisation minimale et tests.

Le site actuel étant hébergé comme un site statique GitHub Pages, il ne peut pas exécuter directement ce backend. Le frontend ne doit pas simuler une adresse trouvée : tant que l'API n'est pas déployée et connectée, il doit annoncer clairement que l'analyse automatique n'est pas disponible.

Voir [l'architecture fonctionnelle](../../docs/property-finder-architecture.md).
