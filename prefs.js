import Adw from 'gi://Adw';
import Gdk from 'gi://Gdk?version=4.0';
import Gio from 'gi://Gio';
import GObject from 'gi://GObject';
import Gtk from 'gi://Gtk?version=4.0';
import NM from 'gi://NM';
import Pango from 'gi://Pango';

import {ExtensionPreferences, gettext as _} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

import {COUNTRY_PROVIDERS} from './countryProviders.js';
import {getPanelOrder} from './panelElements.js';

export default class TransparentMiniPanelPreferences extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        const settings = this.getSettings();
        const settingsSignals = this._addGeneralPage(window, settings);
        const stopWatchingConnections = this._addVpnPage(window, settings, settingsSignals);
        this._addAboutPage(window);
        window.connect('close-request', () => {
            stopWatchingConnections();
            for (const id of settingsSignals)
                settings.disconnect(id);
            return false;
        });
    }

    _addGeneralPage(window, settings) {
        const page = new Adw.PreferencesPage({
            name: 'general', title: _('General'), icon_name: 'preferences-system-symbolic',
        });
        const background = new Adw.PreferencesGroup({title: _('Panel background')});
        page.add(background);
        window.add(page);
        const settingsSignals = [
            this._addColor(background, settings, 'background-color', _('Background color')),
            this._addTransparency(background, settings, 'background-opacity', _('Background transparency (%)')),
            ...this._addTextGroup(page, settings),
            ...this._addElementsGroup(page, window, settings),
        ];

        const resetGroup = new Adw.PreferencesGroup();
        const reset = new Adw.ButtonRow({title: _('Reset to defaults')});
        reset.connect('activated', () => {
            for (const key of settings.settings_schema.list_keys())
                settings.reset(key);
        });
        resetGroup.add(reset);
        page.add(resetGroup);
        return settingsSignals;
    }

    _addTextGroup(page, settings) {
        const text = new Adw.PreferencesGroup({title: _('Panel text')});
        page.add(text);

        const font = new Gtk.FontDialogButton({
            dialog: new Gtk.FontDialog({title: _('Choose a font')}),
            level: Gtk.FontLevel.FAMILY,
            valign: Gtk.Align.CENTER,
        });
        const showFont = () => {
            const description = new Pango.FontDescription();
            description.set_family(settings.get_string('font-family'));
            font.font_desc = description;
        };
        showFont();
        font.connect('notify::font-desc', () => {
            const family = font.font_desc?.get_family();
            if (family && family !== settings.get_string('font-family'))
                settings.set_string('font-family', family);
        });
        this._addControl(text, _('Font'), font);
        this._addNumber(text, settings, 'font-size', _('Font size (pt)'), 6, 96);
        return [
            settings.connect('changed::font-family', showFont),
            this._addColor(text, settings, 'text-color', _('Text color')),
        ];
    }

    _addElementsGroup(page, window, settings) {
        const group = new Adw.PreferencesGroup({
            title: _('Panel elements'),
            description: _('Drag the handles to change the order of the elements.'),
        });
        const list = new Gtk.ListBox({selection_mode: Gtk.SelectionMode.NONE, css_classes: ['boxed-list']});
        group.add(list);
        page.add(group);
        const titles = {
            'show-clock': _('Clock'),
            'show-vpn': 'VPN',
            'show-layout': _('Keyboard layout'),
        };
        let order = getPanelOrder(settings);
        const keys = new Map();
        const toggles = new Map();
        list.set_sort_func((left, right) => order.indexOf(keys.get(left)) - order.indexOf(keys.get(right)));

        for (const key of order) {
            const toggle = new Gtk.Switch({valign: Gtk.Align.CENTER});
            const row = new Adw.ActionRow({title: titles[key], activatable_widget: toggle});
            if (key === 'show-vpn') {
                const preferences = new Gtk.Button({
                    icon_name: 'emblem-system-symbolic',
                    tooltip_text: _('VPN settings'),
                    valign: Gtk.Align.CENTER,
                });
                preferences.connect('clicked', () => { window.visible_page_name = 'vpn'; });
                row.add_suffix(preferences);
            }
            row.add_suffix(toggle);
            keys.set(row, key);
            toggles.set(key, toggle);
            settings.bind(key, toggle, 'active',
                Gio.SettingsBindFlags.DEFAULT | Gio.SettingsBindFlags.NO_SENSITIVITY);
            const handle = new Gtk.Image({
                icon_name: 'list-drag-handle-symbolic',
                tooltip_text: _('Drag to reorder'),
            });
            handle.set_cursor_from_name('grab');
            row.add_prefix(handle);
            const drag = new Gtk.DragSource({actions: Gdk.DragAction.MOVE});
            drag.connect('prepare', () => Gdk.ContentProvider.new_for_value(key));
            handle.add_controller(drag);
            const drop = Gtk.DropTarget.new(GObject.TYPE_STRING, Gdk.DragAction.MOVE);
            drop.connect('drop', (_target, source, _x, y) => {
                if (source === key || !order.includes(source))
                    return false;
                const next = order.filter(item => item !== source);
                const index = next.indexOf(key) + Number(y > row.get_height() / 2);
                next.splice(index, 0, source);
                return settings.set_strv('panel-elements', next);
            });
            row.add_controller(drop);
            list.append(row);
        }
        const syncToggles = () => {
            const enabled = [...toggles.keys()].filter(key => settings.get_boolean(key));
            for (const [key, toggle] of toggles) {
                const last = enabled.length === 1 && enabled[0] === key;
                toggle.sensitive = !last && settings.is_writable(key);
                toggle.tooltip_text = last ? _('Keep at least one panel element enabled.') : null;
            }
        };
        syncToggles();
        return [
            settings.connect('changed::panel-elements', () => {
                order = getPanelOrder(settings);
                list.invalidate_sort();
            }),
            ...[...toggles.keys()].flatMap(key => [
                settings.connect(`changed::${key}`, syncToggles),
                settings.connect(`writable-changed::${key}`, syncToggles),
            ]),
        ];
    }

    _addVpnPage(window, settings, settingsSignals) {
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
        settingsSignals.push(
            this._addVpnTypes(page, window, settings),
            this._addConnectionRules(page, settings, connections, 'vpn-connections-blocklist',
                _('Blocked connections'), _('Never treat these connections as VPN. This list takes priority.')),
            this._addConnectionRules(page, settings, connections, 'vpn-connections-allowlist',
                _('Allowed connections'), _('Treat these active connections as VPN regardless of type.')),
        );
        window.add(page);
        return this._watchConnectionNames(connections);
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

    _addAboutPage(window) {
        const page = new Adw.PreferencesPage({
            name: 'about', title: _('About'), icon_name: 'help-about-symbolic',
        });
        const group = new Adw.PreferencesGroup({
            title: this.metadata.name,
            description: _('Hold Ctrl and drag to move the panel. Hold Ctrl and right-click the panel to open settings. Release Ctrl to let clicks pass through.'),
        });
        group.add(new Adw.ActionRow({title: _('License'), subtitle: 'GPL-2.0-or-later'}));
        const links = new Adw.PreferencesGroup();
        const repository = this.metadata.url;
        for (const [title, uri] of [
            [_('Source Code'), repository],
            [_('Report an Issue'), `${repository}/issues/new`],
        ]) {
            const row = new Adw.ButtonRow({title, end_icon_name: 'external-link-symbolic'});
            row.connect('activated', () => Gtk.show_uri(window, uri, Gdk.CURRENT_TIME));
            links.add(row);
        }
        page.add(group);
        page.add(links);
        window.add(page);
    }

    _showInfo(window, heading, body) {
        const dialog = new Adw.AlertDialog({heading, body});
        dialog.add_response('close', _('OK'));
        dialog.default_response = 'close';
        dialog.close_response = 'close';
        dialog.present(window);
    }

    _addControl(group, title, control) {
        const row = new Adw.ActionRow({title, activatable_widget: control});
        row.add_suffix(control);
        group.add(row);
    }

    _addNumber(group, settings, key, title, min, max) {
        const row = Adw.SpinRow.new_with_range(min, max, 1);
        row.title = title;
        settings.bind(key, row, 'value', Gio.SettingsBindFlags.DEFAULT);
        group.add(row);
    }

    _addColor(group, settings, key, title) {
        const color = new Gtk.ColorDialogButton({
            dialog: new Gtk.ColorDialog({title, with_alpha: false}),
            valign: Gtk.Align.CENTER,
        });
        const showColor = () => {
            const rgba = new Gdk.RGBA();
            if (!rgba.parse(settings.get_string(key)))
                rgba.parse(settings.get_default_value(key).get_string()[0]);
            color.rgba = rgba;
        };
        showColor();
        color.connect('notify::rgba', () => {
            const {red, green, blue} = color.rgba;
            const hex = '#' + [red, green, blue]
                .map(channel => Math.round(channel * 255).toString(16).padStart(2, '0'))
                .join('');
            if (hex !== settings.get_string(key))
                settings.set_string(key, hex);
        });
        this._addControl(group, title, color);
        return settings.connect(`changed::${key}`, showColor);
    }

    _addTransparency(group, settings, key, title) {
        const row = Adw.SpinRow.new_with_range(0, 100, 1);
        row.title = title;
        const showTransparency = () => {
            row.value = 100 - settings.get_int(key);
        };
        showTransparency();
        row.connect('notify::value', () => {
            const opacity = 100 - Math.round(row.value);
            if (opacity !== settings.get_int(key))
                settings.set_int(key, opacity);
        });
        group.add(row);
        return settings.connect(`changed::${key}`, showTransparency);
    }
}
