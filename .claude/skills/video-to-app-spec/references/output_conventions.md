# Conventions de sortie

## Horodatage

Format `HH:MM:SS`, meme sous une heure de video. La normalisation a l'import accepte
`MM:SS` et complete. Un horodatage designe le moment ou l'element apparait ou est enonce,
pas le moment ou la discussion s'y rapportant se termine.

Quand une exigence se construit sur plusieurs echanges eloignes, prendre l'horodatage du
passage le plus explicite et citer les autres dans `notes`.

## Citation

Le champ `quote` reprend la transcription telle quelle, y compris les hesitations et les
tournures orales. Ne pas nettoyer, ne pas reformuler, ne pas traduire. C'est la piece
justificative, sa valeur tient a sa fidelite. La reformulation propre va dans `statement`.

Quand la source est l'OCR, `quote` porte le texte lu a l'ecran, tel que rendu par tesseract
si la lecture est sure, sinon laisser vide et marquer `confidence: low`.

## Nommage

Les identifiants sont attribues par le script, ne pas les ecrire a la main sauf pour
reprendre un parent. Les references croisees dans les documents rediges utilisent
l'identifiant, jamais une paraphrase : ecrire "la regle RUL-004" plutot que "la regle des
quarante-huit heures".

Les libelles d'ecran et de champ reprennent l'orthographe vue a l'ecran, accents et
majuscules compris, meme si elle est fautive. La correction se signale dans `notes`.

## Statement

Une phrase, a l'indicatif present, sans modalisateur. "Une rupture non traitee sous 48h
remonte au responsable MFC" et non "il faudrait que les ruptures remontent". Le degre de
fermete est porte par `status`, pas par la formulation.

Pour une `story`, garder la forme complete "En tant que X je veux Y pour Z". Les criteres
d'acceptation sont observables et verifiables, chacun tenant sur une ligne.

## Marqueurs A COMPLETER

`build_spec.py` pose des marqueurs HTML aux endroits ou une analyse est attendue. Les
remplacer par le contenu annonce, puis supprimer le marqueur. Un document livre a Cheriff ne
doit plus en contenir aucun. Le script en affiche le decompte a chaque execution, ce qui
donne l'etat d'avancement.

Relancer `build_spec.py` ecrase les documents et donc les completions. Ne le relancer
qu'apres modification du registre, et reappliquer les completions ensuite. Sur une iteration
longue, travailler dans une copie du dossier `spec/spec/`.

## Redaction des parties en prose

Pas de tiret cadratin. Pas de lexique IA. Prose majoritaire dans les sections d'analyse,
gras reserve aux identifiants et aux libelles. Pas d'introduction qui annonce le plan, pas de
conclusion qui recapitule. Les tableaux de champs et les listes de criteres restent sous
forme de tableaux et de listes, les mettre en prose les rendrait illisibles.
