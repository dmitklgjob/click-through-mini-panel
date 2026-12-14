import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GnomeDesktop from 'gi://GnomeDesktop';
import NM from 'gi://NM';
import Soup from 'gi://Soup?version=3.0';
import St from 'gi://St';

import {Extension, gettext as _} from 'resource:///org/gnome/shell/extensions/extension.js';
import {Spinner} from 'resource:///org/gnome/shell/ui/animation.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {getInputSourceManager} from 'resource:///org/gnome/shell/ui/status/keyboard.js';

import {COUNTRY_PROVIDERS} from './countryProviders.js';
import {getPanelOrder} from './panelElements.js';

const CTRL = Clutter.ModifierType.CONTROL_MASK;

function rgbChannels(hex, fallback) {
    if (!/^#[\da-f]{6}$/i.test(hex))
        hex = fallback;
    return hex.slice(1).match(/../g).map(channel => parseInt(channel, 16));
}

export default class TransparentMiniPanel extends Extension {
    enable() {
        this._clock = new GnomeDesktop.WallClock({time_only: true, force_seconds: true});
        this._seat = global.stage.get_context().get_backend().get_default_seat();
        this._panel = new St.BoxLayout({style_class: 'transparent-mini-panel'});
        this._label = new St.Label({style_class: 'transparent-mini-panel-text'});
        this._label.y_align = Clutter.ActorAlign.CENTER;
        this._vpnIcon = new St.Icon({
            style_class: 'transparent-mini-panel-vpn',
            y_align: Clutter.ActorAlign.CENTER,
            visible: false,
        });
        this._countryFlag = new St.Label({
            style_class: 'transparent-mini-panel-flag',
            y_align: Clutter.ActorAlign.CENTER,
            x_align: Clutter.ActorAlign.CENTER,
            opacity: 0,
        });
        this._countrySpinner = new Spinner(16, {hideOnStop: true});
        this._countrySpinner.set_x_align(Clutter.ActorAlign.CENTER);
        this._countrySpinner.set_y_align(Clutter.ActorAlign.CENTER);
        this._countrySpinner.accessible_name = _('Looking up country');
        this._countryWarning = new St.Icon({
            icon_name: 'dialog-warning-symbolic',
            accessible_name: _('Could not determine country'),
            style_class: 'transparent-mini-panel-country-warning',
            y_align: Clutter.ActorAlign.CENTER,
            x_align: Clutter.ActorAlign.CENTER,
            visible: false,
        });
        this._countrySlot = new St.Widget({
            layout_manager: new Clutter.BinLayout(),
            style_class: 'transparent-mini-panel-country-slot',
            y_align: Clutter.ActorAlign.CENTER,
            visible: false,
        });
        for (const actor of [this._countryFlag, this._countrySpinner, this._countryWarning])
            this._countrySlot.add_child(actor);
        this._vpnGroup = new St.BoxLayout({
            style_class: 'transparent-mini-panel-vpn-group',
            visible: false,
        });
        for (const actor of [this._vpnIcon, this._countrySlot]) {
            this._vpnGroup.add_child(actor);
            actor.connectObject('notify::visible', () => this._syncVpnVisibility(), this._panel);
        }
        this._layoutLabel = new St.Label({
            style_class: 'transparent-mini-panel-text',
            y_align: Clutter.ActorAlign.CENTER,
            visible: false,
        });
        this._settings = this.getSettings();
        this._elements = {
            'show-clock': this._label,
            'show-vpn': this._vpnGroup,
            'show-layout': this._layoutLabel,
        };
        for (const actor of Object.values(this._elements))
            this._panel.add_child(actor);
        for (const actor of [this._vpnGroup, this._layoutLabel])
            actor.connectObject('notify::visible', () => this._syncPanelVisibility(), this._panel);
        this._syncPanelOrder();
        this._inputSources = getInputSourceManager();
        this._inputSources.connectObject(
            'current-source-changed', () => this._syncLayout(),
            'keymap-changed', () => this._syncLayout(), this._panel);
        this._syncLayout();
        this._syncPanelVisibility();
        this._monitor = null;
        this._needsInitialPosition = true;
        this._updateTime();
        this._clockId = this._clock.connect('notify::clock', () => this._updateTime());
        this._mappedId = this._panel.connect('notify::mapped', panel =>
            this._setCompositingRequired(panel.mapped));
        this._allocationId = this._panel.connect('notify::allocation', () => this._queueFit());
        this._eventId = global.stage.connect('captured-event', (_actor, event) =>
            this._handleEvent(event));

        Main.layoutManager.addTopChrome(this._panel);
        this._setCompositingRequired(this._panel.mapped);
        this._applyAppearance();
        this._settingsId = this._settings.connect('changed', (_settings, key) => {
            if (key === 'show-vpn-status' || key.startsWith('vpn-'))
                this._syncVpnIcon();
            else if (key === 'show-country-flag' || key === 'country-provider')
                this._queueCountryLookup();
            else if (key === 'show-vpn') {
                this._syncVpnVisibility();
                this._queueCountryLookup();
            } else if (key === 'show-clock')
                this._syncPanelVisibility();
            else if (key === 'show-layout')
                this._syncLayout();
            else if (key === 'panel-elements')
                this._syncPanelOrder();
            else if (key !== 'panel-position')
                this._applyAppearance();
        });
        this._startNetworkMonitor();
        this._syncVpnIcon();
        this._queueCountryLookup();
        this._monitorsChangedId = Main.layoutManager.connect('monitors-changed', () => {
            this._finishDrag();
            this._monitor = null;
            this._needsInitialPosition = true;
            this._queueFit();
        });

        // Ctrl can change while keyboard focus belongs to an application.
        this._syncPointer();
        this._pointerSource = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 16, () => {
            this._syncPointer();
            return GLib.SOURCE_CONTINUE;
        });

        // Shell also destroys the panel directly when the session ends.
        this._destroyId = this._panel.connect('destroy', () =>
            this._cleanupPanel({destroyActors: false}));
    }

    disable() {
        if (this._panel)
            this._cleanupPanel({destroyActors: true});
    }

    _cleanupPanel({destroyActors}) {
        GLib.Source.remove(this._pointerSource);
        this._pointerSource = 0;
        this._finishDrag();
        if (this._positionSource) {
            GLib.Source.remove(this._positionSource);
            this._positionSource = 0;
        }
        global.stage.disconnect(this._eventId);
        Main.layoutManager.disconnect(this._monitorsChangedId);
        this._settings.disconnect(this._settingsId);
        this._stopNetworkMonitor();
        this._clock.disconnect(this._clockId);
        this._panel.disconnect(this._destroyId);
        this._panel.disconnect(this._mappedId);
        this._panel.disconnect(this._allocationId);
        this._inputSources.disconnectObject(this._panel);
        this._setPointerFocus(false);
        this._setCompositingRequired(false);

        if (destroyActors) {
            for (const actor of [this._vpnIcon, this._countrySlot, this._vpnGroup, this._layoutLabel])
                actor.disconnectObject(this._panel);
            this._label.destroy();
            this._layoutLabel.destroy();
            this._vpnIcon.destroy();
            this._countryFlag.destroy();
            this._countrySpinner.destroy();
            this._countryWarning.destroy();
            this._countrySlot.destroy();
            this._vpnGroup.destroy();
            this._panel.destroy();
        }

        this._label = null;
        this._panel = null;
        this._monitor = null;
        this._settings = null;
        this._inputSources = null;
        this._layoutLabel = null;
        this._elements = null;
        this._vpnIcon = null;
        this._countryFlag = null;
        this._countrySlot = null;
        this._countrySpinner = null;
        this._countryWarning = null;
        this._vpnGroup = null;
        this._seat = null;
        this._clock = null;
    }

    _updateTime() {
        if (this._label)
            this._label.text = GLib.DateTime.new_now_local().format('%H:%M:%S');
    }

    _syncLayout() {
        if (!this._panel)
            return;
        const manager = this._inputSources;
        const source = manager.keyboardManager.isExternal()
            ? manager.keyboardManager
            : manager.currentSource;
        const label = source?.shortName?.toUpperCase() ?? '';
        this._layoutLabel.text = label;
        this._layoutLabel.visible = Boolean(label) && this._settings.get_boolean('show-layout');
    }

    _syncPanelOrder() {
        getPanelOrder(this._settings).forEach((key, index) =>
            this._panel.set_child_at_index(this._elements[key], index));
    }

    _syncPanelVisibility() {
        if (this._panel)
            this._label.visible = this._settings.get_boolean('show-clock') ||
                (!this._vpnGroup.visible && !this._layoutLabel.visible);
    }

    _syncVpnVisibility() {
        if (this._panel)
            this._vpnGroup.visible = this._settings.get_boolean('show-vpn') &&
                (this._vpnIcon.visible || this._countrySlot.visible);
    }

    _setCompositingRequired(required) {
        if (required === Boolean(this._compositingRequired))
            return;

        // A visible overlay still needs compositing when another panel releases its hold.
        if (required)
            global.compositor.disable_unredirect();
        else
            global.compositor.enable_unredirect();
        this._compositingRequired = required;
    }

    _applyAppearance() {
        if (!this._label)
            return;

        const settings = this._settings;
        const font = settings.get_string('font-family').replace(/[\\"\n\r\f]/g, '\\$&');
        const size = settings.get_int('font-size');
        const backgroundRgb = rgbChannels(settings.get_string('background-color'), '#813d9c');
        const textRgb = rgbChannels(settings.get_string('text-color'), '#ffffff');
        const backgroundOpacity = settings.get_int('background-opacity') / 100;
        this._panel.set_style(`background-color: rgba(${backgroundRgb.join(', ')}, ${backgroundOpacity});`);
        const textStyle = `
            font-family: "${font}";
            font-size: ${size}pt;
            color: rgb(${textRgb.join(', ')});
            text-shadow: none;
        `;
        this._label.set_style(textStyle);
        this._layoutLabel.set_style(textStyle);
    }

    _startNetworkMonitor() {
        this._networkSignals = [];
        this._connectionSignals = [];
        const cancellable = new Gio.Cancellable();
        this._networkInit = cancellable;
        NM.Client.new_async(cancellable, (_source, result) => {
            let client;
            try {
                client = NM.Client.new_finish(result);
            } catch {
                if (this._networkInit === cancellable && this._panel) {
                    this._networkInit = null;
                    this._queueCountryLookup();
                }
                return;
            }
            if (this._networkInit !== cancellable || !this._panel)
                return;

            this._networkInit = null;
            this._network = client;
            this._networkSignals = [
                client.connect('notify::active-connections', () => this._watchConnections()),
                client.connect('notify::primary-connection', () => this._queueCountryLookup()),
                client.connect('notify::connectivity', () => this._queueCountryLookup()),
            ];
            this._watchConnections();
        });
    }

    _stopNetworkMonitor() {
        this._networkInit?.cancel();
        this._networkInit = null;
        this._cancelCountryLookup();
        for (const [connection, id] of this._connectionSignals)
            connection.disconnect(id);
        for (const id of this._networkSignals)
            this._network.disconnect(id);
        this._connectionSignals = [];
        this._networkSignals = [];
        this._network = null;
        this._countrySession = null;
    }

    _watchConnections() {
        for (const [connection, id] of this._connectionSignals)
            connection.disconnect(id);
        this._connectionSignals = this._network.get_active_connections().map(connection => [
            connection,
            connection.connect('notify::state', () => this._syncNetwork()),
        ]);
        this._syncNetwork();
    }

    _syncNetwork() {
        this._syncVpnIcon();
        this._queueCountryLookup();
    }

    _syncVpnIcon() {
        if (!this._panel)
            return;
        const types = this._settings.get_strv('vpn-connection-types');
        const blocked = this._settings.get_strv('vpn-connections-blocklist');
        const allowed = this._settings.get_strv('vpn-connections-allowlist');
        const active = this._connectionSignals.some(([connection]) =>
            connection.state === NM.ActiveConnectionState.ACTIVATED &&
            !blocked.includes(connection.id) &&
            (allowed.includes(connection.id) || types.includes(connection.type)));
        this._vpnIcon.icon_name = active ? 'changes-prevent-symbolic' : 'changes-allow-symbolic';
        this._vpnIcon.accessible_name = active ? _('VPN active') : _('VPN inactive');
        this._vpnIcon.style_class = `transparent-mini-panel-vpn ${active ? 'vpn-active' : 'vpn-inactive'}`;
        this._vpnIcon.visible = this._settings.get_boolean('show-vpn-status');
    }

    _cancelCountryLookup() {
        if (this._countrySource) {
            GLib.Source.remove(this._countrySource);
            this._countrySource = 0;
        }
        this._countryLookup?.cancel();
        this._countryLookup = null;
    }

    _queueCountryLookup() {
        this._cancelCountryLookup();
        if (!this._panel)
            return;
        if (!this._settings.get_boolean('show-vpn') ||
            !this._settings.get_boolean('show-country-flag')) {
            this._setCountryState('hidden');
            return;
        }

        if (!this._network) {
            this._setCountryState(this._networkInit ? 'loading' : 'error');
            return;
        }

        if (!this._connectionSignals.some(([connection]) =>
                connection.state === NM.ActiveConnectionState.ACTIVATED) ||
            this._network.connectivity === NM.ConnectivityState.NONE) {
            this._setCountryState('error');
            return;
        }

        this._setCountryState('loading');
        this._countrySource = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 1200, () => {
            this._countrySource = 0;
            this._countryLookup = new Gio.Cancellable();
            this._lookupCountry(this._countryLookup);
            return GLib.SOURCE_REMOVE;
        });
    }

    _setCountryState(state) {
        this._countrySlot.visible = state !== 'hidden';
        this._countryFlag.opacity = state === 'flag' ? 255 : 0;
        this._countryWarning.visible = state === 'error';
        if (state === 'loading') {
            if (!this._countrySpinner.visible)
                this._countrySpinner.play();
        } else if (this._countrySpinner.visible) {
            this._countrySpinner.stop();
        }
    }

    _lookupCountry(cancellable) {
        const {url, field} = COUNTRY_PROVIDERS[this._settings.get_int('country-provider')];
        this._countrySession ??= new Soup.Session({timeout: 6});
        const message = Soup.Message.new('GET', url);
        this._countrySession.send_and_read_async(message, GLib.PRIORITY_DEFAULT, cancellable,
            (session, result) => {
                let code;
                try {
                    const bytes = session.send_and_read_finish(result);
                    if (message.status_code === Soup.Status.OK) {
                        const data = JSON.parse(new TextDecoder().decode(bytes.get_data()));
                        if (data.success !== false && data.status !== 'fail')
                            code = data[field];
                    }
                } catch {
                    // Transport or JSON errors use the same indicator as an invalid country code.
                }
                if (this._countryLookup !== cancellable || !this._panel)
                    return;
                if (typeof code === 'string' && /^[a-z]{2}$/i.test(code)) {
                    this._countryFlag.text = Array.from(code.toUpperCase(), char =>
                        String.fromCodePoint(0x1f1e6 + char.charCodeAt(0) - 65)).join('');
                    this._setCountryState('flag');
                } else {
                    this._setCountryState('error');
                }
                this._countryLookup = null;
            });
    }

    _queueFit() {
        if (this._positionSource)
            return;

        // Wait for the allocation before measuring the clock.
        this._positionSource = GLib.idle_add(GLib.PRIORITY_HIGH_IDLE, () => {
            this._positionSource = 0;
            const label = this._panel;
            if (!label)
                return GLib.SOURCE_REMOVE;

            const position = this._needsInitialPosition
                ? this._settings.get_value('panel-position').deepUnpack()
                : null;
            const [saved, x, y] = position ?? [];
            if (saved)
                this._monitor = Main.layoutManager.findMonitorForPoint(x, y);
            const monitor = this._monitor ?? Main.layoutManager.primaryMonitor;
            if (monitor) {
                const scale = this._fitToMonitor(monitor);
                if (this._needsInitialPosition) {
                    this._needsInitialPosition = false;
                    this._moveWithinMonitor(
                        monitor, scale,
                        saved ? x : monitor.x + (monitor.width - label.width * scale) / 2,
                        saved ? y : monitor.y + Main.layoutManager.panelBox.height);
                }
            }
            return GLib.SOURCE_REMOVE;
        });
    }

    _fitToMonitor(monitor) {
        const label = this._panel;
        const scale = Math.min(1, monitor.width / label.width, monitor.height / label.height);
        if (label.scale_x !== scale)
            label.set_scale(scale, scale);
        return scale;
    }

    _moveWithinMonitor(monitor, scale, x, y) {
        const label = this._panel;
        const maxX = monitor.x + Math.max(0, monitor.width - Math.ceil(label.width * scale));
        const maxY = monitor.y + Math.max(0, monitor.height - Math.ceil(label.height * scale));
        const left = Math.max(monitor.x, Math.min(maxX, Math.round(x)));
        const top = Math.max(monitor.y, Math.min(maxY, Math.round(y)));
        if (left !== label.x || top !== label.y)
            label.set_position(left, top);
    }

    _syncPointer() {
        if (!this._panel?.mapped) {
            this._finishDrag();
            this._setPointerFocus(false);
            return;
        }

        const [x, y, modifiers] = global.get_pointer();
        const ctrlHeld = (modifiers & CTRL) !== 0;
        if (!ctrlHeld || !(modifiers & Clutter.ModifierType.BUTTON1_MASK))
            this._finishDrag();
        else if (this._drag)
            this._moveWithPointer(x, y);

        const label = this._panel;
        const capture = ctrlHeld && (this._contains(x, y) || Boolean(this._drag));
        if (label.reactive !== capture) {
            label.reactive = capture;
            label.queue_redraw();
        }

        // Mutter 50 skips pointer picking when no Shell UI needs focus.
        this._setPointerFocus(capture);
    }

    _moveWithPointer(x, y) {
        const monitor = Main.layoutManager.monitors.find(m =>
            x >= m.x && x < m.x + m.width && y >= m.y && y < m.y + m.height);
        this._monitor = monitor ?? this._monitor ?? Main.layoutManager.primaryMonitor;
        if (!this._monitor)
            return;

        this._needsInitialPosition = false;
        this._moveWithinMonitor(
            this._monitor, this._fitToMonitor(this._monitor),
            x - this._drag.offsetX, y - this._drag.offsetY);
    }

    _finishDrag() {
        const drag = this._drag;
        this._drag = null;
        if (!drag || !this._panel)
            return;

        const {x, y} = this._panel;
        if (x !== drag.startX || y !== drag.startY)
            this._settings.set_value('panel-position', new GLib.Variant('(bii)', [true, x, y]));
    }

    _setPointerFocus(enabled) {
        if (enabled && !this._pointerFocus) {
            this._seat.inhibit_unfocus();
            this._pointerFocus = true;
        } else if (!enabled && this._pointerFocus) {
            this._seat.uninhibit_unfocus();
            this._pointerFocus = false;
        }
    }

    _handleEvent(event) {
        const type = event.type();
        if (type !== Clutter.EventType.BUTTON_PRESS &&
            type !== Clutter.EventType.BUTTON_RELEASE &&
            type !== Clutter.EventType.MOTION &&
            type !== Clutter.EventType.SCROLL)
            return Clutter.EVENT_PROPAGATE;

        if (!(event.get_state() & CTRL) || !this._panel?.mapped)
            return Clutter.EVENT_PROPAGATE;

        const [x, y] = event.get_coords();
        if (!this._drag && !this._contains(x, y))
            return Clutter.EVENT_PROPAGATE;

        switch (type) {
        case Clutter.EventType.BUTTON_PRESS:
            if (event.get_button() === Clutter.BUTTON_PRIMARY) {
                const {x: startX, y: startY} = this._panel;
                this._drag = {startX, startY, offsetX: x - startX, offsetY: y - startY};
            }
            return Clutter.EVENT_STOP;
        case Clutter.EventType.BUTTON_RELEASE:
            if (event.get_button() === Clutter.BUTTON_PRIMARY) {
                if (this._drag)
                    this._moveWithPointer(x, y);
                this._finishDrag();
            } else if (event.get_button() === Clutter.BUTTON_SECONDARY) {
                this.openPreferences();
            }
            return Clutter.EVENT_STOP;
        default:
            return Clutter.EVENT_STOP;
        }
    }

    _contains(x, y) {
        const {x: left, y: top, width, height, scale_x, scale_y} = this._panel;
        return x >= left && x < left + width * scale_x &&
            y >= top && y < top + height * scale_y;
    }
}
