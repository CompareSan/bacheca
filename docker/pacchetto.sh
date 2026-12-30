#!/bin/sh
# Mette i file di questa versione nella cartella della bacheca, la prima volta e a ogni aggiornamento.
# Non tocca ciò che è della Scuola: .env, backup e certificati.
set -eu
errore() { echo "✗ $*" >&2; exit 1; }

[ -d /bacheca ] || errore "Manca la cartella: docker run --rm -v /opt/bacheca:/bacheca <questo pacchetto>"
cd /bacheca
[ ! -e .git ] || errore "Questa cartella è una copia del codice con git: si aggiorna con ./bacheca aggiorna."
[ -w . ] || errore "Non posso scrivere nella cartella della bacheca: prova con sudo."

# Prima la copia intera: se manca spazio ci si ferma qui, con la versione di prima al suo posto.
rm -rf .nuova
trap 'rm -rf .nuova' EXIT
cp -R /pacchetto .nuova

mkdir -p docker/certificati supabase docs
# Queste cartelle si sostituiscono: una migration rimasta da un'altra versione verrebbe applicata.
for c in docker/db docker/backup supabase/migrations; do
  rm -rf "$c"
  mv ".nuova/$c" "$c"
done
mv -f .nuova/docs/runbook.md docs/runbook.md
mv -f .nuova/docker/certificati/.gitignore docker/certificati/.gitignore
# `mv` e non `cp`: ./bacheca può essere in esecuzione, e deve finire di leggere il file di prima.
for f in LICENSE .env.example bacheca compose.yml .versione; do mv -f ".nuova/$f" "$f"; done
echo "Bacheca, versione $(sed -n 's/^VERSIONE=//p' .versione)."
[ -e .env ] || echo "Ora, dalla cartella della bacheca: ./bacheca installa"
