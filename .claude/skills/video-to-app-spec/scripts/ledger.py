#!/usr/bin/env python3
"""Registre des exigences extraites d'une video.

Chaque exigence relevee dans une reunion filmee ou une demonstration d'outil devient
une entree horodatee, tracable jusqu'au passage qui l'a produite. Le registre est un
fichier JSONL, une entree par ligne, lisible et diffable.

Usage courant :

    python3 ledger.py init      spec/
    python3 ledger.py import    spec/ entries.json
    python3 ledger.py add       spec/ --type rule --at 00:12:34 --statement "..." --quote "..."
    python3 ledger.py list      spec/ --type screen
    python3 ledger.py validate  spec/
    python3 ledger.py stats     spec/
"""

import argparse
import json
import os
import re
import sys

LEDGER_NAME = "ledger.jsonl"

# Prefixe d'identifiant par type d'entree.
TYPES = {
    "actor": "ACT",
    "screen": "SCR",
    "field": "FLD",
    "status": "STA",
    "transition": "TRA",
    "rule": "RUL",
    "entity": "ENT",
    "attribute": "ATT",
    "relation": "REL",
    "story": "US",
    "pain": "PAI",
    "decision": "DEC",
    "constraint": "CON",
    "open": "QST",
}

STATUSES = ("decided", "considered", "open")
CONFIDENCES = ("high", "medium", "low")
SOURCES = ("transcript", "ocr", "frame", "mixed")

TS_RE = re.compile(r"^(?:(\d{1,2}):)?(\d{1,2}):(\d{2})$")


def ledger_path(workdir):
    return os.path.join(workdir, LEDGER_NAME)


def parse_ts(value):
    """Rend le nombre de secondes pour un horodatage HH:MM:SS ou MM:SS."""
    match = TS_RE.match(value.strip())
    if not match:
        raise ValueError("horodatage attendu au format HH:MM:SS ou MM:SS, recu %r" % value)
    hours, minutes, seconds = match.groups()
    total = int(minutes) * 60 + int(seconds)
    if hours:
        total += int(hours) * 3600
    return total


