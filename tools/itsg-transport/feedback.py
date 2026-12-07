"""Read-only, per-delivery lookup of textual DTA acknowledgements."""
import re
from datetime import datetime, timedelta
from email import policy
from email.parser import BytesParser
from email.utils import parseaddr

MAX_MESSAGE_BYTES = 192_000
MAX_CANDIDATES = 30


def match_feedback(message, sender_domain, message_id, transfer_name, recipient_ik, allow_file_reference):
    sender = parseaddr(str(message.get("From", "")))[1].lower()
    if sender.rpartition("@")[2] != sender_domain:
        return None

    subject = str(message.get("Subject", ""))
    references = " ".join(str(message.get(header, "")) for header in ("In-Reply-To", "References"))
    referenced_ids = re.findall(r"<[^<>\s]+>", references)
    direct_reply = message_id in referenced_ids and all(
        ref == message_id or not ref.startswith("<fahrdienst-dta-") for ref in referenced_ids
    )
    body = message.get_body(preferencelist=("plain",))
    body_text = body.get_content() if body and body.get_content_type() == "text/plain" else ""
    if not isinstance(body_text, str):
        body_text = ""
    # Stop at quoted originals and at the generic troubleshooting catalogue.
    current_text = re.split(r"(?im)^[-\s]*Original[-\s]*Nachricht|^#{5,}|^>", body_text, maxsplit=1)[0]
    # vdek inserts the original-message separators before its actual explanation.
    if match := re.search(r"(?is)Ende\s+Original\s*[-\s]*Nachricht[-\s]*", body_text):
        current_text += "\n" + re.split(r"(?m)^#{5,}|^>", body_text[match.end():], maxsplit=1)[0]
    text = subject + "\n" + current_text
    if not direct_reply:
        if referenced_ids or not allow_file_reference:
            return None
        files = set(re.findall(r"(?i)\b[TE]SOL0\d{3}\b", text))
        if {name.upper() for name in files} != {transfer_name}:
            return None
        if not re.search(rf"(?i)\bEmpf(?:ä|ae)nger(?:[- ]IK)?\s*:\s*{recipient_ik}\b", subject):
            return None
        if not re.search(r"(?i)\bAbsender(?:[- ]IK)?\s*:\s*600637496\b", subject):
            return None

    if re.search(r"(?i)Dateiablehnung|Abweisung der Lieferung|konnten nicht verarbeitet werden|Sendung kann nicht verarbeitet werden|nicht fehlerfrei verarbeitet", text):
        result = {"status": "rejected"}
        codes = sorted(set(re.findall(r"(?i)\bFehlercode\s*:\s*(\d{4,6})\b", text)))[:10]
        if codes:
            result["errorCodes"] = codes
        if re.search(r"(?is)Verfahrenskennung.{0,90}(?:nicht bekannt|ungültig|falsch)", text):
            result["reason"] = "Die Annahmestelle kennt die Verfahrenskennung des Auftrags nicht."
        return result

    if re.search(r"(?i)inhaltliche Prüfung (?:erfolgreich abgeschlossen|ohne Fehler)|"
                 r"fehlerfrei (?:verarbeitet|angenommen)|ohne Fehler verarbeitet", text):
        return {"status": "accepted"}
    if re.search(r"(?i)bestätigen.{0,30}den Empfang|bestaetigen.{0,30}den Empfang|weitergeleitet werden", text):
        return {"status": "received"}
    return None


def read_feedback(imap, export_id, recipient, transfer_name, recipient_ik, since, allow_file_reference):
    message_id = f"<fahrdienst-dta-{export_id}@taxi5599.de>"
    sender_domain = recipient.rsplit("@", 1)[1]
    since_date = datetime.fromisoformat(since)
    status, matches = imap.uid(
        "SEARCH", None, "SINCE", (since_date.date() - timedelta(days=1)).strftime("%d-%b-%Y"), "OR",
        "HEADER", "In-Reply-To", message_id,
        "OR", "HEADER", "References", message_id, "TEXT", transfer_name,
    )
    if status != "OK" or not matches or matches[0] is None:
        raise RuntimeError("Search failed")
    uids = matches[0].split()
    if len(uids) > MAX_CANDIDATES:
        return {"status": "review"}
    found = None
    for uid in reversed(uids):
        status, parts = imap.uid("FETCH", uid, "(INTERNALDATE RFC822.SIZE BODY.PEEK[]<0.192000>)")
        if status != "OK":
            raise RuntimeError("Fetch failed")
        for part in parts:
            if not isinstance(part, tuple):
                continue
            metadata, data = part
            size = re.search(rb"RFC822.SIZE (\d+)", metadata, re.I)
            received = re.search(rb'INTERNALDATE "([^"]+)"', metadata, re.I)
            if not size or not received or int(size[1]) > MAX_MESSAGE_BYTES:
                continue
            received_at = datetime.strptime(received[1].decode("ascii").strip(), "%d-%b-%Y %H:%M:%S %z")
            if received_at.replace(microsecond=999999) < since_date:
                continue
            message = BytesParser(policy=policy.default).parsebytes(data)
            result = match_feedback(message, sender_domain, message_id, transfer_name, recipient_ik, allow_file_reference)
            if not result:
                continue
            result["receivedAt"] = received_at.isoformat()
            if found and {found["status"], result["status"]} == {"accepted", "rejected"}:
                return {"status": "review"}
            if not found or found["status"] == "received" and result["status"] != "received":
                found = result
    return found or {"status": "pending"}
