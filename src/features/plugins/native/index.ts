import type { NativePluginId } from "./catalog.ts";

export { NATIVE_PLUGIN_IDS, isNativePluginId, type NativePluginId, type NativePluginKind } from "./catalog.ts";
export { useNativePlugins } from "./useNativePlugins.ts";

// Compatibility for regression fixtures written before the market was removed.
// Installing a built-in feature is a no-op now; the feature set is fixed.
export const NATIVE_PLUGINS_KEY = "fly-island-native-plugins";
export const DISABLED_NATIVE_PLUGINS_KEY = "fly-island-native-plugins-disabled";
export function setNativePluginInstalled(_id: NativePluginId, _installed: boolean) {}
export function setNativePluginEnabled(_id: NativePluginId, _enabled: boolean) {}
