# Guide Git
Remplacer VOTRE_PSEUDO par le nom d'utilisateur GitHub du propriétaire du dépôt.

## 1. Membre 1 : publier le projet
Créer sur GitHub un dépôt VIDE nommé smart-healthcare (sans README, .gitignore ni licence).
Puis, dans le dossier décompressé qui contient README.md :

    git config --global user.name "Votre Nom"
    git config --global user.email "votre@email.com"
    git init
    git add .
    git commit -m "Initialisation de l'architecture du projet"
    git branch -M main
    git remote add origin https://github.com/VOTRE_PSEUDO/smart-healthcare.git
    git push -u origin main

## 2. Membre 1 : créer les branches

    git switch -c feature/integration main
    git push -u origin feature/integration

    git switch -c feature/soap-rest main
    git push -u origin feature/soap-rest

    git switch -c feature/grpc-graphql-iot main
    git push -u origin feature/grpc-graphql-iot

    git switch feature/soap-rest
    git branch -a

## 3. Inviter le Membre 2
GitHub : Settings > Collaborators > Add people. Le Membre 2 accepte l'invitation.

## 4. Membre 2 : cloner et travailler

    git config --global user.name "Nom Ami"
    git config --global user.email "ami@email.com"
    git clone https://github.com/VOTRE_PSEUDO/smart-healthcare.git
    cd smart-healthcare
    git switch feature/grpc-graphql-iot
    git branch

## 5. Travail quotidien (chacun sur SA branche)

    git switch NOM_DE_MA_BRANCHE
    git pull
    # ... modifier les fichiers ...
    git status
    git add .
    git commit -m "Description claire du changement"
    git push

## 6. Intégrer le travail
Sur GitHub, ouvrir une Pull Request :
base = feature/integration, compare = votre branche.
L'autre membre relit, puis choisir "Create a merge commit".

## 7. Récupérer le travail intégré dans sa branche
Après avoir commité son travail en cours :

    git switch NOM_DE_MA_BRANCHE
    git pull
    git fetch origin
    git merge origin/feature/integration
    git push

## 8. Publier la version stable
Après les tests de feature/integration, ouvrir une Pull Request :
base = main, compare = feature/integration.
Puis chacun met à jour son main local :

    git switch main
    git pull

## 9. En cas de conflit

    git status
    # ouvrir les fichiers signalés, garder le bon contenu,
    # supprimer les marqueurs <<<<<<<, ======= et >>>>>>>
    git add FICHIER_CORRIGE
    git commit
    git push

Pour annuler la fusion avant le commit : git merge --abort
