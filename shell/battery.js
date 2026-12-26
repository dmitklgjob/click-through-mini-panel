// Generated with AI for personal use.
// Do NOT upload to extensions.gnome.org (EGO) unless you understand JavaScript
// and can maintain this code.

import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import St from 'gi://St';
import UPower from 'gi://UPowerGlib';

import {gettext as _} from 'resource:///org/gnome/shell/extensions/extension.js';
import {loadInterfaceXML} from 'resource:///org/gnome/shell/misc/fileUtils.js';

const PowerDevice = Gio.DBusProxy.makeProxyWrapper(loadInterfaceXML('org.freedesktop.UPower.Device'));

export class BatteryIndicator {
    constructor(settings) {
        this._settings = settings;
        this.actor = new St.BoxLayout({style_class: 'transparent-mini-panel-battery', visible: false});
        this._icon = new St.Icon({y_align: Clutter.ActorAlign.CENTER});
        this._label = new St.Label({
            style_class: 'transparent-mini-panel-text',
            y_align: Clutter.ActorAlign.CENTER,
        });
        this.actor.add_child(this._icon);
        this.actor.add_child(this._label);
        this._settingsId = settings.connect('changed', (_settings, key) => {
            if (key === 'show-battery' || key.startsWith('battery-'))
                this._sync();
        });
        this._cancellable = new Gio.Cancellable();
        this._connectDevice(this._cancellable);
    }

    destroy() {
        this._cancellable.cancel();
        this._cancellable = null;
        this._settings.disconnect(this._settingsId);
        if (this._device)
            this._device.disconnect(this._deviceId);
        this._device = null;
        this._settings = null;
        this._icon = null;
        this._label = null;
        this.actor = null;
    }

    async _connectDevice(cancellable) {
        let device;
        try {
            device = await PowerDevice.newAsync(Gio.DBus.system, 'org.freedesktop.UPower',
                '/org/freedesktop/UPower/devices/DisplayDevice', cancellable);
        } catch (error) {
            if (!cancellable.is_cancelled())
                console.warn(`Cannot read battery status: ${error.message}`);
            return;
        }
        if (cancellable.is_cancelled())
            return;
        this._device = device;
        this._deviceId = device.connect('g-properties-changed', () => this._sync());
        this._sync();
    }

    _sync() {
        const device = this._device;
        const settings = this._settings;
        if (!settings.get_boolean('show-battery') || !device?.IsPresent ||
            device.Type !== UPower.DeviceKind.BATTERY || !Number.isFinite(device.Percentage)) {
            this.actor.hide();
            return;
        }

        const percent = Math.max(0, Math.min(100, Math.round(device.Percentage)));
        const charging = device.State === UPower.DeviceState.CHARGING;
        // Adwaita's charging icons stop at 90. The 100% charged icon has no lightning bolt.
        const level = Math.min(charging ? 90 : 100, Math.floor(percent / 10) * 10);
        this._icon.icon_name = `battery-level-${level}${charging ? '-charging' : ''}-symbolic`;
        this._icon.accessible_name = `${charging ? _('Charging') : _('Battery')} ${percent}%`;
        const green = settings.get_int('battery-green-from');
        const yellow = settings.get_int('battery-yellow-from');
        const color = percent >= green ? '#6ae252' : percent >= yellow ? '#ffda55' : '#ff6262';
        this._icon.set_style(`color: ${color}; -st-icon-style: symbolic;
            -success-color: ${color}; -warning-color: ${color}; -error-color: ${color};`);
        this._label.text = `${percent}%`;
        this._label.visible = settings.get_boolean('battery-show-percentage');
        this.actor.show();
    }
}
