// Generated with AI for personal use.
// Do NOT upload to extensions.gnome.org (EGO) unless you understand JavaScript
// and can maintain this code.

import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import NM from 'gi://NM';
import Soup from 'gi://Soup?version=3.0';
import St from 'gi://St';
import {gettext as _} from 'resource:///org/gnome/shell/extensions/extension.js';
import {Spinner} from 'resource:///org/gnome/shell/ui/animation.js';
import {COUNTRY_PROVIDERS} from '../countryProviders.js';

export class VpnIndicator {
    constructor(settings) {
        this._settings = settings;
        this._vpnIcon = new St.Icon({
            style_class: 'transparent-mini-panel-vpn',
            y_align: Clutter.ActorAlign.CENTER,
            visible: false,
        });
        this._countryFlag = new St.Icon({
            icon_size: 20,
            y_align: Clutter.ActorAlign.CENTER,
            x_align: Clutter.ActorAlign.CENTER,
            visible: false,
        });
        this._countryCode = new St.Label({
            style_class: 'transparent-mini-panel-code',
            y_align: Clutter.ActorAlign.CENTER,
            x_align: Clutter.ActorAlign.CENTER,
            visible: false,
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
        for (const actor of [this._countryFlag, this._countryCode, this._countrySpinner, this._countryWarning])
            this._countrySlot.add_child(actor);
        this.actor = new St.BoxLayout({
            style_class: 'transparent-mini-panel-vpn-group',
            visible: false,
        });
        for (const actor of [this._vpnIcon, this._countrySlot]) {
            this.actor.add_child(actor);
            actor.connectObject('notify::visible', () => this._syncVpnVisibility(), this.actor);
        }
        this._settingsId = settings.connect('changed', (_settings, key) => {
            if (key === 'show-vpn-status' || key.startsWith('vpn-'))
                this._syncVpnIcon();
            else if (key === 'show-country-flag' || key === 'country-provider')
                this._queueCountryLookup();
            else if (key === 'show-vpn') {
                this._syncVpnVisibility();
                this._queueCountryLookup();
            }
        });
        this._startNetworkMonitor();
        this._syncNetwork();
    }

    destroy() {
        this._cancelCountryLookup();
        this._networkInit?.cancel();
        this._networkInit = null;
        this._settings.disconnect(this._settingsId);
        this._disconnectConnections();
        for (const id of this._networkSignals)
            this._network.disconnect(id);
        this._countrySession?.abort();
        this._countrySession = null;
        this._network = null;
        this._settings = null;
        this._vpnIcon = null;
        this._countryFlag = null;
        this._countryCode = null;
        this._countrySlot = null;
        this._countrySpinner = null;
        this._countryWarning = null;
        this.actor = null;
    }

    _syncVpnVisibility() {
        this.actor.visible = this._settings.get_boolean('show-vpn') &&
            (this._vpnIcon.visible || this._countrySlot.visible);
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
                if (this._networkInit === cancellable) {
                    this._networkInit = null;
                    this._queueCountryLookup();
                }
                return;
            }
            if (this._networkInit !== cancellable)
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

    _disconnectConnections() {
        for (const [connection, id] of this._connectionSignals)
            connection.disconnect(id);
        this._connectionSignals = [];
    }

    _watchConnections() {
        this._disconnectConnections();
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
        this._countryFlag.visible = state === 'flag';
        this._countryCode.visible = state === 'code';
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
                if (this._countryLookup !== cancellable)
                    return;
                if (typeof code === 'string' && /^[a-z]{2}$/i.test(code)) {
                    this._showCountry(code.toUpperCase(), cancellable);
                    return;
                }
                this._countryLookup = null;
                this._setCountryState('error');
            });
    }

    _showCountry(code, cancellable) {
        const root = Gio.File.new_for_uri(import.meta.url).get_parent().get_parent();
        const flag = root.resolve_relative_path(`icons/flags/${code.toLowerCase()}.svg`);
        flag.query_info_async('standard::type', Gio.FileQueryInfoFlags.NONE, GLib.PRIORITY_DEFAULT,
            cancellable, (file, result) => {
                if (this._countryLookup !== cancellable)
                    return;
                this._countryLookup = null;
                try {
                    file.query_info_finish(result);
                } catch {
                    this._countryCode.text = code;
                    this._setCountryState('code');
                    return;
                }
                this._countryFlag.gicon = new Gio.FileIcon({file});
                this._countryFlag.accessible_name = code;
                this._setCountryState('flag');
            });
    }
}
