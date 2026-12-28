# Ouvrir les comptes et les abonnements

Le serveur (`server/worker.js`) tourne chez Cloudflare, avec le site. Tant que les réglages ci-dessous manquent, la connexion et la vente restent fermées et le site fonctionne comme avant.

**Ne mettez jamais une clé secrète dans GitHub ni dans une conversation.** Elles se collent seulement dans Cloudflare.

## 1. Mettre le site chez Cloudflare

1. Cloudflare → **Workers & Pages** → **Create** → importer un dépôt GitHub → `CoastalScore`.
2. Nom : `coastalscore`. Commande de déploiement : `npx wrangler deploy`. Rien d'autre à remplir.
3. La base de données `DB` est créée au premier déploiement. Chaque changement de `main` est ensuite publié tout seul.

## 2. Domaine et e-mails

1. Ajoutez votre nom de domaine à Cloudflare, puis au Worker (**Settings → Domains & Routes**).
2. Activez l'envoi d'e-mails (**Email Service**) pour ce domaine. Envoyer à des clients demande l'offre payante de Workers.
3. Dans le Worker, **Settings → Variables and Secrets** :
   - `MAIL_FROM` : l'adresse d'envoi, par exemple `bonjour@votre-domaine.com`
   - `ACCOUNTS_OPEN` : `yes`

## 3. Paiement, d'abord en mode test

1. Dans Stripe (mode test), créez trois produits avec un prix par mois ou par an.
2. Activez le portail client : changer de carte, voir les factures, arrêter l'abonnement.
3. Créez un webhook vers `https://votre-domaine.com/api/stripe-webhook`, version d'API `2025-06-30.basil`, avec : `checkout.session.completed`, `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`.
4. Ajoutez au Worker :
   - secrets : `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`
   - variables : `STRIPE_PRICE_DISCOVERY`, `STRIPE_PRICE_INVESTOR`, `STRIPE_PRICE_AGENT` (elles commencent par `price_`)
   - `SALES_OPEN` : `yes`
5. Faites un essai complet : payer, voir l'abonnement, l'arrêter, supprimer le compte.
6. Avant de passer aux vraies clés, supprimez les comptes d'essai : les clients du mode test n'existent pas en mode réel.

## Avant la vraie ouverture

- Bloquer les fonctions selon l'abonnement : aujourd'hui, payer ou non donne les mêmes outils.
- Remplir l'entreprise dans `offer.js` et faire relire `legal.html` par un avocat.
- Changer les textes « pas encore en vente », « sans compte » et « version d'essai » (`index.html`, `en.js`, `account.html`, `legal.html`).
- Régler les taxes de vente (Stripe Tax ou comptable).
- Les biens enregistrés restent dans le navigateur pour chaque adresse de site : téléchargez une sauvegarde sur l'ancienne, puis ouvrez-la sur la nouvelle.

## Essayer sur un ordinateur

`npx wrangler dev --var ACCOUNTS_OPEN:yes --var MAIL_FROM:test@example.com` : l'e-mail s'affiche dans le terminal, il n'est pas envoyé.
