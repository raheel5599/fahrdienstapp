import sys
import unittest
from email.message import EmailMessage
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "tools" / "itsg-transport"))
from feedback import match_feedback, read_feedback

MESSAGE_ID = "<fahrdienst-dta-a@taxi5599.de>"
DOMAIN = "vdek-dav.de"


def message(subject, body, sender="dav@vdek-dav.de", reply=None):
    value = EmailMessage()
    value["From"] = sender
    value["Subject"] = subject
    if reply:
        value["In-Reply-To"] = reply
    value.set_content(body)
    return value


class FeedbackTest(unittest.TestCase):
    def match(self, value, unique=True):
        return match_feedback(value, DOMAIN, MESSAGE_ID, "TSOL0001", "104940005", unique)

    def test_receipt_is_not_processing(self):
        value = message("Empfang", "Wir bestätigen Ihnen den Empfang Ihrer Einsendung.\n"
                        "Hier erfolgt die inhaltliche Prüfung.", reply=MESSAGE_ID)
        self.assertEqual(self.match(value), {"status": "received"})

    def test_explicit_acceptance(self):
        self.assertEqual(self.match(message("Prüfergebnis", "Die Lieferung wurde fehlerfrei verarbeitet.",
                                            reply=MESSAGE_ID)), {"status": "accepted"})

    def test_vdek_rejection_with_file_ik_and_catalogue(self):
        value = message("Dateiablehnung TSOL0 Absender: 600637496 Empfaenger: 104940005 Datei Nr.: 001",
                        "Datei TSOL0001.AUF\n----Original Nachricht-----\n----Ende Original Nachricht-----\n"
                        "Der Feldinhalt <Verfahrenskennung> ist beim Empfänger nicht bekannt.\n"
                        "############\nBeispiel ESOL0123\n")
        self.assertEqual(self.match(value), {
            "status": "rejected",
            "reason": "Die Annahmestelle kennt die Verfahrenskennung des Auftrags nicht."
        })
        self.assertIsNone(self.match(value, unique=False))

    def test_wrong_message_id_and_sender_ignored(self):
        for sender, reply in [("dav@another.example", MESSAGE_ID), ("dav@vdek-dav.de", "<fahrdienst-dta-b@taxi5599.de>")]:
            self.assertIsNone(self.match(message("Dateiablehnung", "Abweisung der Lieferung", sender, reply)))

    def test_mailbox_ignores_old_message_and_returns_latest_matching_receipt(self):
        mail = message("Empfang", "Wir bestätigen den Empfang.", reply=MESSAGE_ID).as_bytes()
        commands = []

        class FakeImap:
            def uid(self, action, *args):
                commands.append((action, args))
                if action == "SEARCH":
                    return "OK", [b"1 2"]
                day = b"05" if args[0] == b"1" else b"07"
                header = b'RFC822.SIZE ' + str(len(mail)).encode() + b' INTERNALDATE "' + day + b'-Dec-2026 10:00:00 +0100"'
                return "OK", [(header, mail)]

        result = read_feedback(FakeImap(), "a", "dav@" + DOMAIN, "TSOL0001", "104940005",
                               "2026-12-06T10:00:00.000Z", True)
        self.assertEqual(result["status"], "received")
        self.assertTrue(result["receivedAt"].startswith("2026-12-07"))
        self.assertIn("BODY.PEEK", commands[1][1][1])


if __name__ == "__main__":
    unittest.main()
