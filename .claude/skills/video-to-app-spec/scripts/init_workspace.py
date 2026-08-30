#!/usr/bin/env python3
"""Prepare l'espace de travail de la specification a partir d'une sortie video-reader.

    python3 init_workspace.py sortie/ --workdir spec/ --title "Outil de suivi des ruptures"

sortie/ est le dossier produit par video-reader (reading_guide.md, frames.json,
transcript.json). Le script n'y touche pas, il se contente de le lire pour poser
le contexte et de creer un registre vide a cote.
"""

import argparse
import json
import os

import ledger as ledger_module

SAMPLE = [
    {
        "type": "decision",
        "at": "00:04:12",
        "speaker": "Cheriff",
        "statement": "L'outil remplace le suivi des ruptures fait aujourd'hui sur tableur",
        "quote": "on arrete le fichier Excel, tout passe dans l'appli",
        "source": "transcript",
        "status": "decided",
        "confidence": "high",
        "epic": "Cadrage",
    },
    {
        "type": "screen",
        "at": "00:11:30",
        "statement": "Ecran de saisie d'une rupture",
        "source": "ocr",
        "status": "decided",
        "frame": "frames/00-11-30.jpg",
        "epic": "Saisie",
    },
    {
        "type": "field",
        "at": "00:11:42",
        "parent": "SCR-001",
        "statement": "Reference SKU",
        "notes": "texte | obligatoire, controle contre le referentiel",
        "source": "ocr",
        "status": "decided",
    },
]


def read_json(path):
    if not os.path.exists(path):
        return None
    try:
        with open(path, encoding="utf-8") as handle:
            return json.load(handle)
    except (OSError, json.JSONDecodeError):
        return None


def summarise_source(source_dir):
    """Releve ce que video-reader a produit, sans rien supposer d'absent."""
    context = {"source_dir": os.path.abspath(source_dir)}

    guide = os.path.join(source_dir, "reading_guide.md")
    context["reading_guide"] = os.path.abspath(guide) if os.path.exists(guide) else ""

    frames = read_json(os.path.join(source_dir, "frames.json"))
    if isinstance(frames, dict):
        items = frames.get("frames", [])
        context["video"] = frames.get("video", "")
    elif isinstance(frames, list):
        items = frames
    else:
        items = []
    context["frame_count"] = len(items)

    transcript = read_json(os.path.join(source_dir, "transcript.json"))
    if isinstance(transcript, dict):
        segments = transcript.get("segments", [])
        context.setdefault("language", transcript.get("language", ""))
    elif isinstance(transcript, list):
        segments = transcript
    else:
        segments = []
    context["segment_count"] = len(segments)

    if segments:
        last = segments[-1]
        end = last.get("end") if isinstance(last, dict) else None
        if isinstance(end, (int, float)):
            context["duration"] = ledger_module.format_ts(end)

    return context


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("source_dir", help="dossier de sortie de video-reader")
    parser.add_argument("--workdir", default="spec", help="dossier de travail a creer")
    parser.add_argument("--title")
    args = parser.parse_args(argv)

    if not os.path.isdir(args.source_dir):
        raise SystemExit("dossier introuvable : %s" % args.source_dir)

    os.makedirs(args.workdir, exist_ok=True)
    context = summarise_source(args.source_dir)
    if args.title:
        context["title"] = args.title

    with open(os.path.join(args.workdir, "context.json"), "w", encoding="utf-8") as handle:
        json.dump(context, handle, ensure_ascii=False, indent=2, sort_keys=True)
        handle.write("\n")

    ledger_path = ledger_module.ledger_path(args.workdir)
    if not os.path.exists(ledger_path):
        open(ledger_path, "w", encoding="utf-8").close()

    sample_path = os.path.join(args.workdir, "entries.example.json")
    if not os.path.exists(sample_path):
        with open(sample_path, "w", encoding="utf-8") as handle:
            json.dump(SAMPLE, handle, ensure_ascii=False, indent=2)
            handle.write("\n")

    print("espace de travail pret : %s" % os.path.abspath(args.workdir))
    if not context["reading_guide"]:
        print("attention : reading_guide.md absent de %s, relancer video-reader avant d'extraire" % args.source_dir)
    else:
        print("guide de lecture : %s" % context["reading_guide"])
    print("%d frames, %d segments de transcription%s" % (
        context["frame_count"], context["segment_count"],
        ", duree %s" % context["duration"] if context.get("duration") else ""))
    print("")
    print("etapes suivantes :")
    print("  1. lire le guide de lecture en entier")
    print("  2. rediger les entrees dans un JSON sur le modele de %s" % sample_path)
    print("  3. python3 ledger.py import %s entrees.json" % args.workdir)
    print("  4. python3 ledger.py validate %s" % args.workdir)
    print("  5. python3 build_spec.py %s" % args.workdir)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
