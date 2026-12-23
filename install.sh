#!/bin/sh
# Installs these plugins into your Pi Roam, or updates them when you run it again.
#
#   curl -fsSL https://raw.githubusercontent.com/T3-Venture-Labs-Limited/pi-roam-plugins/main/install.sh | sh
#   curl -fsSL …/install.sh | sh -s -- genui automations        only these (and what they need)
#   sh install.sh --skip omarchy-theme --skip needs-you          all but these
#   sh install.sh --pi work                                      into another Pi (--dir <folder> too)
#
# It clones the repository (the newest version, without the pictures in docs/) to ~/.local/share/t3labs/pi-roam-plugins
# (PI_ROAM_PLUGINS_DIR), installs the packages of the folders that have some, and adds each folder to Pi Roam. Pi Roam
# runs a plugin from that folder, so keep it.

set -eu

REPO=${PI_ROAM_PLUGINS_REPO:-https://github.com/T3-Venture-Labs-Limited/pi-roam-plugins.git}
DIR=${PI_ROAM_PLUGINS_DIR:-${XDG_DATA_HOME:-$HOME/.local/share}/t3labs/pi-roam-plugins}
# In this order: a plugin that another needs comes first.
ALL="fnox-secrets studio genui automations langfuse openspec-view omarchy-theme needs-you journal vault-memory"

say() { printf '%s\n' "$*"; }
die() {
	printf 'install: %s\n' "$*" >&2
	exit 1
}
usage() {
	say "usage: install.sh [plugin ...] [--skip <plugin>] [--pi <name> | --dir <folder>]"
	say "plugins: $ALL"
}
known() {
	case " $ALL " in *" $1 "*) return 0 ;; esac
	return 1
}

main() {
	only=
	skip=
	where_flag=
	where=
	while [ $# -gt 0 ]; do
		case $1 in
		-h | --help)
			usage
			return 0
			;;
		--skip)
			[ $# -ge 2 ] || die "--skip needs a plugin"
			known "$2" || die "there is no plugin \"$2\" (there are: $ALL)"
			skip="$skip $2"
			shift
			;;
		--pi | --dir)
			[ $# -ge 2 ] || die "$1 needs a value"
			where_flag=$1
			where=$2
			shift
			;;
		-*) die "unknown option $1 (--help lists them)" ;;
		*)
			known "$1" || die "there is no plugin \"$1\" (there are: $ALL)"
			only="$only $1"
			;;
		esac
		shift
	done

	wanted=
	for plugin in $ALL; do
		if [ -n "$only" ]; then
			case " $only " in *" $plugin "*) ;; *) continue ;; esac
		fi
		case " $skip " in *" $plugin "*) continue ;; esac
		wanted="$wanted $plugin"
	done
	# Studio keeps its keys in Secrets.
	case " $wanted " in
	*" studio "*) case " $wanted " in *" fnox-secrets "*) ;; *) wanted="fnox-secrets$wanted" ;; esac ;;
	esac
	[ -n "$wanted" ] || die "nothing to install"

	PI_ROAM=$(command -v pi-roam || true)
	[ -n "$PI_ROAM" ] || { [ -x "$HOME/.local/bin/pi-roam" ] && PI_ROAM=$HOME/.local/bin/pi-roam; }
	[ -n "$PI_ROAM" ] || die "Pi Roam isn't installed (no pi-roam command). Get it first: https://pi.dev/roam"
	command -v git >/dev/null || die "git isn't installed"
	command -v node >/dev/null || die "Node isn't installed: 26.15.1 or newer (https://nodejs.org)"
	command -v npm >/dev/null || die "npm isn't installed (it comes with Node)"
	node -e 'const [a, b, c] = process.versions.node.split(".").map(Number); process.exit(a > 26 || (a === 26 && (b > 15 || (b === 15 && c >= 1))) ? 0 : 1)' ||
		say "Note: Node $(node --version) is older than 26.15.1, which Pi Roam asks for."

	if [ -d "$DIR/.git" ]; then
		say "Updating $DIR"
		# Your changes to a profile.ts are kept.
		git -C "$DIR" pull --quiet --ff-only --autostash ||
			die "could not update $DIR: look there with git status"
	elif [ -e "$DIR" ] && [ -n "$(ls -A "$DIR")" ]; then
		die "$DIR is there and is no clone of the plugins: move it away, or set PI_ROAM_PLUGINS_DIR"
	else
		say "Cloning into $DIR"
		mkdir -p "$(dirname "$DIR")"
		# Only the newest version, and without docs/: its films are far larger than the plugins.
		git clone --quiet --depth 1 --filter=blob:none --no-checkout "$REPO" "$DIR"
		git -C "$DIR" sparse-checkout set --no-cone '/*' '!/docs/'
		git -C "$DIR" checkout --quiet
	fi

	# Installing needs the Pi's server to run; this starts it when it doesn't.
	pi status >/dev/null 2>&1 || {
		say "Starting Pi Roam"
		pi start
	}

	failed=
	for plugin in $wanted; do
		say "== $plugin"
		if grep -q '"dependencies"' "$DIR/$plugin/package.json"; then
			(cd "$DIR/$plugin" && npm ci --ignore-scripts --omit=dev --no-audit --no-fund --loglevel=error) || {
				failed="$failed $plugin"
				continue
			}
		fi
		# Already added: then Apply below takes up what changed.
		if pi plugin sources 2>/dev/null | awk '{ print $1 }' | grep -qxF -e "$DIR/$plugin" -e "~${DIR#"$HOME"}/$plugin"; then
			say "already added"
		else
			pi plugin install "$DIR/$plugin" --yes </dev/null || failed="$failed $plugin"
		fi
	done
	pi apply </dev/null || failed="$failed (apply)"

	say ""
	[ -z "$failed" ] || die "these did not go through:$failed (pi-roam plugin list says why)"
	say "Done. Reload Pi in your browser."
	profiles=
	for plugin in $wanted; do
		case $plugin in needs-you | journal | vault-memory | langfuse) profiles="$profiles $plugin" ;; esac
	done
	if [ -n "$profiles" ]; then
		say "These read your own notes or accounts and come with placeholders. Edit their profile.ts, then run pi-roam apply:"
		for plugin in $profiles; do say "  $DIR/$plugin/profile.ts"; done
	fi
}

# pi-roam, for the Pi that was named.
pi() {
	if [ -n "$where_flag" ]; then
		"$PI_ROAM" "$@" "$where_flag" "$where"
	else
		"$PI_ROAM" "$@"
	fi
}

main "$@"
