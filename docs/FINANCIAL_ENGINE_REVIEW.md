# Revue du moteur financier — CoastalScore

## État observé

Le dépôt contient déjà `src/core/financial-engine.js`, chargé par la page principale. Il s'agit d'un moteur de calcul pur (sans API externe) qui renvoie un objet structuré avec `ok`, `errors`, les résultats d'exploitation et, si les trois paramètres de financement sont fournis, les indicateurs liés à la dette.

## Formules actuellement appliquées

- Loyers bruts annuels = loyer mensuel × 12.
- Loyers effectifs = loyers bruts × (1 − taux de vacance).
- Coût de gestion = loyers effectifs × taux de gestion.
- NOI = loyers effectifs − assurance − taxes foncières − entretien − gestion − HOA.
- Trésorerie avant financement = NOI − réserve annuelle pour travaux (CapEx).
- Rendement brut = loyers bruts ÷ prix d'achat.
- Rendement net d'exploitation = NOI ÷ prix d'achat.
- Scénario défavorable : loyers bruts réduits de 10 %, vacance augmentée de 5 points, assurance augmentée de 25 %, taxes et entretien augmentés de 15 %.
- Dette : amortissement mensuel standard, puis service annuel de la dette, trésorerie après dette, cash-on-cash et DSCR.

## Points à sécuriser avant une utilisation professionnelle

1. **Scénario défavorable paramétrable** : les chocs de 10 %, 5 points, 25 % et 15 % sont actuellement codés en dur. Ils doivent être visibles, modifiables et datés dans chaque rapport.
2. **Coût total d'acquisition** : le prix seul est utilisé comme dénominateur des rendements. Ajouter séparément frais de clôture, inspection, travaux initiaux et autres coûts d'acquisition.
3. **Financement** : le modèle ne comprend pas les frais de prêt, points, assurance emprunteur éventuelle, ni les variations de taux.
4. **Fiscalité** : les résultats sont avant impôt sur le revenu et ne doivent pas être présentés comme un rendement après impôt.
5. **CapEx et entretien** : conserver deux postes distincts et expliquer précisément ce que l'utilisateur doit saisir dans chacun pour éviter le double comptage.
6. **Données probantes** : assurance, taxes, loyers, HOA et coûts doivent porter une provenance (devis, document, saisie utilisateur ou démonstration) et une date.
7. **Devise et période** : afficher explicitement USD et annuel pour chaque résultat ; éviter les mélanges entre charges mensuelles et annuelles.

## Tests ajoutés

Le fichier `tests/financial-engine.test.js` couvre les champs obligatoires, le calcul NOI/rendement, les pourcentages hors limites, le financement à taux zéro et les paramètres de prêt incomplets.

Commande de test : `node --test tests/financial-engine.test.js`

## Limite

Cette revue ne constitue pas une validation financière, fiscale, juridique ou assurantielle. Le modèle reste un outil de scénarios à hypothèses explicites ; il ne vérifie pas automatiquement les données réelles d'un bien.
