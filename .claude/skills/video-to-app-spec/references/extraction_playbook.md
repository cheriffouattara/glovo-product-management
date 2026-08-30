# Reperer une exigence dans un echange

L'extraction est le seul moment ou le jugement compte vraiment. Les scripts trient et
assemblent, ils ne decident pas de ce qui est une exigence.

## Passer une premiere fois sans rien ecrire

Lire `reading_guide.md` de bout en bout avant de creer la moindre entree. Une reunion revient
sur ses propres decisions, et une regle enoncee a la douzieme minute est parfois contredite a
la trentieme. Qui extrait au fil de l'eau enregistre les deux et se retrouve avec un registre
incoherent.

Pendant cette lecture, reperer les ruptures : le moment ou on passe du contexte au besoin, le
moment ou quelqu'un partage son ecran, le moment ou la discussion derive. Ces bornes servent
au decoupage en lots.

## Ce qui est une exigence et ce qui n'en est pas

Une exigence dit quelque chose sur ce que l'outil devra faire, contenir ou empecher. Le
reste est du contexte, utile pour comprendre, inutile dans le registre.

Sont des exigences : une regle de gestion, un champ montre a l'ecran, un statut, un
enchainement d'etapes, une contrainte de delai ou de volume, un droit d'acces, un acteur, un
point de friction sur l'existant qui appelle une reponse.

N'en sont pas : l'historique du projet, les considerations budgetaires generales, les
anecdotes sur l'ancien prestataire, l'organisation de la reunion elle-meme. Ces elements
peuvent alimenter le resume final sans passer par le registre.

## Formulations a guetter dans la transcription

Les regles de gestion se signalent par des conditionnels et des seuils : "si le stock passe
sous", "au bout de deux jours", "sauf quand c'est un produit frais", "il faut que ce soit
valide par". Ces phrases sont rarement repetees et n'apparaissent jamais a l'ecran, elles
sont la premiere chose qui se perd si personne ne les note.

Les decisions se signalent par une cloture : "on part la-dessus", "d'accord on fait comme
ca", "acte". Verifier qu'aucun retour en arriere ne suit.

Les points ouverts se signalent par une absence de reponse. Quelqu'un pose une question et la
discussion enchaine sur autre chose. Ce silence est un point ouvert, il faut l'attraper meme
si personne ne l'a formule comme tel.

Les frictions se signalent par de l'agacement : "c'est la galere", "on perd un temps fou",
"a chaque fois il faut ressaisir". Elles indiquent les priorites reelles bien mieux que les
declarations d'intention.

Les contraintes implicites passent souvent dans une subordonnee : "comme on est sur Excel
aujourd'hui", "vu qu'on n'a pas d'acces au serveur". Les relever en `constraint`.

## Ce que l'OCR apporte

L'OCR donne les libelles exacts et rien d'autre. Un ecran montre trente secondes dans une
demo livre la liste complete des champs d'un formulaire, ce qu'aucune description orale ne
fera jamais avec cette precision. En contrepartie il ne dit ni le type des champs, ni les
controles, ni ce qui se passe apres validation. Ces informations sont dans l'audio.

Croiser systematiquement : l'ecran donne la structure, la parole donne le comportement. Un
champ vu a l'ecran sans commentaire oral reste une entree `field` avec `notes` vide, ce qui
se verra ensuite comme un trou dans le tableau.

Quand un libelle porte a consequence, ouvrir la frame pleine resolution plutot que de
recopier la sortie tesseract. Les polices fines et les fonds colores produisent des lectures
fausses qui ont l'air plausibles.

## Convertir un passage en entrees

Passage transcrit a 00:14:20, Awa parle :

> alors nous ce qu'on veut c'est que quand une rupture est declaree et qu'elle bouge pas
> pendant deux jours ben ca remonte automatiquement au responsable du MFC parce que
> aujourd'hui on s'en rend compte au bout d'une semaine

Cela produit trois entrees, pas une.

La regle : `type: rule`, statement "Une rupture non traitee sous 48h remonte automatiquement
au responsable MFC", `quote` reprend le passage, `status: decided` si personne ne conteste
ensuite, `speaker: Awa`.

La friction sur l'existant : `type: pain`, statement "Les ruptures dormantes ne sont
detectees qu'au bout d'une semaine", meme horodatage.

Le statut implicite : "une rupture qui bouge pas" suppose qu'une rupture a des etats. Si le
cycle de vie n'est pas explicite ailleurs dans la video, cela devient un `open` : "Cycle de
vie d'une rupture non defini, la regle des 48h suppose un statut non traitee".

Cette derniere entree est celle que l'on oublie. C'est aussi celle qui evite trois semaines
de developpement sur une hypothese fausse.

## Deduire le modele de donnees

Les entites se lisent dans les noms qui reviennent et qui portent des attributs : rupture,
fournisseur, SKU, commande. Un nom qui apparait une fois sans attribut n'est pas une entite,
c'est un mot.

Les relations se lisent dans les ecrans autant que dans la parole. Une liste deroulante de
fournisseurs sur le formulaire de rupture dit qu'une rupture pointe vers un fournisseur. Un
tableau imbrique dit une relation un a plusieurs.

Ne pas ajouter les entites techniques que le modele appelle naturellement, utilisateur,
journal d'audit, referentiel, si personne ne les a evoquees. Elles relevent de la conception,
pas de la restitution. Si leur absence est un probleme, cela se dit dans les zones d'ombre.

## Ecrire les user stories

Les stories ne se relevent pas, elles se deduisent. Une story regroupe un acteur, un ecran et
les regles qui s'y appliquent. Son horodatage est celui du passage ou le besoin est le plus
clairement exprime.

Les criteres d'acceptation viennent des regles du registre, pas de l'imagination. Une story
dont on ne sait pas ecrire les criteres a partir du registre signale un trou : la question
correspondante va dans les zones d'ombre.

Le perimetre MVP se deduit des frictions. Ce qui fait perdre du temps tous les jours passe
avant ce qui a ete evoque une fois en fin de reunion.

## Pieges frequents

Prendre une hypothese pour une decision. "On pourrait imaginer que" n'est pas "on fait".
Dans le doute, `considered`.

Attribuer a l'outil ce qui releve du processus. "Il faudra que les equipes remontent les
ruptures le matin" est une regle d'organisation, pas une fonctionnalite, sauf si quelqu'un
precise que l'outil doit le rappeler.

Fusionner deux exigences proches parce qu'elles se ressemblent. `ledger.py validate` signale
les doublons probables, mais deux regles voisines qui different sur un seuil sont deux regles.

Perdre le locuteur. Savoir qui a enonce une regle determine qui pourra la confirmer, et une
regle sans porteur identifie ne se tranche jamais.
