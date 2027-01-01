# Bab

Exercices de maths en arabe (4e année) avec jetons. Serveur Node, base Postgres.

Variables : `DATABASE_URL`, `KID_CODE` (ouvre la page), `PARENT_CODE` (ouvre aussi l'espace parent), `CHILD_AR` et `CHILD_FR` (prénom affiché, facultatif), `CHILD2_AR`, `CHILD2_FR` et `KID2_CODE` (deuxième enfant, 2e année, facultatifs), `SECRET` (signature des cookies, 32 caractères ou plus).

Lancer : `npm ci && npm start`. La table est créée au démarrage.
