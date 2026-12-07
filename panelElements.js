export function getPanelOrder(settings) {
    const defaults = settings.get_default_value('panel-elements').deepUnpack();
    const saved = settings.get_strv('panel-elements')
        .map(key => key === 'show-vpn-status' || key === 'show-country-flag' ? 'show-vpn' : key)
        .filter(key => defaults.includes(key));
    return [...new Set([...saved, ...defaults])];
}
