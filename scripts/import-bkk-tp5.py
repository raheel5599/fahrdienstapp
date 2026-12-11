"""Generate the BKK Fahrdienst lookup from the official TP5 KE0 file."""
import json
import re
import sys
from pathlib import Path


def eligible(record, date):
    period = next((fields for fields in record if fields[0] == "VDT"), [])
    return len(period) >= 2 and period[1] <= date and (
        len(period) == 2 or not period[2] or date <= period[2]
    )


def fields_for(segment):
    fields = [""]
    escaped = False
    for char in segment:
        if escaped:
            fields[-1] += char
            escaped = False
        elif char == "?":
            escaped = True
        elif char == "+":
            fields.append("")
        elif char == "'":
            break
        else:
            fields[-1] += char
    return fields


def main(path, valid_from):
    text = Path(path).read_text(encoding="latin-1")
    if not text.startswith("UNA:+,? '") or not re.search(r"\+BK\d{2}Q\d{3}KE0'", text):
        raise SystemExit("Keine BKK-TP5-KE0-Datei.")
    records = {}
    groups = re.split(r"(?m)^UNH\+", text)[1:]
    for group in groups:
        record = []
        for line in group.splitlines():
            if not line.startswith(("IDK+", "VDT+", "VKG+", "DFU+")):
                continue
            record.append(fields_for(line))
        identities = [row for row in record if row[0] == "IDK"]
        if len(identities) == 1 and eligible(record, valid_from):
            record_ik = identities[0][1]
            if record_ik in records:
                raise ValueError(f"Mehrdeutiges IK {record_ik}")
            records[record_ik] = (identities[0][3], record)

    routes = []
    for card_ik, (name, record) in records.items():
        payer_ik = card_ik
        visited = set()
        while payer_ik in records and payer_ik not in visited:
            visited.add(payer_ik)
            links = {f[2] for f in records[payer_ik][1] if f[:2] == ["VKG", "01"] and f[3] == "5"}
            if not links or links == {payer_ik}:
                break
            payer_ik = next(iter(links)) if len(links) == 1 else ""
        else:
            continue

        payer = records[payer_ik][1]
        electronic = [f for f in payer if f[:2] == ["VKG", "03"] and f[3:9] == ["5", "", "07", "", "", ""]]
        for code in ("40", "00", "99"):
            recipients = {f[2] for f in electronic if f[9:] in ([code], [code, ""])}
            if recipients:
                break
        if len(recipients) != 1:
            continue
        recipient_ik = recipients.pop()
        if recipient_ik not in records:
            continue
        recipient_name, recipient = records[recipient_ik]
        if any(f[:2] == ["VKG", "02"] for f in recipient):
            continue
        emails = {f[-1].lower() for f in recipient if f[:3] == ["DFU", "01", "070"] and re.fullmatch(r"[\w.+-]+@[\w.-]+\.[a-zA-Z]{2,}", f[-1])}
        if len(emails) != 1:
            continue
        routes.append([name, card_ik, payer_ik, recipient_ik, recipient_name, emails.pop()])

    print('[')
    print(',\n'.join('  '+json.dumps(route, ensure_ascii=False) for route in sorted(routes)))
    print(']')


if __name__ == "__main__":
    main(*sys.argv[1:])
