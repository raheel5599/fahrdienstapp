"""IONOS mailbox transport for the Fahrdienst internal test."""
import imaplib
import json
import os
import smtplib
import ssl
import sys
from email.message import EmailMessage
from email.policy import SMTP
from pathlib import Path
from feedback import read_feedback

ADDRESS = "abrechnung@taxi5599.de"
SENDER_IK = "600637496"


def build_pair_message(recipient, transfer_name, order_bytes, payload, message_id):
    message = EmailMessage(policy=SMTP)
    message["From"] = ADDRESS
    message["To"] = recipient
    message["Subject"] = SENDER_IK
    message["Message-ID"] = message_id
    message.add_attachment(order_bytes, maintype="application", subtype="octet-stream",
                           filename=transfer_name + ".AUF")
    message.add_attachment(payload, maintype="application", subtype="octet-stream",
                           filename=transfer_name)
    return message


def main():
    action, export_id, *delivery = sys.argv[1:]
    message_id = f"<fahrdienst-mailtest-{export_id}@taxi5599.de>"
    password = Path(os.environ["ITSG_MAIL_PASSWORD_FILE"]).read_text().rstrip("\r\n")
    tls = ssl.create_default_context()
    if action == "mail-status":
        with imaplib.IMAP4_SSL("imap.ionos.de", 993, ssl_context=tls, timeout=10) as imap:
            imap.login(ADDRESS, password)
            status, _ = imap.select("INBOX", readonly=True)
            if status != "OK":
                raise RuntimeError("INBOX unavailable")
            status, matches = imap.uid("SEARCH", None, "HEADER", "Message-ID", message_id)
            if status != "OK":
                raise RuntimeError("Search failed")
        print(json.dumps({"received": bool(matches[0].strip())}))
    elif action == "feedback":
        recipient, transfer_name, recipient_ik, since, unique = delivery
        with imaplib.IMAP4_SSL("imap.ionos.de", 993, ssl_context=tls, timeout=10) as imap:
            imap.login(ADDRESS, password)
            status, _ = imap.select("INBOX", readonly=True)
            if status != "OK":
                raise RuntimeError("INBOX unavailable")
            result = read_feedback(imap, export_id, recipient, transfer_name, recipient_ik, since, unique == "1")
        print(json.dumps(result))
    elif action == "mail-test":
        message = build_pair_message(
            ADDRESS, "MUSTER-NICHT-SENDEN",
            b"Interner Mailtest: keine Auftragsdaten.",
            b"Interner Mailtest: keine Abrechnungsdaten.", message_id,
        )
        with smtplib.SMTP_SSL("smtp.ionos.de", 465, context=tls, timeout=10) as smtp:
            smtp.login(ADDRESS, password)
            smtp.send_message(message)
        print(json.dumps({"submitted": True}))
    elif action == "send-pair":
        recipient, transfer_name, directory = delivery
        folder = Path(directory)
        message = build_pair_message(
            recipient, transfer_name, (folder / (transfer_name + ".AUF")).read_bytes(),
            (folder / transfer_name).read_bytes(),
            f"<fahrdienst-dta-{export_id}@taxi5599.de>",
        )
        with smtplib.SMTP_SSL("smtp.ionos.de", 465, context=tls, timeout=10) as smtp:
            smtp.login(ADDRESS, password)
            smtp.send_message(message)
        print(json.dumps({"submitted": True}))
    else:
        raise ValueError("Unsupported action")


if __name__ == "__main__":
    try:
        main()
    except (OSError, RuntimeError, smtplib.SMTPException, imaplib.IMAP4.error):
        sys.exit(1)
