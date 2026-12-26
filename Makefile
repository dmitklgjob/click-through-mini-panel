.PHONY: run run-english package install uninstall

EXTENSION_UUID := click-through-mini-panel@dmitklgjob.github.io
BUILD_DIR := build
EXTENSION_ARCHIVE := $(BUILD_DIR)/$(EXTENSION_UUID).shell-extension.zip
GETTEXT_DOMAIN := transparent-mini-panel
.DEFAULT_GOAL := run

package:
	mkdir -p "$(BUILD_DIR)"
	gnome-extensions pack --force --out-dir="$(BUILD_DIR)" --podir=po --extra-source=countryProviders.js --extra-source=panelElements.js --extra-source=shell --extra-source=prefs \
		--extra-source=icons --extra-source=LICENSE .

install: package
	gnome-extensions install --force "$(EXTENSION_ARCHIVE)"
	@printf '%s\n' "On Wayland, log out and log back in to load the installed extension." \
		"If it is disabled after logging back in, run: gnome-extensions enable $(EXTENSION_UUID)"

uninstall:
	gnome-extensions uninstall "$(EXTENSION_UUID)"
	@printf '%s\n' "On Wayland, log out and log back in to finish removing the extension."

run-english: export LC_ALL := C.UTF-8
run-english: export LANGUAGE := en
run-english: run

run:
	@set -eu; \
	if [ -z "$${WAYLAND_DISPLAY:-}" ]; then \
		printf '%s\n' 'Run make run from a Wayland desktop session.' >&2; \
		exit 1; \
	fi; \
	case "$$WAYLAND_DISPLAY" in \
		/*) parent_display="$$WAYLAND_DISPLAY" ;; \
		*) parent_display="$$XDG_RUNTIME_DIR/$$WAYLAND_DISPLAY" ;; \
	esac; \
	session_dir=$$(mktemp -d /tmp/transparent-mini-panel.XXXXXX); \
	trap 'rm -rf -- "$$session_dir"' EXIT; \
	trap 'exit 130' INT; \
	trap 'exit 143' TERM; \
	export PIPEWIRE_RUNTIME_DIR="$${PIPEWIRE_RUNTIME_DIR:-$$XDG_RUNTIME_DIR}"; \
	export XDG_RUNTIME_DIR="$$session_dir/runtime"; \
	export XDG_CONFIG_HOME="$$session_dir/config"; \
	export XDG_CACHE_HOME="$$session_dir/cache"; \
	export XDG_DATA_HOME="$$session_dir/data"; \
	export XDG_STATE_HOME="$$session_dir/state"; \
	export GSETTINGS_BACKEND=keyfile WAYLAND_DISPLAY="$$parent_display"; \
	unset WAYLAND_SOCKET; \
	extension_dir="$$XDG_DATA_HOME/gnome-shell/extensions/$(EXTENSION_UUID)"; \
	mkdir -m 700 "$$XDG_RUNTIME_DIR"; \
	mkdir -p "$$extension_dir/schemas"; \
	cp metadata.json extension.js stylesheet.css prefs.js countryProviders.js panelElements.js "$$extension_dir/"; \
	cp -R shell prefs icons "$$extension_dir/"; \
	cp schemas/*.gschema.xml "$$extension_dir/schemas/"; \
	glib-compile-schemas --strict "$$extension_dir/schemas"; \
	mkdir -p "$$extension_dir/locale/ru/LC_MESSAGES"; \
	msgfmt --check -o "$$extension_dir/locale/ru/LC_MESSAGES/$(GETTEXT_DOMAIN).mo" po/ru.po; \
	dbus-run-session -- sh -ec '\
		gsettings set org.gnome.shell enabled-extensions "$$1"; \
		exec gnome-shell --devkit --wayland --no-x11 \
	' sh "['$(EXTENSION_UUID)']"
