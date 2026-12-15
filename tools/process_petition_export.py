#!/usr/bin/env python3
"""Clean a petition CSV locally and produce a restricted archive and aggregate export.

The script never uploads, prints, or logs row contents. Keep input and outputs in
an access-controlled folder outside the website repository.
"""

from __future__ import annotations

import argparse
import csv
import json
import os
import re
import sys
import unicodedata
from collections import Counter
from datetime import date
from pathlib import Path
from typing import Iterable


ALIASES = {
    "email": ("email", "e-mail", "courriel", "email address"),
    "signature": ("signature", "signature numerique", "digital signature"),
    "birth_date": ("date_naissance", "date de naissance", "birth date", "birthdate", "dob"),
    "location": ("ville_pays", "ville pays", "location", "city", "ville"),
    "message": ("message", "message de soutien", "support message"),
}
TEST_VALUES = {
    "test", "testing", "example", "dummy", "sample", "john doe", "jane doe",
    "foo", "bar", "asdf", "lorem ipsum", "your name", "name here",
}
TEST_EMAIL_DOMAINS = {"example.com", "example.org", "example.net", "example.invalid"}
EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
LOCATION_RE = re.compile(r"^[\w\s,.'’()/\-]{2,60}$", re.UNICODE)
ADDRESS_HINT_RE = re.compile(
    r"\b(rue|street|st\.|avenue|av\.|boulevard|bd\.|road|route|"
    r"apartment|appartement|apt\.?|floor|étage|lot|résidence|residence)\b",
    re.IGNORECASE,
)


def normalize(value: str) -> str:
    value = unicodedata.normalize("NFKD", value.casefold().strip())
    value = "".join(char for char in value if not unicodedata.combining(char))
    return " ".join(value.split())


def header_key(value: str) -> str:
    return re.sub(r"[\s_-]+", " ", normalize(value))


def resolve_columns(headers: list[str], overrides: dict[str, str]) -> dict[str, str]:
    by_normalized = {header_key(header): header for header in headers}
    columns = {}
    for field, aliases in ALIASES.items():
        override = overrides.get(field)
        if override:
            if override not in headers:
                raise ValueError(f"Colonne demandée introuvable pour {field}: {override!r}")
            columns[field] = override
            continue
        columns[field] = next(
            (by_normalized[header_key(alias)] for alias in aliases if header_key(alias) in by_normalized),
            "",
        )
    missing = [field for field in ("email", "signature", "birth_date") if not columns[field]]
    if missing:
        raise ValueError(
            "Colonnes obligatoires introuvables: " + ", ".join(missing)
            + ". Utilisez les options --email-column, --signature-column ou --birth-date-column."
        )
    return columns


def parse_date(value: str) -> date | None:
    value = value.strip()
    if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", value):
        return None
    try:
        return date.fromisoformat(value)
    except ValueError:
        return None


def obvious_test(row: dict[str, str], columns: dict[str, str]) -> bool:
    email = row.get(columns["email"], "").strip().casefold()
    if EMAIL_RE.fullmatch(email) and email.rsplit("@", 1)[-1] in TEST_EMAIL_DOMAINS:
        return True
    watched = [columns["signature"], columns.get("message", ""), columns.get("location", "")]
    watched.extend(header for header in row if header_key(header) in {"nom", "name", "prenom", "first name", "last name"})
    return any(normalize(row.get(column, "")) in TEST_VALUES for column in watched if column)


def row_anomalies(row: dict[str, str], columns: dict[str, str]) -> list[str]:
    reasons = []
    for field in ("email", "signature", "birth_date"):
        if not row.get(columns[field], "").strip():
            reasons.append(f"champ_{field}_vide")
    if row.get(columns["email"], "").strip() and not EMAIL_RE.fullmatch(row[columns["email"]].strip()):
        reasons.append("email_invalide")
    birth_date = parse_date(row.get(columns["birth_date"], ""))
    if row.get(columns["birth_date"], "").strip() and birth_date is None:
        reasons.append("date_naissance_invalide_ou_non_iso")
    elif birth_date and birth_date > date.today():
        reasons.append("date_naissance_future")
    if None in row:
        reasons.append("colonnes_csv_supplementaires")
    return reasons


