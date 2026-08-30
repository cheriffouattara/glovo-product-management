#!/usr/bin/env python3
"""Assemble la specification a partir du registre d'exigences.

Le script ne redige pas a la place de Claude. Il fait le travail mecanique et seulement
lui : tri chronologique, regroupement par statut, rattachement des champs a leur ecran
et des attributs a leur entite, comptage de couverture. Partout ou une analyse est
necessaire, il pose un marqueur A COMPLETER que Claude remplit ensuite.

    python3 build_spec.py spec/ --title "Outil de suivi des ruptures"
"""

import argparse
import json
import os
from collections import OrderedDict, defaultdict

import ledger as ledger_module

DOCS = OrderedDict([
    ("00_index.md", "Index et couverture"),
    ("01_echanges.md", "Echanges horodates"),
    ("02_besoin_consolide.md", "Besoin consolide"),
    ("03_spec_fonctionnelle.md", "Specification fonctionnelle"),
    ("04_modele_donnees.md", "Modele de donnees"),
    ("05_backlog.md", "Backlog priorise"),
    ("06_zones_ombre.md", "Zones d'ombre"),
])

TODO = "<!-- A COMPLETER : %s -->"

STATUS_LABELS = OrderedDict([
    ("decided", "Decide"),
    ("considered", "Envisage"),
    ("open", "Ouvert"),
])


def group_by(entries, key):
    grouped = defaultdict(list)
    for entry in entries:
        grouped[entry.get(key, "")].append(entry)
    return grouped


def children(entries, parent_id, kind=None):
    result = [e for e in entries if e.get("parent") == parent_id and (kind is None or e["type"] == kind)]
    return sorted(result, key=lambda e: e["at_seconds"])


def by_type(entries, kind):
    return sorted([e for e in entries if e["type"] == kind], key=lambda e: e["at_seconds"])


def sentence(text):
    """Termine un enonce par un point quand l'auteur l'a omis."""
    text = text.strip()
    if text and text[-1] not in ".!?:":
        text += "."
    return text


def cite(entry):
    """Rend la reference source d'une entree, toujours horodatee."""
    bits = [entry["at"]]
    if entry.get("speaker"):
        bits.append(entry["speaker"])
    if entry.get("source") == "ocr":
        bits.append("lu a l'ecran")
    elif entry.get("source") == "frame":
        bits.append("vu sur la frame")
    if entry.get("confidence") == "low":
        bits.append("lecture incertaine")
    return "(%s)" % ", ".join(bits)


def write(path, lines):
    with open(path, "w", encoding="utf-8") as handle:
        handle.write("\n".join(lines).rstrip() + "\n")


def doc_exchanges(entries, meta):
    lines = ["# Echanges horodates", "",
             "Tout ce qui a ete dit ou montre en rapport avec l'outil, dans l'ordre de la video.",
             "Chaque ligne renvoie au passage exact, pour pouvoir y retourner sans revoir l'enregistrement.",
             ""]
    for entry in sorted(entries, key=lambda e: (e["at_seconds"], e["id"])):
        speaker = entry.get("speaker") or "intervenant non identifie"
        lines.append("### %s  %s  %s" % (entry["at"], entry["id"], entry["type"]))
        lines.append("")
        lines.append("%s %s" % (entry["statement"], cite(entry)))
        if entry.get("quote"):
            lines.append("")
            lines.append("> %s" % entry["quote"].replace("\n", " "))
        if entry.get("frame"):
            lines.append("")
            lines.append("Appui visuel : `%s`" % entry["frame"])
        lines.append("")
    if not entries:
        lines.append(TODO % "aucune entree dans le registre, relancer l'extraction")
    return lines


def doc_consolidated(entries, meta):
    lines = ["# Besoin consolide", "",
             "Les exigences regroupees par degre de fermete. Ce qui est decide engage le developpement,",
             "ce qui est envisage attend un arbitrage, ce qui est ouvert bloque tant que personne ne tranche.",
             ""]
    for status, label in STATUS_LABELS.items():
        subset = [e for e in entries if e.get("status") == status]
        lines.append("## %s (%d)" % (label, len(subset)))
        lines.append("")
        if not subset:
            lines.append("Rien de releve dans cette categorie.")
            lines.append("")
            continue
        for epic, group in sorted(group_by(subset, "epic").items()):
            heading = epic or "Non rattache a un lot"
            lines.append("### %s" % heading)
            lines.append("")
            for entry in sorted(group, key=lambda e: e["at_seconds"]):
                lines.append("- %s %s %s" % (entry["id"], entry["statement"], cite(entry)))
            lines.append("")
        lines.append(TODO % ("synthese en prose de ce qui precede pour la rubrique %s" % label.lower()))
        lines.append("")
    return lines


