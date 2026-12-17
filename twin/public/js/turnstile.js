// Bot check. In fake mode (local development only) the token is "test-pass" and nothing is loaded.
// In managed mode the Cloudflare Turnstile script is loaded and its widget gives the token; a token works once, so it is reset after each send.
import { $ } from "./dom.js";
const SCRIPT = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";

export function createTurnstile() {
  let token = null, widget = null, mode = "managed", failed = false;
  const box = $("turnstile-box"); // not id "turnstile": an element with that id is also window.turnstile and hides Cloudflare's script from the loader check below

  function loadScript() {
    return new Promise((resolve, reject) => {
      if (typeof window.turnstile?.render === "function") return resolve();
      const s = document.createElement("script");
      s.src = SCRIPT; s.async = true; s.defer = true;
      s.onload = () => resolve(); s.onerror = () => reject(new Error("turnstile script failed"));
      document.head.append(s);
    });
  }
  return {
    async init(config) {
      mode = config?.turnstile_mode === "fake" ? "fake" : "managed";
      if (mode === "fake") { token = "test-pass"; return; }
      box.hidden = false;
      try {
        await loadScript();
        widget = window.turnstile.render(box, {
          sitekey: config.turnstile_site_key, theme: "auto",
          callback: (t) => { token = t; failed = false; },
          "expired-callback": () => { token = null; },
          "error-callback": () => { token = null; failed = true; },
        });
      } catch { failed = true; }
    },
    /** The token to send, or null when the check has not finished (the form then asks the visitor to wait). */
    token() { return token; },
    failed: () => failed,
    reset() { if (mode === "fake") return; token = null; if (widget !== null && typeof window.turnstile?.reset === "function") window.turnstile.reset(widget); },
  };
}
