import importlib.util
import unittest
from pathlib import Path


SCRIPT = Path(__file__).resolve().parents[1] / "tools" / "process_petition_export.py"
SPEC = importlib.util.spec_from_file_location("process_petition_export", SCRIPT)
processor = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(processor)


class PetitionExportTests(unittest.TestCase):
    def setUp(self):
        self.headers = [
            "email", "nom", "prenom", "date_naissance", "signature",
            "ville_pays", "message",
        ]
        self.columns = processor.resolve_columns(self.headers, {})

    def test_excludes_obvious_test_and_keeps_first_normalized_email_duplicate(self):
        rows = [
            dict(email=" A@VALID.MA ", nom="A", prenom="B", date_naissance="1990-01-01",
                 signature="B A", ville_pays="Rabat", message="Soutien"),
            dict(email="citoyen@example.com", nom="Test", prenom="Usager", date_naissance="1991-02-03",
                 signature="Test", ville_pays="Rabat", message="test"),
            dict(email="a@valid.ma", nom="Autre", prenom="Usager", date_naissance="1990-01-01",
                 signature="B A", ville_pays="Rabat", message="Soutien"),
        ]
        retained, _, report = processor.process(rows, self.columns, 3)
        self.assertEqual(len(retained), 1)
        self.assertEqual(retained[0]["email"], rows[0]["email"])
        self.assertEqual(report["tests_evidents"], 1)
        self.assertEqual(report["doublons_potentiels_ecartes"], 1)

    def test_anomalies_and_duplicates_are_separate_and_first_duplicate_kept(self):
        rows = [
            dict(email="one@valid.ma", nom="Ali", prenom="Sam", date_naissance="1990-01-01",
                 signature="Sam Ali", ville_pays="Rabat", message="Je soutiens"),
            dict(email=" ONE@VALID.MA ", nom="Ali", prenom="Sam", date_naissance="1990-01-01",
                 signature="Sam Ali", ville_pays="Rabat", message="Même personne"),
            dict(email="two@valid.ma", nom="N", prenom="S", date_naissance="31/12/1990",
                 signature="S N", ville_pays="Agadir", message="Soutien"),
        ]
        retained, _, report = processor.process(rows, self.columns, 3)
        self.assertEqual(len(retained), 1)
        self.assertEqual(retained[0]["email"], rows[0]["email"])
        self.assertEqual(report["doublons_potentiels_ecartes"], 1)
        self.assertEqual(report["anomalies"], 1)
        self.assertEqual(report["total_retenu"], 1)

    def test_duplicate_signature_birth_date_and_location_detected_across_emails(self):
        rows = [
            dict(email="first@valid.ma", nom="Ali", prenom="Sam", date_naissance="1990-01-01",
                 signature="Sam Ali", ville_pays="Rabat", message="Soutien"),
            dict(email="second@valid.ma", nom="Ali", prenom="Sam", date_naissance="1990-01-01",
                 signature=" sam   ali ", ville_pays="RABAT", message="Autre"),
        ]
        retained, _, report = processor.process(rows, self.columns, 3)
        self.assertEqual(len(retained), 1)
        self.assertEqual(report["details_doublons"][0]["cle"], "signature_date_lieu")

    def test_geography_is_aggregated_and_rare_groups_suppressed(self):
        rows = [
            dict(email=f"person{i}@valid.ma", nom=f"Nom{i}", prenom=f"Prenom{i}",
                 date_naissance=f"199{i}-01-01", signature=f"Prenom{i} Nom{i}",
                 ville_pays="Rabat", message=f"message prive {i}")
            for i in range(3)
        ] + [
            dict(email="rare@valid.ma", nom="NomRare", prenom="PrenomRare",
                 date_naissance="1980-01-01", signature="PrenomRare NomRare",
                 ville_pays="Petit lieu", message="ne pas exporter")
        ]
        retained, geography, _ = processor.process(rows, self.columns, 3)
        self.assertEqual(geography, [
            {"localisation_agregee": "Rabat", "signatures_retenues": "3"},
            {"localisation_agregee": "Non précisée / groupes sous le seuil", "signatures_retenues": "1"},
        ])
        self.assertNotIn("email", geography[0])
        self.assertNotIn("message", geography[0])
        self.assertEqual(len(retained), 4)

    def test_address_like_location_is_not_exported_even_when_repeated(self):
        rows = [
            dict(email=f"person{i}@valid.ma", nom=f"Nom{i}", prenom=f"Prenom{i}",
                 date_naissance=f"199{i}-01-01", signature=f"Prenom{i} Nom{i}",
                 ville_pays="12 Rue Exemple, Rabat", message="")
            for i in range(3)
        ]
        _, geography, _ = processor.process(rows, self.columns, 3)
        self.assertEqual(geography, [
            {"localisation_agregee": "Non précisée / groupes sous le seuil", "signatures_retenues": "3"},
        ])

    def test_csv_formula_prefix_is_escaped_before_archive_write(self):
        self.assertEqual(processor.csv_safe_value("=HYPERLINK(\"x\")"), "'=HYPERLINK(\"x\")")
        self.assertEqual(processor.csv_safe_value("  +1+1"), "'  +1+1")
        self.assertEqual(processor.csv_safe_value("Montceau-les-Mines"), "Montceau-les-Mines")


if __name__ == "__main__":
    unittest.main()
