---
name: video-to-app-spec
description: >
  Transforme un enregistrement video en specification d'application prete a etre developpee.
  Utiliser DES QUE Cheriff fournit une video ou un enregistrement et veut en tirer de quoi
  concevoir ou faire developper un outil : reunion de cadrage filmee, atelier de recueil de
  besoin, comite produit, demonstration d'un outil existant a refondre ou a remplacer, seance
  ou quelqu'un decrit un processus metier a informatiser. Declencher meme sans le mot
  "specification" : "on a filme la reunion sur l'appli, sors-moi ce qu'il faut developper",
  "extrais de cette video tous les echanges lies a l'outil", "qu'est-ce qui a ete decide sur
  l'application dans cet enregistrement", "fais le cahier des charges a partir de cette
  reunion", "transforme cette demo en specs", "sors le backlog de cet atelier", "quelles
  regles de gestion ont ete evoquees dans cette video". Produit les echanges horodates, le
  besoin consolide, la spec fonctionnelle avec ecrans et regles, le modele de donnees, un
  backlog en user stories et le registre des points a trancher. S'appuie sur la skill
  video-reader pour la lecture image par image et la transcription. Ne PAS utiliser quand
  Cheriff veut seulement un compte rendu ou un resume de la video sans intention de
  construire un outil : dans ce cas video-reader suffit.
---

# Video vers specification d'application

Une reunion filmee contient tout ce qu'il faut pour construire un outil, mais dans le
desordre : une regle de gestion lachee en passant, un ecran montre trente secondes, une
decision revenue sur trois fois, un point laisse en suspens que personne ne note. Cette
skill fait le tri et rend une specification ou chaque exigence reste rattachee au passage
qui l'a produite.

Elle ne lit pas la video elle-meme. C'est `video-reader` qui echantillonne les images,
applique l'OCR et transcrit l'audio. Cette skill part de sa sortie.

## Chaine complete

**Etape 1, lire la video.** Lancer `video-reader` sur le fichier. Pour une reunion de
cadrage ou l'essentiel se joue a l'oral, peu de frames suffisent. Pour une demonstration
d'outil ou les ecrans portent l'information, il en faut beaucoup plus.

```bash
python3 CHEMIN/video-reader/scripts/run.py "reunion.mp4" --outdir sortie --max-frames 25 --lang fr
python3 CHEMIN/video-reader/scripts/run.py "demo_outil.mp4" --outdir sortie --max-frames 80 --lang fr
```

**Etape 2, preparer l'espace de travail.**

```bash
python3 scripts/init_workspace.py sortie --workdir spec --title "Nom de l'outil"
```

**Etape 3, lire le guide avant tout.** Ouvrir `sortie/reading_guide.md` en entier, du debut
a la fin. C'est la que l'OCR et la parole sont deja apparies. Ne pas commencer a extraire
des exigences en survolant, une regle de gestion tient souvent en une demi-phrase au milieu
d'une digression.

**Etape 4, extraire les exigences dans le registre.** Ecrire un fichier JSON contenant une
entree par element releve, puis l'importer. Le detail des champs est dans
`references/schema.md`, la methode dans `references/extraction_playbook.md`.

```bash
python3 scripts/ledger.py import spec entrees.json
python3 scripts/ledger.py validate spec
```

La validation signale les entrees sans citation source, les user stories sans critere
d'acceptation, les parents inconnus et les doublons probables. Corriger avant de continuer.

**Etape 5, assembler la specification.**

```bash
python3 scripts/build_spec.py spec
```

Sept documents sont ecrits dans `spec/spec/`. Ils contiennent des marqueurs
`<!-- A COMPLETER : ... -->` a chaque endroit ou une analyse est attendue. Le script fait le
travail mecanique, le raisonnement reste a faire. Reprendre chaque marqueur et le remplacer
par le contenu qu'il annonce, puis relancer `build_spec.py` seulement si le registre change,
sinon les completions seraient ecrasees.

**Etape 6, restituer.** Presenter a Cheriff le resume court prevu dans
`templates/synthese.md`, en pointant vers les documents. Ne pas deverser la specification
entiere dans la conversation.

## Ce qui est produit

| Document | Contenu |
|---|---|
| `00_index.md` | point d'entree, couverture du registre par type |
| `01_echanges.md` | tous les echanges lies a l'outil, dans l'ordre de la video, horodates |
| `02_besoin_consolide.md` | exigences dedoublonnees, separees en decide, envisage, ouvert |
| `03_spec_fonctionnelle.md` | acteurs, ecrans avec leurs champs, statuts, regles de gestion, frictions |
| `04_modele_donnees.md` | entites, attributs, relations |
| `05_backlog.md` | user stories avec criteres d'acceptation, perimetre MVP separe du reste |
| `06_zones_ombre.md` | ce qui doit etre tranche avant de developper, avec le porteur |

## Les trois degres de fermete

La distinction porte toute la valeur de la restitution. Une reunion melange en permanence ce
qui est acte et ce qui est pense a voix haute, et confondre les deux fait developper des
choses que personne n'avait validees.

**Decide** vaut engagement. Quelqu'un a tranche et personne n'est revenu dessus ensuite dans
la video. Verifier ce dernier point, une decision de la dixieme minute est parfois annulee a
la quarantieme.

**Envisage** couvre les pistes evoquees sans arbitrage, les "on pourrait", les propositions
restees sans reponse. Elles vont dans la spec mais hors perimetre MVP.

**Ouvert** designe ce qui a ete explicitement laisse en suspens, ou ce sur quoi deux
personnes se sont contredites sans conclure. Chaque point ouvert atterrit dans
`06_zones_ombre.md` avec la personne qui doit trancher.

## Regles absolues

Ne jamais inventer un libelle de champ, un statut, un chiffre, un nom d'entite ou une regle
qui n'apparait ni dans la transcription ni dans l'OCR. Une specification issue d'une video
tire sa valeur de sa tracabilite. Une exigence ajoutee par confort de modelisation, meme
juste, contamine l'ensemble parce que plus personne ne sait ce qui vient de la reunion.

Quand la lecture est douteuse, marquer l'entree en `confidence: low` plutot que de combler.
La validation la fera remonter et elle se retrouvera dans les zones d'ombre.

Chaque entree porte son horodatage. Une exigence sans timestamp oblige a revoir la video pour
la verifier, ce qui annule l'interet de l'exercice.

Reprendre le libelle exact des champs vus a l'ecran, pas une paraphrase. L'OCR se trompe sur
les polices fines et les fonds colores, donc ouvrir la frame pleine resolution quand un
libelle porte a consequence.

## Redaction

Les documents produits sont relus par des tiers, developpeurs ou management. Appliquer le
protocole anti-marqueurs IA : pas de tiret cadratin, pas de lexique IA, prose majoritaire
plutot que listes a puces dans les parties redigees, gras minimal, pas de triplets
systematiques, longueurs de phrases variees, pas d'introduction qui annonce ni de conclusion
qui recapitule. Les tableaux restent des tableaux, l'enumeration de champs n'a pas a etre
mise en prose.

## References

`references/schema.md` : tous les champs d'une entree du registre et les valeurs admises.

`references/extraction_playbook.md` : comment reperer une exigence dans un echange, exemples
de conversion d'un passage en entrees, pieges frequents.

`references/output_conventions.md` : conventions de nommage, d'horodatage et de citation.

## Arborescence de travail

```
spec/
├── context.json            metadonnees de la video et titre de l'outil
├── ledger.jsonl            registre des exigences, une par ligne
├── entries.example.json    modele d'entrees genere a l'initialisation
└── spec/                   les sept documents assembles
```
