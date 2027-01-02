# Bab

Exercices de maths en arabe (4e année) avec jetons. Serveur Node, base Postgres.

Variables : `DATABASE_URL`, `KID_CODE` (ouvre la page), `PARENT_CODE` (ouvre aussi l'espace parent), `CHILD_AR` et `CHILD_FR` (prénom affiché, facultatif), `CHILD2_AR`, `CHILD2_FR` et `KID2_CODE` (deuxième enfant, 2e année, facultatifs), `SECRET` (signature des cookies, 32 caractères ou plus).

Lancer : `npm ci && npm start`. La table est créée au démarrage.

## Codes des questions

Exercices, par exemple `PA1-36-10-7/2` : type (`E` expression, `S` situation, `H` histoire, `P` problème guidé), modèle (`A1` dans `T`, `E0` = rang dans `E` ; pour `H`, numéro d'histoire puis opération A, S, M, D), les deux nombres, le nombre en trop, puis l'étape après `/`.
Quiz, par exemple `QB12` : famille puis rang dans cette famille.

En 2e année : `EKA-12-5` (KA plus, KS moins, KM répété) calcul direct, `SA6-12-5` petite histoire, `HA6-12-5` « plus grand ou plus petit ? ». L'enfant répond par un nombre, jamais par une opération.
