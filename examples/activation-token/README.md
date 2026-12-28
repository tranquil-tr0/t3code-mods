# TEMPORARY: delete this mod once T3 Code passes activation tokens itself

Upstream issue: https://github.com/pingdotgg/t3code/issues/64696
Fix in progress: https://github.com/pingdotgg/t3code/pull/64978

T3 Code launches apps ("Open in", links in the browser) without an `XDG_ACTIVATION_TOKEN`. On Wayland,
apps that rely on being given one (Winc, Dolphin) then can't bring an existing window to the front.
This mod gets a token from the compositor and adds it to T3's launches.

**To check whether T3 has fixed it:** turn this mod off (**View > Manage Mods…**), fully
restart T3, open a project in Winc, switch to another workspace, then use "Open in" again. If you're taken
to the Winc window, delete this folder.

**Limits:**
- The token has no real click behind it, so niri only accepts it with `honor-xdg-activation-with-invalid-serial`
  in its `debug` config. A fix inside T3 could use the real click.
- It covers launches made by T3's server, so not `open-in-winc`'s remote projects.
