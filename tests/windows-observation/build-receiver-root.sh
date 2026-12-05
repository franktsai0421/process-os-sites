#!/usr/bin/env bash
set -eu
# Software only. Build before either browser starts; never package captures.
root=$(mktemp -d)
mkdir -p "$root"/{bin,dev,etc,proc,sys,tmp,root,home/receiver,usr/bin}
sudo apt-get -qq update
sudo apt-get -qq install -y busybox-static
cp /bin/busybox "$root/bin"
for app in sh cat mount stat mkdir chmod chown ls id df uname; do ln -s busybox "$root/bin/$app"; done
cp "$(command -v node)" "$root/usr/bin/node"
ldd "$(command -v node)" | awk '/=> \//{print $3} /^\s*\/|\/ld-linux/ && $1 ~ /^\//{print $1}' | while read -r lib; do cp -L --parents "$lib" "$root"; done
printf 'root:x:0:0:root:/root:/bin/sh\nreceiver:x:1000:1000:receiver:/home/receiver:/bin/sh\n' > "$root/etc/passwd"
printf 'root:x:0:\nreceiver:x:1000:\n' > "$root/etc/group"
printf '[automount]\nenabled=false\n[interop]\nenabled=false\nappendWindowsPath=false\n[user]\ndefault=receiver\n' > "$root/etc/wsl.conf"
chmod 0755 "$root"
sudo touch "$root/etc/fstab"
sudo chmod 1777 "$root/tmp"
sudo chmod 0700 "$root/root" "$root/home/receiver"
mkdir -p "$root/usr/lib/process-offline"
node_modules/.bin/esbuild scripts/site-backup-observation-receiver.mjs --bundle --platform=node --format=esm --outfile="$root/usr/lib/process-offline/site-backup-observation-receiver.mjs"
cp scripts/site-backup-offline-handoff.mjs "$root/usr/lib/process-offline/handoff.mjs"
sudo chown -R root:root "$root"
sudo chown 1000:1000 "$root/home/receiver"
sudo tar -C "$root" -cf "$RUNNER_TEMP/receiver-software.tar" .
