#!/usr/bin/env bash
set -euo pipefail

cd "$(git rev-parse --show-toplevel)"
service=tariq-itsg-transport
candidate="${service}-storage-check"
backup="${service}-backup-$(date -u +%Y%m%d-%H%M%S)"
image="tariq-itsg-transport:storage-$(git rev-parse --short HEAD)"
secret=/etc/tariq-fahrdienst/secrets/ionos-mail.password
storage=/var/lib/tariq-itsg-deliveries
target=/var/lib/itsg-deliveries

test "$(docker inspect --format '{{.State.Running}} {{.Config.User}}' "$service")" = 'true 1000:1000'
test "$(docker inspect --format '{{len .NetworkSettings.Networks}}' "$service")" = 1
network=$(docker inspect --format '{{range $name, $_ := .NetworkSettings.Networks}}{{$name}}{{end}}' "$service")
restart=$(docker inspect --format '{{.HostConfig.RestartPolicy.Name}}' "$service")
test "$network" = fahrschulpilot_web
test "$restart" = unless-stopped
if ! test -d "$storage"; then
  sudo install -d -m 0700 -o 1000 -g 1000 "$storage"
fi
test "$(stat -c '%u:%a' "$storage")" = '1000:700'

mounts=()
while IFS=$'\t' read -r source destination writable; do
  case "$destination" in
    "$target") test "$source" = "$storage" && test "$writable" = true ;;
    *)
      test "$writable" = false
      mounts+=(--mount "type=bind,src=$source,dst=$destination,readonly")
      ;;
  esac
done < <(docker inspect --format '{{range .Mounts}}{{printf "%s\t%s\t%t\n" .Source .Destination .RW}}{{end}}' "$service" | sed '/^$/d')

docker build -f tools/itsg-transport/Dockerfile -t "$image" .
start() {
  docker run -d --name "$1" --restart "$2" --network "$network" --user 1000:1000 \
    --env ITSG_TEST_SEND=1 --env "ITSG_REAL_SEND=${ITSG_REAL_SEND:-0}" --env "ITSG_STORAGE_DIRECTORY=$target" --env ITSG_MAIL_PASSWORD_FILE=/run/itsg-mail.password \
    --mount "type=bind,src=$storage,dst=$target" "${mounts[@]}" "$image" >/dev/null
}
probe() {
  local name=$1
  for attempt in 1 2 3 4 5; do
    if docker exec "$name" node -e '
      fetch("http://127.0.0.1:8080/api/itsg/test/00000000-0000-4000-8000-000000000001/store",{method:"POST"})
        .then(r=>process.exit(r.status===401?0:1)).catch(()=>process.exit(1))
    ' 2>/dev/null; then return 0; fi
    sleep 2
  done
  return 1
}

start "$candidate" no
trap 'docker rm -f "$candidate" >/dev/null 2>&1 || true' EXIT
if ! probe "$candidate"; then
  docker logs --tail 20 "$candidate"
  exit 1
fi
docker exec "$candidate" node --input-type=module -e '
  import {accessSync,constants,mkdtempSync,rmSync,statSync} from "node:fs";
  import {join} from "node:path";
  const root=process.env.ITSG_STORAGE_DIRECTORY;
  accessSync(process.env.ITSG_MAIL_PASSWORD_FILE,constants.R_OK);
  if ((statSync(root).mode & 0o077) !== 0) throw Error("Ablageverzeichnis ist nicht privat.");
  const temp=mkdtempSync(join(root,".check-"));
  rmSync(temp,{recursive:true});
'
docker rm -f "$candidate" >/dev/null
trap - EXIT

docker stop "$service" >/dev/null
if ! docker rename "$service" "$backup"; then
  docker start "$service" >/dev/null
  exit 1
fi
if start "$service" "$restart" && probe "$service"; then
  echo "OK: ITSG-Dienst mit geschützter Ablage läuft. Sicherung: $backup"
  docker exec "$service" node --input-type=module -e '
    import { readFileSync } from "node:fs";
    import { loadIdentities } from "./tools/itsg-transport/pair.mjs";
    const dir=process.env.ITSG_DIRECTORY||"/run/itsg";
    const ids=loadIdentities(dir,JSON.parse(readFileSync(dir+"/transport.json","utf8")));
    const ready=[...ids].filter(([ik,x])=>x.recipientPhysicalIk===ik&&x.recipient.subject.split("\n").includes("OU=IK"+ik)&&Date.parse(x.recipient.validFrom)<=Date.now()&&Date.parse(x.recipient.validTo)>=Date.now()).map(([ik])=>ik);
    console.log("Zertifizierte Empfänger-IKs für Echtversand: "+ready.join(", "));
  '

else
  docker logs --tail 20 "$service" 2>/dev/null || true
  docker rm -f "$service" >/dev/null 2>&1 || true
  docker rename "$backup" "$service"
  docker start "$service" >/dev/null
  echo 'Wechsel fehlgeschlagen. Der vorherige Dienst läuft wieder.'
  exit 1
fi
