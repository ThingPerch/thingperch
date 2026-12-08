# point the kiosk launcher at a runtime override path inside the opt-overlay. drop key=value lines
# (KIOSK_URL=..., KIOSK_PROXY_SERVER=..., KIOSK_EXTRA=...) there to retarget without a rebuild.
do_install:append() {
    echo "KIOSK_ENV_OVERRIDE_FILE=/opt/thingperch/kiosk-env" >> ${D}${sysconfdir}/default/chromium-kiosk
    # the launcher hardcodes --cast-graphics-width=800 --cast-graphics-height=480 (landscape, weston rotate-270);
    # our weston output is native portrait, and the last occurrence of a switch wins.
    # the env file is sourced by sh (chromium-kiosk-launch) as well as read by systemd: the value MUST be quoted,
    # otherwise the shell takes "--cast-graphics-height=800" for a command (exit 127, restart loop).
    echo 'KIOSK_EXTRA="--cast-graphics-width=480 --cast-graphics-height=800"' >> ${D}${sysconfdir}/default/chromium-kiosk
}