def duplicate_keys(row: dict[str, str], columns: dict[str, str]) -> list[tuple[str, str]]:
    keys = []
    email = normalize(row.get(columns["email"], ""))
    if email:
        keys.append(("email", email))
    signature = normalize(row.get(columns["signature"], ""))
    birth = normalize(row.get(columns["birth_date"], ""))
    location = normalize(row.get(columns.get("location", ""), ""))
    if signature and birth and location:
        keys.append(("signature_date_lieu", "|".join((signature, birth, location))))
    return keys


def aggregate_locations(rows: Iterable[dict[str, str]], column: str, min_group_size: int) -> list[dict[str, str]]:
    counts: Counter[str] = Counter()
    labels: dict[str, str] = {}
    for row in rows:
        raw = row.get(column, "").strip() if column else ""
        key, label = public_location(raw)
        counts[key] += 1
        labels.setdefault(key, label)

    public = []
    suppressed = 0
    for key, count in sorted(counts.items()):
        if key != "non_precisee" and count >= min_group_size:
            public.append({"localisation_agregee": labels[key], "signatures_retenues": str(count)})
        else:
            suppressed += count
    if suppressed:
        public.append({
            "localisation_agregee": "Non précisée / groupes sous le seuil",
            "signatures_retenues": str(suppressed),
        })
    return public


def public_location(value: str) -> tuple[str, str]:
    """Keep only plausible coarse place labels; suppress likely addresses."""
    value = " ".join(value.split())
    if not value or not LOCATION_RE.fullmatch(value) or ADDRESS_HINT_RE.search(value):
        return "non_precisee", "Non précisée"
    key = normalize(value)
    if not key:
        return "non_precisee", "Non précisée"
    return key, value


def load_csv(path: Path, delimiter: str | None) -> tuple[list[str], list[dict[str, str]]]:
    with path.open("r", encoding="utf-8-sig", newline="") as source:
        sample = source.read(8192)
        source.seek(0)
        if delimiter:
            dialect = csv.excel
            dialect_options = {"delimiter": delimiter}
        else:
            try:
                dialect = csv.Sniffer().sniff(sample, delimiters=",;\t")
            except csv.Error:
                dialect = csv.excel
            dialect_options = {}
        reader = csv.DictReader(source, dialect=dialect, **dialect_options)
        raw_headers = reader.fieldnames or []
        if not raw_headers or any(not header or not header.strip() for header in raw_headers):
            raise ValueError("Le CSV ne contient pas d’en-tête lisible.")
        headers = [header.strip() for header in raw_headers]
        normalized_headers = [header_key(header) for header in headers]
        if len(set(normalized_headers)) != len(normalized_headers):
            raise ValueError("Le CSV contient des en-têtes en double après normalisation.")
        rows = []
        for raw in reader:
            row = {
                (key.strip() if key else None): (value or "").strip()
                for key, value in raw.items()
            }
            rows.append(row)
    return headers, rows


def write_csv(path: Path, headers: list[str], rows: list[dict[str, str]]) -> None:
    descriptor = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(descriptor, "w", encoding="utf-8-sig", newline="") as output:
        writer = csv.DictWriter(output, fieldnames=headers, extrasaction="ignore")
        writer.writeheader()
        for row in rows:
            writer.writerow({
                key: csv_safe_value(value)
                for key, value in row.items()
                if key is not None
            })


def csv_safe_value(value: str) -> str:
    if value.lstrip()[:1] in {"=", "+", "-", "@"}:
        return "'" + value
    return value


def write_private_text(path: Path, text: str) -> None:
    descriptor = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(descriptor, "w", encoding="utf-8") as output:
        output.write(text)


