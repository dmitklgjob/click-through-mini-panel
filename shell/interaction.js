// Generated with AI for personal use.
// Do NOT upload to extensions.gnome.org (EGO) unless you understand JavaScript
// and can maintain this code.

import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

const CTRL = Clutter.ModifierType.CONTROL_MASK;

export class PanelInteraction {
    constructor(panel, settings, openPreferences) {
        this._panel = panel;
        this._settings = settings;
        this._openPreferences = openPreferences;
        this._seat = global.stage.get_context().get_backend().get_default_seat();
        this._monitor = null;
        this._needsInitialPosition = true;
        this._mappedId = this._panel.connect('notify::mapped', panel =>
            this._setCompositingRequired(panel.mapped));
        this._allocationId = this._panel.connect('notify::allocation', () => this._queueFit());
        this._eventId = global.stage.connect('captured-event', (_actor, event) =>
            this._handleEvent(event));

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
    }

    destroy() {
        GLib.Source.remove(this._pointerSource);
        this._pointerSource = 0;
        this._finishDrag();
        if (this._positionSource) {
            GLib.Source.remove(this._positionSource);
            this._positionSource = 0;
        }
        global.stage.disconnect(this._eventId);
        Main.layoutManager.disconnect(this._monitorsChangedId);
        this._panel.disconnect(this._mappedId);
        this._panel.disconnect(this._allocationId);
        this._setPointerFocus(false);
        this._setCompositingRequired(false);
        this._openPreferences = null;
        this._seat = null;
        this._monitor = null;
        this._panel = null;
        this._settings = null;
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

    _queueFit() {
        if (this._positionSource)
            return;

        // Wait for the allocation before measuring the clock.
        this._positionSource = GLib.idle_add(GLib.PRIORITY_HIGH_IDLE, () => {
            this._positionSource = 0;
            const panel = this._panel;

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
                        saved ? x : monitor.x + (monitor.width - panel.width * scale) / 2,
                        saved ? y : monitor.y + Main.layoutManager.panelBox.height);
                }
            }
            return GLib.SOURCE_REMOVE;
        });
    }

    _fitToMonitor(monitor) {
        const panel = this._panel;
        const scale = Math.min(1, monitor.width / panel.width, monitor.height / panel.height);
        if (panel.scale_x !== scale)
            panel.set_scale(scale, scale);
        return scale;
    }

    _moveWithinMonitor(monitor, scale, x, y) {
        const panel = this._panel;
        const maxX = monitor.x + Math.max(0, monitor.width - Math.ceil(panel.width * scale));
        const maxY = monitor.y + Math.max(0, monitor.height - Math.ceil(panel.height * scale));
        const left = Math.max(monitor.x, Math.min(maxX, Math.round(x)));
        const top = Math.max(monitor.y, Math.min(maxY, Math.round(y)));
        if (left !== panel.x || top !== panel.y)
            panel.set_position(left, top);
    }

    _syncPointer() {
        if (!this._panel.mapped) {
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

        const panel = this._panel;
        const capture = ctrlHeld && (this._contains(x, y) || Boolean(this._drag));
        if (panel.reactive !== capture) {
            panel.reactive = capture;
            panel.queue_redraw();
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
        if (!drag)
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

        if (!(event.get_state() & CTRL) || !this._panel.mapped)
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
                this._openPreferences();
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
