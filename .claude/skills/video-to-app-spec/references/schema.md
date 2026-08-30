# Schema d'une entree du registre

Le registre est un fichier JSONL, `spec/ledger.jsonl`, une entree par ligne. On l'alimente
par lot avec `ledger.py import`, en passant un tableau JSON. L'ajout unitaire par
`ledger.py add` existe mais sert surtout aux corrections apres coup.

## Champs

| Champ | Obligatoire | Contenu |
|---|---|---|
| `type` | oui | nature de l'element, voir la liste ci-dessous |
| `at` | oui | horodatage `HH:MM:SS` ou `MM:SS`, normalise a l'import |
| `statement` | oui | l'enonce reformule, factuel, une phrase |
| `quote` | recommande | citation exacte du passage, sans retouche |
| `speaker` | recommande | qui parle, tel qu'identifiable dans la video |
| `source` | oui | `transcript`, `ocr`, `frame` ou `mixed` |
| `status` | oui | `decided`, `considered` ou `open` |
| `confidence` | oui | `high`, `medium` ou `low` |
| `parent` | selon type | identifiant de l'element parent, par exemple `SCR-002` |
| `epic` | non | lot fonctionnel de rattachement |
| `notes` | non | precisions, voir la convention par type |
| `frame` | non | chemin de la frame qui appuie l'entree |
| `priority` | non | `P1`, `P2`, `P3`, utilise pour trier le backlog |
| `mvp` | non | booleen, place la story dans le perimetre MVP |
| `acceptance` | pour `story` | liste de criteres d'acceptation |
| `id` | non | attribue automatiquement si absent |

Les valeurs par defaut sont `status: considered`, `confidence: medium`,
`source: transcript`.

## Types et prefixes d'identifiant

| Type | Prefixe | Usage | Parent attendu |
|---|---|---|---|
| `actor` | ACT | un role qui utilise l'outil | aucun |
| `screen` | SCR | un ecran ou une vue montree ou decrite | aucun |
| `field` | FLD | un champ de formulaire | l'ecran |
| `status` | STA | un statut du cycle de vie d'un objet | aucun |
| `transition` | TRA | un passage d'un statut a un autre | aucun |
| `rule` | RUL | une regle de gestion | aucun |
| `entity` | ENT | une entite du modele de donnees | aucun |
| `attribute` | ATT | un attribut d'entite | l'entite |
| `relation` | REL | un lien entre deux entites | aucun |
| `story` | US | une user story | aucun |
| `pain` | PAI | une friction signalee sur l'existant | aucun |
| `decision` | DEC | un arbitrage de cadrage | aucun |
| `constraint` | CON | une contrainte technique, legale ou budgetaire | aucun |
| `open` | QST | un point explicitement laisse en suspens | aucun |

## Convention du champ `notes`

Pour un `field`, `notes` porte le type et la contrainte separes par une barre verticale :
`"texte | obligatoire, controle contre le referentiel"`. Le script decoupe sur cette barre
pour remplir les deux colonnes du tableau des champs.

Pour un `attribute`, `notes` porte le type suppose : `"date"`, `"entier"`, `"booleen"`.

Ailleurs, `notes` est libre.

## Ordre d'ecriture

Les entrees sont normalisees dans l'ordre du tableau importe, donc un parent doit apparaitre
avant ses enfants. Ecrire l'ecran, puis ses champs, puis l'ecran suivant. Les identifiants
sont attribues sequentiellement par type, ce qui rend `SCR-001` predictible : c'est le
premier ecran du fichier.

Si l'ordre est casse, `ledger.py validate` signale les parents inconnus.

## Exemple

```json
[
  {
    "type": "screen",
    "at": "00:11:30",
    "statement": "Ecran de saisie d'une rupture",
    "source": "ocr",
    "status": "decided",
    "frame": "frames/00-11-30.jpg",
    "epic": "Saisie"
  },
  {
    "type": "field",
    "at": "00:11:42",
    "parent": "SCR-001",
    "statement": "Reference SKU",
    "notes": "texte | obligatoire, controle contre le referentiel",
    "source": "ocr",
    "status": "decided",
    "confidence": "high"
  },
  {
    "type": "story",
    "at": "00:18:00",
    "statement": "En tant que category manager je declare une rupture pour qu'elle soit tracee",
    "quote": "je dois pouvoir declarer vite, en trois clics",
    "speaker": "Cheriff",
    "source": "transcript",
    "status": "decided",
    "priority": "P1",
    "mvp": true,
    "epic": "Saisie",
    "acceptance": [
      "le SKU est controle contre le referentiel",
      "la date de constat est prerenseignee a aujourd'hui"
    ]
  }
]
```
