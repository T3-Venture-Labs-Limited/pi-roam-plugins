#!/bin/sh
# @earendil-works/pi-roam 1.x is not on npm yet: copy the package the installed `pi-roam` runs (a copy, so its optional
# test peers resolve from here) and link everything it depends on. Run again after Pi Roam updates.
set -e
cd "$(dirname "$0")/.."
install=$(ls -d "$HOME"/.local/share/pi/install/pi-roam/*/node_modules | sort | tail -1)
mkdir -p node_modules/.bin node_modules/@earendil-works
link() {
	[ -e "node_modules/$1" ] && [ ! -L "node_modules/$1" ] && return 0
	mkdir -p "node_modules/$(dirname "$1")"
	ln -sfn "$install/$1" "node_modules/$1"
}
for path in "$install"/* "$install"/@*/*; do
	name=${path#"$install"/}
	case "$name" in @earendil-works/pi-roam) continue ;; @*/*) link "$name" ;; @*) ;; *) link "$name" ;; esac
done
rm -rf node_modules/@earendil-works/pi-roam
cp -r --reflink=auto "$install/@earendil-works/pi-roam" node_modules/@earendil-works/pi-roam
ln -sf "$HOME/.local/bin/pi-roam" node_modules/.bin/pi-roam
