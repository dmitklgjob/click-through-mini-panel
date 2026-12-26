// Generated with AI for personal use.
// Do NOT upload to extensions.gnome.org (EGO) unless you understand JavaScript
// and can maintain this code.

import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import Gtk from 'gi://Gtk?version=4.0';
import NM from 'gi://NM';
import {gettext as _} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';
import {COUNTRY_PROVIDERS} from '../countryProviders.js';

export class VpnPreferences {
    constructor(window, settings) {
        const page = new Adw.PreferencesPage({
            name: 'vpn', title: 'VPN', icon_name: 'network-vpn-symbolic',
        });
        const group = new Adw.PreferencesGroup();
        const status = new Adw.SwitchRow({title: _('VPN status icon')});
        const flag = new Adw.SwitchRow({
            title: _('Country flag'),
            subtitle: _('When enabled, the selected service sees your public IP to look up your country.'),
        });
        settings.bind('show-vpn-status', status, 'active', Gio.SettingsBindFlags.DEFAULT);
        settings.bind('show-country-flag', flag, 'active', Gio.SettingsBindFlags.DEFAULT);
        group.add(status);
        group.add(flag);
        group.add(this._createCountryProviderRow(settings));
        page.add(group);
        const connections = Gtk.StringList.new([]);
        this._signals = [
            this._addVpnTypes(page, window, settings),
            this._addConnectionRules(page, settings, connections, 'vpn-connections-blocklist',
                _('Blocked connections'), _('Never treat these connections as VPN. This list takes priority.')),
            this._addConnectionRules(page, settings, connections, 'vpn-connections-allowlist',
                _('Allowed connections'), _('Treat these active connections as VPN regardless of type.')),
        ];
        window.add(page);
        this._settings = settings;
        this._stopWatching = this._watchConnectionNames(connections);
    }

    destroy() {
        this._stopWatching();
        this._stopWatching = null;
        for (const id of this._signals)
            this._settings.disconnect(id);
        this._settings = null;
    }

    _addVpnTypes(page, window, settings) {
        const key = 'vpn-connection-types';
        const group = new Adw.PreferencesGroup({
            title: _('VPN connection types'),
            description: _('Active connections of these NetworkManager types count as VPN.'),
        });
        const reset = new Gtk.Button({
            icon_name: 'edit-undo-symbolic',
            tooltip_text: _('Reset VPN types'),
            valign: Gtk.Align.CENTER,
        });
        reset.connect('clicked', () => settings.reset(key));
        group.header_suffix = reset;
        const entry = new Gtk.Entry({placeholder_text: 'wireguard', width_chars: 12, valign: Gtk.Align.CENTER});
        const info = new Gtk.Button({
            icon_name: 'help-about-symbolic',
            tooltip_text: _('About connection types'),
            valign: Gtk.Align.CENTER,
        });
        info.connect('clicked', () => this._showInfo(window, _('VPN connection types'),
            _('Enter a NetworkManager type, such as vpn, wireguard, tun or tap. For a single connection, use the allowed or blocked list.')));
        const add = new Adw.ActionRow({title: _('Add a VPN connection type')});
        add.add_suffix(info);
        add.add_suffix(entry);
        group.add(add);
        const list = this._addRuleList(group, settings, key, _('Connection types'));
        const button = this._addRuleButton(add, settings, key, list.row, () => entry.text.trim().toLowerCase());
        entry.connect('changed', () => { button.sensitive = entry.text.trim().length > 0; });
        entry.connect('activate', () => { if (button.sensitive) button.emit('clicked'); });
        button.sensitive = false;
        button.connect('clicked', () => { entry.text = ''; });
        page.add(group);
        return list.signal;
    }

    _addConnectionRules(page, settings, connections, key, title, description) {
        const group = new Adw.PreferencesGroup({title, description});
        const add = new Adw.ActionRow({title: _('Choose a connection to add')});
        const selector = new Gtk.DropDown({model: connections, valign: Gtk.Align.CENTER});
        add.add_suffix(selector);
        group.add(add);
        const list = this._addRuleList(group, settings, key, _('Connections'));
        const button = this._addRuleButton(add, settings, key, list.row, () => selector.selected_item?.string);
        const sync = () => { button.sensitive = selector.selected_item !== null; };
        selector.connect('notify::selected-item', sync);
        sync();
        page.add(group);
        return list.signal;
    }

    _addRuleButton(row, settings, key, list, getValue) {
        const button = new Gtk.Button({label: _('Add'), valign: Gtk.Align.CENTER});
        row.add_suffix(button);
        button.connect('clicked', () => {
            const value = getValue();
            const values = settings.get_strv(key);
            if (value && !values.includes(value))
                settings.set_strv(key, [...values, value]);
            if (value)
                list.expanded = true;
        });
        return button;
    }

    _addRuleList(group, settings, key, title) {
        const row = new Adw.ExpanderRow({title});
        group.add(row);
        let children = [];
        const update = () => {
            for (const child of children)
                row.remove(child);
            children = settings.get_strv(key).map(value => {
                const item = new Adw.ActionRow({title: value, use_markup: false});
                const remove = new Gtk.Button({
                    icon_name: 'list-remove-symbolic',
                    tooltip_text: _('Remove'),
                    valign: Gtk.Align.CENTER,
                });
                remove.connect('clicked', () =>
                    settings.set_strv(key, settings.get_strv(key).filter(entry => entry !== value)));
                item.add_suffix(remove);
                row.add_row(item);
                return item;
            });
        };
        update();
        return {row, signal: settings.connect(`changed::${key}`, update)};
    }

    _watchConnectionNames(model) {
        const cancellable = new Gio.Cancellable();
        let client;
        let signals = [];
        NM.Client.new_async(cancellable, (_source, result) => {
            try {
                client = NM.Client.new_finish(result);
            } catch {
                return;
            }
            if (cancellable.is_cancelled())
                return;
            const refresh = () => {
                const names = new Set([
                    ...client.get_connections().map(connection => connection.get_id()),
                    ...client.get_active_connections().map(connection => connection.id),
                ].filter(Boolean));
                model.splice(0, model.get_n_items(), [...names].sort((a, b) => a.localeCompare(b)));
            };
            signals = [
                client.connect('notify::connections', refresh),
                client.connect('notify::active-connections', refresh),
            ];
            refresh();
        });
        return () => {
            cancellable.cancel();
            for (const id of signals)
                client.disconnect(id);
        };
    }

    _createCountryProviderRow(settings) {
        const row = new Adw.ComboRow({
            title: _('Country lookup service'),
            model: Gtk.StringList.new(COUNTRY_PROVIDERS.map(provider => provider.name)),
        });
        settings.bind('country-provider', row, 'selected', Gio.SettingsBindFlags.DEFAULT);
        return row;
    }

    _showInfo(window, heading, body) {
        const dialog = new Adw.AlertDialog({heading, body});
        dialog.add_response('close', _('OK'));
        dialog.default_response = 'close';
        dialog.close_response = 'close';
        dialog.present(window);
    }

}
