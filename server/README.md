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

1. Créez un compte sur https://stripe.com et restez en mode test.
2. Copiez la clé secrète de test (elle commence par `sk_test_`) et collez-la **seulement dans Cloudflare** : le Worker → **Settings → Variables and Secrets**, nom `STRIPE_SECRET_KEY`, type **Secret**.
3. Sur le site, connectez-vous avec l'e-mail `OWNER_EMAIL`, puis « Mon compte » → « Paiement en ligne » → **Préparer le paiement**. Le bouton crée dans Stripe les trois abonnements, leurs prix, la page client (carte, factures, changement, arrêt) et les messages envoyés au site.
4. Dans Cloudflare, ajoutez la variable `SALES_OPEN` : `yes`.
5. Faites un essai complet avec la carte de test `4242 4242 4242 4242` : payer, voir l'abonnement, l'arrêter, supprimer le compte.
6. Pour les vrais paiements : supprimez les comptes d'essai, remplacez la clé par la vraie (`sk_live_`), puis cliquez de nouveau sur **Préparer le paiement**. Tant que la clé de test est en place, n'importe qui peut s'abonner avec la carte de test : ne faites pas connaître le site avant.

Si l'adresse du site change, cliquez encore sur le bouton.

**Changer un prix :** modifiez-le dans `server/billing.js` et dans `offer.js`, puis cliquez sur « Mettre à jour les prix dans Stripe ». Les abonnés gardent leur ancien prix.

**Réglage à la main (au lieu du bouton) :** secret `STRIPE_WEBHOOK_SECRET` et variables `STRIPE_PRICE_DISCOVERY`, `STRIPE_PRICE_INVESTOR`, `STRIPE_PRICE_AGENT`. Le bouton disparaît alors.

## Ce que chaque abonnement ouvre

| | Après l'essai, sans abonnement | Découverte | Investisseur | Agent |
|---|---|---|---|---|
| Analyse, annonces, parcellaire | non | oui | oui | oui |
| Rentabilité, taxe, comparaison, remarques | non | non | oui | oui |
| Page client et comparaison pour un client | non | non | non | oui |

- La règle est dans `server/access.js`. Le serveur refuse les fichiers des outils fermés. Le simulateur de l'accueil et les fiches rapides FEMA sont seulement cachés, car ils font partie de la page d'accueil.
- Rien n'est bloqué tant que `ACCOUNTS_OPEN` ne vaut pas `yes`.
- Une fois les ventes ouvertes, chaque compte a 7 jours d'essai avec tous les outils. `TRIAL_DAYS` change cette durée (`0` : pas d'essai).
- Pour laisser Découverte gratuit pour tous les comptes, il faut le réglage à la main, sans `STRIPE_PRICE_DISCOVERY`.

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