def doc_functional(entries, meta):
    actors = by_type(entries, "actor")
    screens = by_type(entries, "screen")
    rules = by_type(entries, "rule")
    statuses = by_type(entries, "status")
    transitions = by_type(entries, "transition")
    pains = by_type(entries, "pain")

    lines = ["# Specification fonctionnelle", "", TODO % "resume du besoin en trois a cinq phrases de prose", "",
             "## Acteurs", ""]
    if actors:
        for entry in actors:
            lines.append("**%s** %s %s" % (entry["id"], sentence(entry["statement"]), cite(entry)))
            lines.append("")
    else:
        lines.append(TODO % "aucun acteur releve, verifier la transcription")
        lines.append("")

    lines += ["## Ecrans et parcours", ""]
    if screens:
        for screen in screens:
            lines.append("### %s  %s" % (screen["id"], screen["statement"]))
            lines.append("")
            lines.append("Vu a %s." % screen["at"] + (" Frame : `%s`." % screen["frame"] if screen.get("frame") else ""))
            lines.append("")
            fields = children(entries, screen["id"], "field")
            if fields:
                lines.append("| Champ | Libelle exact | Type | Contrainte | Source |")
                lines.append("|---|---|---|---|---|")
                for field in fields:
                    notes = field.get("notes") or ""
                    parts = [p.strip() for p in notes.split("|")] if "|" in notes else [notes, ""]
                    kind = parts[0] if parts else ""
                    constraint = parts[1] if len(parts) > 1 else ""
                    lines.append("| %s | %s | %s | %s | %s |" % (
                        field["id"], field["statement"], kind, constraint, field["at"]))
                lines.append("")
            else:
                lines.append(TODO % "champs de cet ecran non releves, ouvrir la frame pleine resolution")
                lines.append("")
            lines.append(TODO % ("role de l'ecran %s dans le parcours" % screen["id"]))
            lines.append("")
    else:
        lines.append(TODO % "aucun ecran releve")
        lines.append("")

    lines += ["## Statuts et transitions", ""]
    if statuses or transitions:
        for entry in statuses:
            lines.append("- %s %s %s" % (entry["id"], entry["statement"], cite(entry)))
        if statuses:
            lines.append("")
        for entry in transitions:
            lines.append("- %s %s %s" % (entry["id"], entry["statement"], cite(entry)))
        if transitions:
            lines.append("")
    else:
        lines.append("Aucun cycle de vie explicite dans la video.")
        lines.append("")

    lines += ["## Regles de gestion", ""]
    if rules:
        for entry in rules:
            lines.append("**%s** %s %s" % (entry["id"], sentence(entry["statement"]), cite(entry)))
            if entry.get("quote"):
                lines.append("")
                lines.append("> %s" % entry["quote"].replace("\n", " "))
            lines.append("")
    else:
        lines.append(TODO % "aucune regle de gestion relevee, elles sont souvent dites a l'oral sans etre affichees")
        lines.append("")

    lines += ["## Points de friction signales", ""]
    if pains:
        for entry in pains:
            lines.append("- %s %s %s" % (entry["id"], entry["statement"], cite(entry)))
        lines.append("")
        lines.append(TODO % "ce que l'outil doit resoudre en priorite au vu de ces frictions")
    else:
        lines.append("Aucune friction explicitement signalee pendant la seance.")
    lines.append("")
    return lines


def doc_data_model(entries, meta):
    lines = ["# Modele de donnees", "",
             "Deduit de ce qui est dit et affiche. Rien n'est ajoute par confort de modelisation.",
             ""]
    entities = by_type(entries, "entity")
    relations = by_type(entries, "relation")

    if entities:
        for entity in entities:
            lines.append("## %s  %s" % (entity["id"], entity["statement"]))
            lines.append("")
            attributes = children(entries, entity["id"], "attribute")
            if attributes:
                lines.append("| Attribut | Libelle | Type suppose | Source |")
                lines.append("|---|---|---|---|")
                for attribute in attributes:
                    lines.append("| %s | %s | %s | %s |" % (
                        attribute["id"], attribute["statement"], attribute.get("notes") or "", attribute["at"]))
            else:
                lines.append(TODO % ("attributs de %s non releves" % entity["id"]))
            lines.append("")
    else:
        lines.append(TODO % "aucune entite relevee")
        lines.append("")

    lines += ["## Relations", ""]
    if relations:
        for entry in relations:
            lines.append("- %s %s %s" % (entry["id"], entry["statement"], cite(entry)))
        lines.append("")
    else:
        lines.append(TODO % "relations entre entites a deduire des ecrans et des regles")
        lines.append("")

    lines.append(TODO % "schema textuel ou mermaid une fois les entites confirmees")
    lines.append("")
    return lines


