// Generated with AI for personal use.
// Do NOT upload to extensions.gnome.org (EGO) unless you understand JavaScript
// and can maintain this code.

import Adw from 'gi://Adw';
import Gdk from 'gi://Gdk?version=4.0';
import Gio from 'gi://Gio';
import GObject from 'gi://GObject';
import Gtk from 'gi://Gtk?version=4.0';
import Pango from 'gi://Pango';

import {ExtensionPreferences, gettext as _} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

import {VpnPreferences} from './prefs/vpn.js';
import {getPanelOrder} from './panelElements.js';

export default class TransparentMiniPanelPreferences extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        const settings = this.getSettings();
        const settingsSignals = this._addGeneralPage(window, settings);
        const vpn = new VpnPreferences(window, settings);
        settingsSignals.push(...this._addBatteryPage(window, settings));
        this._addAboutPage(window);
        window.connect('close-request', () => {
            vpn.destroy();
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
            'show-battery': _('Battery'),
        };
        let order = getPanelOrder(settings);
        const keys = new Map();
        const toggles = new Map();
        list.set_sort_func((left, right) => order.indexOf(keys.get(left)) - order.indexOf(keys.get(right)));

        for (const key of order) {
            const toggle = new Gtk.Switch({valign: Gtk.Align.CENTER});
            const row = new Adw.ActionRow({title: titles[key], activatable_widget: toggle});
            if (key === 'show-vpn' || key === 'show-battery') {
                const target = key === 'show-vpn' ? 'vpn' : 'battery';
                const preferences = new Gtk.Button({
                    icon_name: 'emblem-system-symbolic',
                    tooltip_text: target === 'vpn' ? _('VPN settings') : _('Battery settings'),
                    valign: Gtk.Align.CENTER,
                });
                preferences.connect('clicked', () => { window.visible_page_name = target; });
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

    _addBatteryPage(window, settings) {
        const page = new Adw.PreferencesPage({
            name: 'battery', title: _('Battery'), icon_name: 'battery-symbolic',
        });
        const display = new Adw.PreferencesGroup();
        const percentage = new Adw.SwitchRow({title: _('Show battery percentage')});
        settings.bind('battery-show-percentage', percentage, 'active', Gio.SettingsBindFlags.DEFAULT);
        display.add(percentage);
        page.add(display);

        const colors = new Adw.PreferencesGroup({
            title: _('Battery icon colors'),
            description: _('Below the yellow threshold, the icon turns red. A lightning bolt indicates charging.'),
        });
        const green = Adw.SpinRow.new_with_range(2, 100, 1);
        const yellow = Adw.SpinRow.new_with_range(1, 99, 1);
        green.title = _('Green from (%)');
        yellow.title = _('Yellow from (%)');
        colors.add(green);
        colors.add(yellow);
        page.add(colors);
        window.add(page);

        const sync = () => {
            const high = settings.get_int('battery-green-from');
            const low = Math.min(settings.get_int('battery-yellow-from'), high - 1);
            green.adjustment.configure(high, low + 1, 100, 1, 10, 0);
            yellow.adjustment.configure(low, 1, high - 1, 1, 10, 0);
        };
        sync();
        green.connect('notify::value', () => settings.set_int('battery-green-from', Math.round(green.value)));
        yellow.connect('notify::value', () => settings.set_int('battery-yellow-from', Math.round(yellow.value)));
        return [
            settings.connect('changed::battery-green-from', sync),
            settings.connect('changed::battery-yellow-from', sync),
        ];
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
