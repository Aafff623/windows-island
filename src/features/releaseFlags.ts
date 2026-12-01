import features from "../../release-features.json" with { type: "json" };

/** Shared with the native build; saved preferences survive temporary unavailability. */
export const MAIL_OTP_ENABLED: boolean = features.mailOtp;

/** External plugins and the built-in market are not part of this product any more. */
export const PLUGINS_ENABLED = false;
export const PLUGIN_MARKET_ENABLED = false;
export const PLUGIN_RUNTIME_ENABLED = false;
