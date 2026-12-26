# Click-Through Mini Panel

A compact panel for GNOME Shell that keeps the clock, VPN status, keyboard layout, and battery level visible above your windows. Clicks pass through the panel while Ctrl is released. Hold Ctrl and drag to move it.

![Click-Through Mini Panel displaying the clock, VPN status, and keyboard layout above a text editor](screenshot.png)

## Requirements

- GNOME Shell 50 or 51
- NetworkManager and its GObject introspection bindings for VPN status and preferences

## Install from source

Run `make install` from the project directory. On Wayland, log out and back in, then enable **Click-Through Mini Panel** in the Extensions app.

Run `make package` to build a ZIP archive in `build/`.

## Preferences

Hold Ctrl and right-click the panel to open its settings. You can also open them in the Extensions app. Adjust the panel's colors, transparency, and font, or hide and reorder its indicators. In the **VPN** tab, choose which NetworkManager connection types and individual connections count as VPNs.

The **Battery** indicator appears last by default and hides when UPower reports no battery. Its icon is green at 50% or above, yellow at 25–49%, and red below 25%. A lightning bolt indicates charging. In the **Battery** tab you can adjust both thresholds and hide the percentage.

The optional **Country flag** is off by default. When enabled, the extension makes an HTTPS request to the selected country lookup service. That service sees the public IP address used for the request and returns a country code. Flags are loaded locally. If no flag is available, the panel shows the two-letter country code. You can turn this option off to stop those requests.

## Test locally

From a Wayland session, run `make run` to start a nested GNOME Shell session with the extension enabled. This requires GNOME Shell's development kit and the GLib and gettext build tools. To test the English interface, run:

```sh
make run-english
```

## License

Licensed under GPL-2.0-or-later. See [LICENSE](LICENSE).

The SVG flags come from [flag-icons 7.10.0](https://github.com/lipis/flag-icons) by Panayiotis Lipiridis and are distributed under the [MIT license](icons/flags/LICENSE).

Report bugs or request features in [GitHub Issues](https://github.com/dmitklgjob/click-through-mini-panel/issues).