def doc_backlog(entries, meta):
    stories = by_type(entries, "story")
    lines = ["# Backlog priorise", ""]

    mvp = [s for s in stories if s.get("mvp")]
    rest = [s for s in stories if not s.get("mvp")]

    def render(group, heading, empty_note):
        block = ["## %s (%d)" % (heading, len(group)), ""]
        if not group:
            block.append(empty_note)
            block.append("")
            return block
        for story in sorted(group, key=lambda s: (str(s.get("priority") or "zzz"), s["at_seconds"])):
            block.append("### %s  %s" % (story["id"], story["statement"]))
            block.append("")
            details = []
            if story.get("priority"):
                details.append("priorite %s" % story["priority"])
            if story.get("epic"):
                details.append("lot %s" % story["epic"])
            details.append("origine %s" % story["at"])
            line = ", ".join(details)
            block.append(line[:1].upper() + line[1:] + ".")
            block.append("")
            if story.get("acceptance"):
                block.append("Criteres d'acceptation :")
                block.append("")
                for criterion in story["acceptance"]:
                    block.append("- %s" % criterion)
                block.append("")
            else:
                block.append(TODO % ("criteres d'acceptation de %s" % story["id"]))
                block.append("")
        return block

    lines += render(mvp, "Perimetre MVP", "Aucune story marquee MVP. Trancher le perimetre avant de chiffrer.")
    lines += render(rest, "Hors MVP", "Aucune story hors MVP relevee.")

    if not stories:
        lines.append(TODO % "rediger les user stories a partir des regles et des ecrans du registre")
        lines.append("")
    return lines


def doc_open(entries, meta):
    flagged = [e for e in entries if e.get("status") == "open" or e.get("confidence") == "low"]
    lines = ["# Zones d'ombre", "",
             "Ce qui doit etre tranche avant d'ecrire du code. Chaque point renvoie au passage",
             "de la video qui l'a souleve, pour pouvoir le rejouer devant la personne concernee.",
             ""]
    if not flagged:
        lines.append("Aucun point en suspens dans le registre. Verifier tout de meme que les regles")
        lines.append("de gestion couvrent les cas limites, ils sont rarement evoques en reunion.")
        lines.append("")
        return lines

    lines.append("| Point | Horodatage | Nature | A trancher par |")
    lines.append("|---|---|---|---|")
    for entry in sorted(flagged, key=lambda e: e["at_seconds"]):
        nature = "question ouverte" if entry.get("status") == "open" else "lecture incertaine"
        owner = entry.get("speaker") or TODO % "responsable"
        lines.append("| %s %s | %s | %s | %s |" % (entry["id"], entry["statement"], entry["at"], nature, owner))
    lines.append("")
    lines.append(TODO % "reformuler chaque point en question fermee, prete a etre posee en reunion")
    lines.append("")
    return lines


def doc_index(entries, meta, generated):
    counts = defaultdict(int)
    for entry in entries:
        counts[entry["type"]] += 1
    lines = ["# %s" % (meta.get("title") or "Specification issue de la video"), ""]
    if meta.get("video"):
        lines.append("Source : `%s`." % meta["video"])
        lines.append("")
    lines.append("Registre : %d entrees." % len(entries))
    lines.append("")
    lines.append("| Document | Contenu |")
    lines.append("|---|---|")
    for name in generated:
        lines.append("| [%s](%s) | %s |" % (name, name, DOCS[name]))
    lines.append("")
    lines.append("## Couverture du registre")
    lines.append("")
    lines.append("| Type | Entrees |")
    lines.append("|---|---|")
    for kind in sorted(ledger_module.TYPES):
        lines.append("| %s | %d |" % (kind, counts.get(kind, 0)))
    lines.append("")
    gaps = [kind for kind in ("actor", "screen", "rule", "entity", "story") if not counts.get(kind)]
    if gaps:
        lines.append("Manque a l'appel : %s. Une specification sans ces elements n'est pas implementable." % ", ".join(gaps))
        lines.append("")
    return lines


BUILDERS = OrderedDict([
    ("01_echanges.md", doc_exchanges),
    ("02_besoin_consolide.md", doc_consolidated),
    ("03_spec_fonctionnelle.md", doc_functional),
    ("04_modele_donnees.md", doc_data_model),
    ("05_backlog.md", doc_backlog),
    ("06_zones_ombre.md", doc_open),
])


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("workdir", help="dossier contenant ledger.jsonl")
    parser.add_argument("--outdir", help="dossier de sortie, par defaut WORKDIR/spec")
    parser.add_argument("--title")
    parser.add_argument("--video")
    args = parser.parse_args(argv)

    entries = ledger_module.load(args.workdir)
    for entry in entries:
        entry.setdefault("at_seconds", ledger_module.parse_ts(entry["at"]))

    meta = {}
    context_path = os.path.join(args.workdir, "context.json")
    if os.path.exists(context_path):
        with open(context_path, encoding="utf-8") as handle:
            meta = json.load(handle)
    if args.title:
        meta["title"] = args.title
    if args.video:
        meta["video"] = args.video

    outdir = args.outdir or os.path.join(args.workdir, "spec")
    os.makedirs(outdir, exist_ok=True)

    for name, builder in BUILDERS.items():
        write(os.path.join(outdir, name), builder(entries, meta))
    write(os.path.join(outdir, "00_index.md"), doc_index(entries, meta, list(BUILDERS)))

    print("%d documents ecrits dans %s" % (len(BUILDERS) + 1, outdir))
    todo = 0
    for name in list(BUILDERS) + ["00_index.md"]:
        with open(os.path.join(outdir, name), encoding="utf-8") as handle:
            todo += handle.read().count("A COMPLETER")
    print("%d marqueurs A COMPLETER restent a traiter" % todo)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
