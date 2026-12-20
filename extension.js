// Generated with AI for personal use.
// Do NOT upload to extensions.gnome.org (EGO) unless you understand JavaScript
// and can maintain this code.

import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {Panel} from './shell/panel.js';

export default class TransparentMiniPanel extends Extension {
    enable() {
        this._panel = new Panel(this.getSettings(), () => this.openPreferences());
        const actor = this._panel.actor;
        // Shell can destroy the chrome directly during logout.
        actor.connect('destroy', () => {
            this._panel.destroy();
            this._panel = null;
        });
        Main.layoutManager.addTopChrome(actor);
    }

    disable() {
        if (this._panel)
            this._panel.actor.destroy();
    }
}
