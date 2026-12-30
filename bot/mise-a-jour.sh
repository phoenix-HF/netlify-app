#!/bin/bash
# Met à jour le bot sur le NAS avec la dernière version préparée par GitHub (.github/workflows/bot.yml).
# À lancer en root par le Planificateur de tâches de DSM, voir README.md. Ne touche ni à config.env ni à data/.
# Si la nouvelle version ne démarre pas, remet la précédente. Le résultat est dans mise-a-jour.log.
set -u
export PATH="$PATH:/usr/local/bin:/usr/bin:/bin"
ADRESSE="${ADRESSE:-https://github.com/phoenix-HF/netlify-app/releases/download/bot/bot-phoenix.tar.gz}"
CONTENEUR=bot-phoenix

noter() { echo "$(date '+%d/%m/%Y %H:%M') $*" | tee -a mise-a-jour.log; }

# Construit et relance le bot, puis vérifie qu'il tient sans redémarrer.
lancer() {
  docker compose -p "$PROJET" up -d --build >> "$TEMP/sortie" 2>&1 || return 1
  sleep "${ATTENTE:-30}"
  [ "$(docker inspect -f '{{.State.Running}} {{.RestartCount}}' "$CONTENEUR" 2>/dev/null)" = "true 0" ]
}

principal() {
  cd "$(dirname "$0")" || exit 1
  TEMP=$(mktemp -d) || exit 1
  trap 'rm -rf "$TEMP"' EXIT
  if [ ! -f config.env ]; then noter "config.env manque dans ce dossier, rien n'est fait."; exit 1; fi

  if ! curl -fsSL --retry 3 --max-time 120 -o "$TEMP/bot.tar.gz" "$ADRESSE"; then
    noter "Téléchargement impossible, nouvel essai la prochaine fois."; exit 1
  fi
  empreinte=$(sha256sum "$TEMP/bot.tar.gz" | cut -d' ' -f1)
  if [ "$empreinte" = "$(cat version.txt 2>/dev/null)" ]; then echo "Déjà à jour."; exit 0; fi
  if [ "$empreinte" = "$(cat version-refusee.txt 2>/dev/null)" ]; then echo "Cette version n'a pas démarré, on attend la suivante."; exit 0; fi
  mkdir "$TEMP/nouveau" "$TEMP/ancien"
  if ! tar -xzf "$TEMP/bot.tar.gz" -C "$TEMP/nouveau" || [ ! -f "$TEMP/nouveau/bot.py" ]; then
    noter "Fichier téléchargé illisible, rien n'est changé."; exit 1
  fi

  # Garde le nom du projet donné dans Container Manager.
  PROJET=$(docker inspect -f '{{index .Config.Labels "com.docker.compose.project"}}' "$CONTENEUR" 2>/dev/null)
  PROJET=${PROJET:-bot-phoenix}
  for fichier in "$TEMP"/nouveau/* "$TEMP"/nouveau/.[!.]*; do
    nom=$(basename "$fichier")
    [ -f "$nom" ] && cp -p "$nom" "$TEMP/ancien/"
  done
  mkdir -p data
  cp -R "$TEMP/nouveau/." .
  if lancer; then
    echo "$empreinte" > version.txt
    rm -f version-refusee.txt
    docker image prune -f --filter label=phoenix.bot=oui > /dev/null 2>&1 # anciennes images du bot seulement
    noter "Bot mis à jour."
    exit 0
  fi

  { tail -n 15 "$TEMP/sortie"; docker logs --tail 15 "$CONTENEUR"; } >> mise-a-jour.log 2>&1
  cp -R "$TEMP/ancien/." .
  if lancer; then
    echo "$empreinte" > version-refusee.txt
    noter "La nouvelle version n'a pas démarré : l'ancienne est remise."
  else
    noter "Le bot ne démarre plus, même avec l'ancienne version. Regarde son journal dans Container Manager."
  fi
  exit 1
}

# Tout est dans une fonction, lue en entier avant de démarrer : le script peut se remplacer lui-même.
principal; exit
