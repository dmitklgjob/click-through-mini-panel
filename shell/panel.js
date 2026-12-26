// Generated with AI for personal use.
// Do NOT upload to extensions.gnome.org (EGO) unless you understand JavaScript
// and can maintain this code.

import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import GnomeDesktop from 'gi://GnomeDesktop';
import St from 'gi://St';
import {getInputSourceManager} from 'resource:///org/gnome/shell/ui/status/keyboard.js';
import {getPanelOrder} from '../panelElements.js';

import {BatteryIndicator} from './battery.js';
import {PanelInteraction} from './interaction.js';
import {VpnIndicator} from './vpn.js';

function rgbChannels(hex, fallback) {
    if (!/^#[\da-f]{6}$/i.test(hex))
        hex = fallback;
    return hex.slice(1).match(/../g).map(channel => parseInt(channel, 16));
}

export class Panel {
    constructor(settings, openPreferences) {
        this._settings = settings;
        this._battery = new BatteryIndicator(settings);
        this._vpn = new VpnIndicator(settings);
        this._clock = new GnomeDesktop.WallClock({time_only: true, force_seconds: true});
        this.actor = new St.BoxLayout({style_class: 'transparent-mini-panel'});
        this._clockLabel = new St.Label({style_class: 'transparent-mini-panel-text'});
        this._clockLabel.y_align = Clutter.ActorAlign.CENTER;
        this._layoutLabel = new St.Label({
            style_class: 'transparent-mini-panel-text',
            y_align: Clutter.ActorAlign.CENTER,
            visible: false,
        });
        this._elements = {
            'show-clock': this._clockLabel,
            'show-vpn': this._vpn.actor,
            'show-layout': this._layoutLabel,
            'show-battery': this._battery.actor,
        };
        for (const actor of Object.values(this._elements))
            this.actor.add_child(actor);
        for (const actor of [this._vpn.actor, this._layoutLabel, this._battery.actor])
            actor.connectObject('notify::visible', () => this._syncPanelVisibility(), this.actor);
        this._syncPanelOrder();
        this._inputSources = getInputSourceManager();
        this._inputSources.connectObject(
            'current-source-changed', () => this._syncLayout(),
            'keymap-changed', () => this._syncLayout(), this.actor);
        this._syncLayout();
        this._syncPanelVisibility();
        this._updateTime();
        this._clockId = this._clock.connect('notify::clock', () => this._updateTime());
        this._interaction = new PanelInteraction(this.actor, settings, openPreferences);
        this._applyAppearance();
        this._settingsId = settings.connect('changed', (_settings, key) => {
            if (key === 'show-clock')
                this._syncPanelVisibility();
            else if (key === 'show-layout')
                this._syncLayout();
            else if (key === 'panel-elements')
                this._syncPanelOrder();
            else if (['font-family', 'font-size', 'background-color', 'background-opacity', 'text-color'].includes(key))
                this._applyAppearance();
        });
    }

    destroy() {
        this._interaction.destroy();
        this._interaction = null;
        this._settings.disconnect(this._settingsId);
        this._clock.disconnect(this._clockId);
        this._inputSources.disconnectObject(this.actor);
        this._battery.destroy();
        this._battery = null;
        this._vpn.destroy();
        this._vpn = null;
        this._clock = null;
        this._inputSources = null;
        this._settings = null;
        this._elements = null;
        this._layoutLabel = null;
        this._clockLabel = null;
        this.actor = null;
    }

    _updateTime() {
        this._clockLabel.text = GLib.DateTime.new_now_local().format('%H:%M:%S');
    }

    _syncLayout() {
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
            this.actor.set_child_at_index(this._elements[key], index));
    }

    _syncPanelVisibility() {
        this._clockLabel.visible = this._settings.get_boolean('show-clock') ||
            (!this._vpn.actor.visible && !this._layoutLabel.visible && !this._battery.actor.visible);
    }

    _applyAppearance() {
        const settings = this._settings;
        const font = settings.get_string('font-family').replace(/[\\"\n\r\f]/g, '\\$&');
        const size = settings.get_int('font-size');
        const backgroundRgb = rgbChannels(settings.get_string('background-color'), '#813d9c');
        const textRgb = rgbChannels(settings.get_string('text-color'), '#ffffff');
        const backgroundOpacity = settings.get_int('background-opacity') / 100;
        this.actor.set_style(`background-color: rgba(${backgroundRgb.join(', ')}, ${backgroundOpacity});`);
        const textStyle = `
            font-family: "${font}";
            font-size: ${size}pt;
            color: rgb(${textRgb.join(', ')});
            text-shadow: none;
        `;
        this._clockLabel.set_style(textStyle);
        this._layoutLabel.set_style(textStyle);
        this._battery.actor.set_style(textStyle);
    }

}