def format_ts(seconds):
    seconds = int(seconds)
    return "%02d:%02d:%02d" % (seconds // 3600, (seconds % 3600) // 60, seconds % 60)


def load(workdir):
    path = ledger_path(workdir)
    if not os.path.exists(path):
        return []
    entries = []
    with open(path, encoding="utf-8") as handle:
        for lineno, line in enumerate(handle, 1):
            line = line.strip()
            if not line:
                continue
            try:
                entries.append(json.loads(line))
            except json.JSONDecodeError as error:
                raise SystemExit("ligne %d de %s illisible : %s" % (lineno, path, error))
    return entries


def save(workdir, entries):
    path = ledger_path(workdir)
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as handle:
        for entry in entries:
            handle.write(json.dumps(entry, ensure_ascii=False, sort_keys=True) + "\n")
    os.replace(tmp, path)


def next_id(entries, kind):
    prefix = TYPES[kind]
    used = 0
    pattern = re.compile(r"^%s-(\d+)$" % re.escape(prefix))
    for entry in entries:
        match = pattern.match(entry.get("id", ""))
        if match:
            used = max(used, int(match.group(1)))
    return "%s-%03d" % (prefix, used + 1)


def normalise(entry, entries):
    """Complete et verifie une entree avant ecriture."""
    kind = entry.get("type")
    if kind not in TYPES:
        raise ValueError("type inconnu %r, valeurs admises : %s" % (kind, ", ".join(sorted(TYPES))))

    at = entry.get("at")
    if not at:
        raise ValueError("entree sans horodatage : %r" % entry.get("statement", "")[:60])
    entry["at_seconds"] = parse_ts(at)
    entry["at"] = format_ts(entry["at_seconds"])

    if not entry.get("statement"):
        raise ValueError("entree sans enonce a %s" % entry["at"])

    entry.setdefault("status", "considered")
    if entry["status"] not in STATUSES:
        raise ValueError("status %r invalide, valeurs admises : %s" % (entry["status"], ", ".join(STATUSES)))

    entry.setdefault("confidence", "medium")
    if entry["confidence"] not in CONFIDENCES:
        raise ValueError("confidence %r invalide" % entry["confidence"])

    entry.setdefault("source", "transcript")
    if entry["source"] not in SOURCES:
        raise ValueError("source %r invalide, valeurs admises : %s" % (entry["source"], ", ".join(SOURCES)))

    for key in ("speaker", "quote", "parent", "epic", "notes", "frame", "priority"):
        entry.setdefault(key, "")

    if "acceptance" not in entry:
        entry["acceptance"] = []
    if not isinstance(entry["acceptance"], list):
        raise ValueError("acceptance doit etre une liste pour %s" % entry.get("id", entry["at"]))

    entry.setdefault("mvp", False)

    if not entry.get("id"):
        entry["id"] = next_id(entries, kind)
    return entry


def tokens(text):
    return {token for token in re.split(r"[^\w]+", text.lower()) if len(token) > 3}


def similar(left, right):
    a, b = tokens(left), tokens(right)
    if not a or not b:
        return 0.0
    return len(a & b) / float(len(a | b))


def cmd_init(args):
    os.makedirs(args.workdir, exist_ok=True)
    path = ledger_path(args.workdir)
    if os.path.exists(path):
        print("registre deja present : %s (%d entrees)" % (path, len(load(args.workdir))))
        return 0
    open(path, "w", encoding="utf-8").close()
    print("registre cree : %s" % path)
    return 0


def cmd_add(args):
    entries = load(args.workdir)
    entry = {
        "type": args.type,
        "at": args.at,
        "statement": args.statement,
        "quote": args.quote or "",
        "speaker": args.speaker or "",
        "source": args.source,
        "status": args.status,
        "confidence": args.confidence,
        "parent": args.parent or "",
        "epic": args.epic or "",
        "notes": args.notes or "",
        "frame": args.frame or "",
        "priority": args.priority or "",
        "mvp": args.mvp,
        "acceptance": args.acceptance or [],
    }
    entry = normalise(entry, entries)
    entries.append(entry)
    save(args.workdir, entries)
    print("%s ajoute a %s" % (entry["id"], entry["at"]))
    return 0


def cmd_import(args):
    with open(args.file, encoding="utf-8") as handle:
        payload = json.load(handle)
    if isinstance(payload, dict):
        payload = payload.get("entries", [])
    if not isinstance(payload, list):
        raise SystemExit("le fichier doit contenir une liste d'entrees ou un objet {\"entries\": [...]}")

    entries = load(args.workdir)
    added = 0
    for raw in payload:
        entry = normalise(dict(raw), entries)
        entries.append(entry)
        added += 1
    entries.sort(key=lambda item: (item["at_seconds"], item["id"]))
    save(args.workdir, entries)
    print("%d entrees importees, %d au total" % (added, len(entries)))
    return 0


def cmd_list(args):
    entries = load(args.workdir)
    entries.sort(key=lambda item: (item["at_seconds"], item["id"]))
    for entry in entries:
        if args.type and entry["type"] != args.type:
            continue
        if args.status and entry["status"] != args.status:
            continue
        if args.parent and entry.get("parent") != args.parent:
            continue
        print("%-8s %-8s %-10s %s" % (entry["id"], entry["at"], entry["type"], entry["statement"]))
    return 0


def cmd_validate(args):
    entries = load(args.workdir)
    problems = []
    seen_ids = set()

    for entry in entries:
        label = entry.get("id") or entry.get("at") or "?"
        if entry.get("id") in seen_ids:
            problems.append("identifiant duplique : %s" % entry["id"])
        seen_ids.add(entry.get("id"))
        if not entry.get("at"):
            problems.append("%s sans horodatage" % label)
        if not entry.get("quote") and entry.get("source") == "transcript":
            problems.append("%s issu de la transcription mais sans citation source" % label)
        if entry.get("confidence") == "low":
            problems.append("%s marque en confiance faible, a confirmer avant developpement" % label)
        if entry.get("type") == "story" and not entry.get("acceptance"):
            problems.append("%s est une user story sans critere d'acceptation" % label)

    known = {entry.get("id") for entry in entries}
    for entry in entries:
        parent = entry.get("parent")
        if parent and parent not in known:
            problems.append("%s reference un parent inconnu : %s" % (entry.get("id"), parent))

    for index, left in enumerate(entries):
        for right in entries[index + 1:]:
            if left["type"] != right["type"]:
                continue
            if similar(left["statement"], right["statement"]) >= 0.7:
                problems.append(
                    "doublon probable : %s (%s) et %s (%s)"
                    % (left["id"], left["at"], right["id"], right["at"])
                )

    if not problems:
        print("registre coherent : %d entrees, aucun signalement" % len(entries))
        return 0
    print("%d signalement(s) sur %d entrees :" % (len(problems), len(entries)))
    for problem in problems:
        print("  - %s" % problem)
    return 1 if args.strict else 0


def cmd_stats(args):
    entries = load(args.workdir)
    if not entries:
        print("registre vide")
        return 0
    by_type = {}
    by_status = {}
    for entry in entries:
        by_type[entry["type"]] = by_type.get(entry["type"], 0) + 1
        by_status[entry["status"]] = by_status.get(entry["status"], 0) + 1
    span = max(entry["at_seconds"] for entry in entries)
    print("%d entrees, derniere a %s" % (len(entries), format_ts(span)))
    print("par type   : " + ", ".join("%s=%d" % item for item in sorted(by_type.items())))
    print("par statut : " + ", ".join("%s=%d" % item for item in sorted(by_status.items())))
    return 0


def build_parser():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = parser.add_subparsers(dest="command", required=True)

    init = sub.add_parser("init", help="cree un registre vide")
    init.add_argument("workdir")
    init.set_defaults(func=cmd_init)

    add = sub.add_parser("add", help="ajoute une exigence")
    add.add_argument("workdir")
    add.add_argument("--type", required=True, choices=sorted(TYPES))
    add.add_argument("--at", required=True, help="horodatage HH:MM:SS ou MM:SS")
    add.add_argument("--statement", required=True, help="enonce reformule, factuel")
    add.add_argument("--quote", help="citation exacte du passage source")
    add.add_argument("--speaker")
    add.add_argument("--source", default="transcript", choices=SOURCES)
    add.add_argument("--status", default="considered", choices=STATUSES)
    add.add_argument("--confidence", default="medium", choices=CONFIDENCES)
    add.add_argument("--parent", help="identifiant de l'entree parente, par exemple SCR-002")
    add.add_argument("--epic")
    add.add_argument("--notes")
    add.add_argument("--frame", help="chemin de la frame qui appuie l'entree")
    add.add_argument("--priority")
    add.add_argument("--mvp", action="store_true")
    add.add_argument("--acceptance", action="append")
    add.set_defaults(func=cmd_add)

    imp = sub.add_parser("import", help="importe un lot d'entrees depuis un JSON")
    imp.add_argument("workdir")
    imp.add_argument("file")
    imp.set_defaults(func=cmd_import)

    listing = sub.add_parser("list", help="affiche le registre")
    listing.add_argument("workdir")
    listing.add_argument("--type", choices=sorted(TYPES))
    listing.add_argument("--status", choices=STATUSES)
    listing.add_argument("--parent")
    listing.set_defaults(func=cmd_list)

    validate = sub.add_parser("validate", help="controle la coherence du registre")
    validate.add_argument("workdir")
    validate.add_argument("--strict", action="store_true", help="code de sortie non nul si signalement")
    validate.set_defaults(func=cmd_validate)

    stats = sub.add_parser("stats", help="compte les entrees par type et statut")
    stats.add_argument("workdir")
    stats.set_defaults(func=cmd_stats)

    return parser


def main(argv=None):
    args = build_parser().parse_args(argv)
    try:
        return args.func(args)
    except ValueError as error:
        print("erreur : %s" % error, file=sys.stderr)
        return 2


if __name__ == "__main__":
    raise SystemExit(main())