def process(
    rows: list[dict[str, str]],
    columns: dict[str, str],
    min_group_size: int,
) -> tuple[list[dict[str, str]], list[dict[str, str]], dict]:
    retained: list[dict[str, str]] = []
    duplicate_rows = []
    test_lines = []
    anomaly_rows = []
    seen: dict[tuple[str, str], int] = {}

    for line, row in enumerate(rows, start=2):
        anomalies = row_anomalies(row, columns)
        is_test = obvious_test(row, columns)
        if is_test:
            test_lines.append(line)
        if anomalies:
            anomaly_rows.append({"ligne": line, "motifs": anomalies})
        if is_test or anomalies:
            continue
        keys = duplicate_keys(row, columns)
        duplicate = next(((key, seen[key]) for key in keys if key in seen), None)
        if duplicate:
            key, first_line = duplicate
            duplicate_rows.append({
                "ligne": line,
                "premiere_occurrence_ligne": first_line,
                "cle": key[0],
            })
            for candidate in keys:
                seen.setdefault(candidate, first_line)
            continue
        for key in keys:
            seen[key] = line
        retained.append(row)

    report = {
        "total_brut": len(rows),
        "tests_evidents": len(test_lines),
        "lignes_tests": test_lines,
        "anomalies": len(anomaly_rows),
        "categories_tests_et_anomalies_peuvent_se_chevaucher": True,
        "details_anomalies": anomaly_rows,
        "doublons_potentiels_ecartes": len(duplicate_rows),
        "details_doublons": duplicate_rows,
        "total_retenu": len(retained),
        "regle_dedoublonnage": "première occurrence conservée; e-mail normalisé OU signature + date de naissance + localisation normalisées",
        "seuil_minimum_geographique": min_group_size,
        "repartition_geographique_agregee": aggregate_locations(
            retained, columns.get("location", ""), min_group_size
        ),
        "messages_de_soutien": "non exportés automatiquement; sélectionner et anonymiser manuellement uniquement avec consentement explicite de diffusion",
    }
    return retained, aggregate_locations(retained, columns.get("location", ""), min_group_size), report


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("csv_export", type=Path, help="Export CSV local à traiter")
    parser.add_argument("--out-dir", required=True, type=Path, help="Dossier privé de sortie, idéalement hors dépôt")
    parser.add_argument("--delimiter", choices=[",", ";", "\t"], help="Séparateur si la détection automatique échoue")
    parser.add_argument("--email-column")
    parser.add_argument("--signature-column")
    parser.add_argument("--birth-date-column")
    parser.add_argument("--location-column")
    parser.add_argument("--min-group-size", type=int, default=3, help="Seuil de suppression des localisations rares (défaut: 3)")
    args = parser.parse_args()

    if args.min_group_size < 2:
        parser.error("--min-group-size doit être au moins 2 pour limiter la ré-identification.")
    try:
        headers, rows = load_csv(args.csv_export, args.delimiter)
        columns = resolve_columns(headers, {
            "email": args.email_column or "",
            "signature": args.signature_column or "",
            "birth_date": args.birth_date_column or "",
            "location": args.location_column or "",
        })
        retained, geography, report = process(rows, columns, args.min_group_size)
        args.out_dir.mkdir(mode=0o700, parents=True, exist_ok=False)
        write_csv(args.out_dir / "archive_nettoyee.csv", headers, retained)
        write_csv(args.out_dir / "synthese_geographique_anonymisee.csv",
                  ["localisation_agregee", "signatures_retenues"], geography)
        report_path = args.out_dir / "rapport_traitement.json"
        write_private_text(report_path, json.dumps(report, ensure_ascii=False, indent=2) + "\n")
    except (OSError, UnicodeError, csv.Error, ValueError) as error:
        print(f"Erreur de traitement: {error}", file=sys.stderr)
        return 2

    print(json.dumps({
        "total_brut": report["total_brut"],
        "tests_evidents": report["tests_evidents"],
        "anomalies": report["anomalies"],
        "doublons_potentiels_ecartes": report["doublons_potentiels_ecartes"],
        "total_retenu": report["total_retenu"],
        "fichiers_generes": [
            "archive_nettoyee.csv",
            "synthese_geographique_anonymisee.csv",
            "rapport_traitement.json",
        ],
    }, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
