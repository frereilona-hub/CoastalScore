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
   - `OWNER_EMAIL` : votre e-mail. Connecté avec lui, vous pouvez télécharger dans « Mon compte » les e-mails inscrits à la newsletter.

Dès que `ACCOUNTS_OPEN` vaut `yes`, il faut un compte pour essayer les outils : e-mail, conditions acceptées (obligatoire), newsletter (au choix). Tant que les ventes sont fermées, un compte ouvre tout.

**Newsletter :** écrivez seulement aux personnes du fichier téléchargé, qui ont coché la case. Reprenez un fichier neuf avant chaque envoi, et mettez dans chaque message un lien de désinscription et votre adresse postale (la loi américaine le demande). Le site n'envoie pas la newsletter : il faut un service comme Brevo ou Mailchimp.

## 3. Paiement, d'abord en mode test

1. Dans Stripe (mode test), créez trois produits avec un prix par mois ou par an.
2. Activez le portail client : changer de carte, voir les factures, arrêter l'abonnement et passer d'un abonnement à l'autre.
3. Créez un webhook vers `https://votre-domaine.com/api/stripe-webhook`, version d'API `2025-06-30.basil`, avec : `checkout.session.completed`, `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`.
4. Ajoutez au Worker :
   - secrets : `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`
   - variables : `STRIPE_PRICE_DISCOVERY`, `STRIPE_PRICE_INVESTOR`, `STRIPE_PRICE_AGENT` (elles commencent par `price_`)
   - `SALES_OPEN` : `yes`
5. Faites un essai complet : payer, voir l'abonnement, l'arrêter, supprimer le compte.
6. Avant de passer aux vraies clés, supprimez les comptes d'essai : les clients du mode test n'existent pas en mode réel.

## Ce que chaque abonnement ouvre

| | Après l'essai, sans abonnement | Découverte | Investisseur | Agent |
|---|---|---|---|---|
| Analyse, annonces, parcellaire | non | oui | oui | oui |
| Rentabilité, taxe, comparaison, remarques | non | non | oui | oui |
| Page client et comparaison pour un client | non | non | non | oui |

- La règle est dans `server/access.js`. Le serveur refuse les fichiers des outils fermés. Le simulateur de l'accueil et les fiches rapides FEMA sont seulement cachés, car ils font partie de la page d'accueil.
- Rien n'est bloqué tant que `ACCOUNTS_OPEN` ne vaut pas `yes`.
- Une fois les ventes ouvertes, chaque compte a 7 jours d'essai avec tous les outils. `TRIAL_DAYS` change cette durée (`0` : pas d'essai).
- Pour laisser Découverte gratuit pour tous les comptes, ne créez pas `STRIPE_PRICE_DISCOVERY`.
- Pour changer un prix, mettez le nouveau devant l'ancien, séparés par une virgule : `price_nouveau,price_ancien`. Les abonnés à l'ancien prix gardent leur accès.

## Avant la vraie ouverture

- Rendre le dépôt GitHub privé, une fois le site chez Cloudflare : le code des outils y est public.
- Remplir l'entreprise dans `offer.js` et faire relire `legal.html` par un avocat.
- Changer les textes « pas encore en vente » et « version d'essai » (`legal.html`, bas de l'accueil).
- Régler les taxes de vente (Stripe Tax ou comptable).
- Les biens enregistrés restent dans le navigateur pour chaque adresse de site : téléchargez une sauvegarde sur l'ancienne, puis ouvrez-la sur la nouvelle.

## Essayer sur un ordinateur

`npx wrangler dev --var ACCOUNTS_OPEN:yes --var MAIL_FROM:test@example.com` : l'e-mail s'affiche dans le terminal, il n'est pas envoyé.

## Avis des clients

- Une personne connectée écrit son avis dans « Mon compte » (un seul par compte, modifiable, supprimable).
- Rien n’est public avant votre accord : dans votre propre compte (`OWNER_EMAIL`), la partie « Avis à vérifier » permet de publier ou de refuser.
- Refusez seulement les insultes, les données personnelles, la publicité, les faux avis et le hors sujet. Cacher un avis parce qu’il est négatif, écrire de faux avis ou en acheter est interdit (États-Unis : règle de la FTC, 16 CFR 465 ; France : Code de la consommation).
- L’accueil montre la note moyenne et les avis seulement quand au moins un vrai avis est publié.
