export type IslandMode = "collapsed" | "expanded";

/** The pages built into the island. */
export type BuiltinPage = "todo" | "music" | "clipboard" | "shelf" | "qq" | "authenticator" | "agents" | "translation" | "battery" | "offWorkCountdown" | "history" | "performance";

/** A page an installed plugin brings, opened from its own button in the header. */
export type PluginPage = `plugin:${string}`;

/** Any page the expanded island can show; settings open as one unless they have their own window. */
export type IslandPage = BuiltinPage | PluginPage | "settings" | "file-search";

export type NativeGlassState = "active" | "css-fallback" | "disabled";
