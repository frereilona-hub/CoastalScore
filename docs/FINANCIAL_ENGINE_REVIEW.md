# Revue du moteur financier — CoastalScore

## Version examinée

Le moteur financier est un module JavaScript pur, sans API externe. La version 2.1.0 conserve les résultats existants et ajoute une base de coût total d'investissement ainsi que des hypothèses de scénario défavorable configurables.

## Calculs d'exploitation

- Loyers bruts annuels = loyer mensuel × 12.
- Loyers effectifs = loyers bruts × (1 − taux de vacance).
- Gestion = loyers effectifs × taux de gestion.
- NOI = loyers effectifs − assurance − taxes foncières − entretien − gestion − HOA.
- Trésorerie d'exploitation avant financement = NOI − réserve annuelle pour travaux (CapEx).
- Rendement brut et rendement net d'exploitation sont calculés sur le prix d'achat, pour conserver la compatibilité avec la version précédente.

## Coût total d'investissement

Deux champs facultatifs sont désormais présents dans le simulateur :
- `acquisitionCosts` : frais d'acquisition et de clôture.
- `initialRenovation` : travaux initiaux avant mise en location.

Le moteur calcule `allInInvestment`, puis les rendements brut et net sur cette base. Les frais non renseignés restent à zéro dans le calcul : l'interface doit donc afficher clairement qu'il s'agit d'une hypothèse incomplète, et non d'un coût total certifié.

## Scénario défavorable

Valeurs par défaut, modifiables par appel du moteur :
- baisse des loyers : 10 % ;
- hausse du taux de vacance : 5 points ;
- hausse de l'assurance : 25 % ;
- hausse des taxes foncières : 15 % ;
- hausse de l'entretien : 15 %.

Les hypothèses sont modifiables dans le simulateur et renvoyées dans `stressAssumptions`. Les nouvelles entrées sont sauvegardées avec la fiche locale du bien. Les paramètres de baisse de loyer et de vacance sont bornés entre 0 et 100 %. Les majorations de dépenses sont bornées entre 0 et 500 %.

## Financement

Le modèle de dette reste calculé sur le prix d'achat uniquement, avec apport, taux annuel et durée d'amortissement. Il ne comprend pas encore les frais de dossier, points, frais de garantie, assurance emprunteur, fiscalité ni variation du taux. Le résultat cash-on-cash doit être présenté comme une simulation simplifiée.

## Points à finaliser avant usage professionnel

1. Ajouter dans l'interface les champs frais d'acquisition et travaux initiaux.
2. Afficher les hypothèses du scénario défavorable et permettre leur modification.
3. Enregistrer les hypothèses et leur provenance pour chaque bien.
4. Ajouter les frais de financement et les coûts de clôture spécifiques au marché local.
5. Séparer explicitement entretien courant et réserve CapEx pour éviter le double comptage.
6. Ajouter les sources, dates et niveaux de confiance aux loyers, taxes, assurance et charges.
7. Afficher USD et période (mensuelle/annuelle) à côté de chaque entrée et résultat.
8. Ne pas présenter ces calculs comme une recommandation d'investissement ni comme une prévision garantie.

## Vérification automatisée

Tests Node.js intégrés :
`node --test tests/financial-engine.test.js`

Ils couvrent les champs requis, le NOI, le rendement, les paramètres de prêt, les frais initiaux et les scénarios de stress. La CI GitHub exécute ces tests lors des pushs et pull requests ciblant cette branche de développement.

## Limite

Cette revue n'est pas une validation financière, fiscale, juridique ou assurantielle. Le moteur calcule uniquement les hypothèses saisies ; il ne confirme pas que ces données correspondent à un bien réel.
