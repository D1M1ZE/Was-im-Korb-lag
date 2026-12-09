#!/usr/bin/env bash
# Baut die Android-Hülle (APK) ohne Gradle, nur mit den Werkzeugen aus Ubuntu:
#   apt-get install android-sdk-platform-23 aapt apksigner zipalign dalvik-exchange
#
# Signieren: Schlüssel in $KORB_KEYSTORE (Passwort in $KORB_KS_PASS). Updates der APK
# lassen sich nur mit demselben Schlüssel über die alte Version installieren.
# Fehlt der Schlüssel, wird ein neuer angelegt.
set -euo pipefail
cd "$(dirname "$0")"

SDK=/usr/lib/android-sdk
JAR=$SDK/platforms/android-23/android.jar
KS=${KORB_KEYSTORE:?KORB_KEYSTORE fehlt (Pfad zum Schlüssel)}
PASS=${KORB_KS_PASS:?KORB_KS_PASS fehlt}
OUT=build
rm -rf "$OUT"; mkdir -p "$OUT/classes" "$OUT/gen"

if [ ! -f "$KS" ]; then
  keytool -genkeypair -keystore "$KS" -storepass "$PASS" -keypass "$PASS" -alias korb \
    -keyalg RSA -keysize 4096 -validity 36500 -dname "CN=Was im Korb lag" >/dev/null
  echo "Neuer Schlüssel: $KS – gut aufheben!"
fi

aapt2 compile --dir res -o "$OUT/res.zip"
aapt2 link -I "$JAR" --manifest AndroidManifest.xml -o "$OUT/base.apk" \
  --java "$OUT/gen" "$OUT/res.zip"
javac --release 8 -nowarn -Xlint:-options -cp "$JAR" -d "$OUT/classes" \
  $(find src "$OUT/gen" -name '*.java')
dalvik-exchange --dex --min-sdk-version=24 --output="$OUT/classes.dex" "$OUT/classes"
(cd "$OUT" && cp base.apk unsigned.apk && zip -q -j unsigned.apk classes.dex)
zipalign -f 4 "$OUT/unsigned.apk" "$OUT/aligned.apk"
apksigner sign --ks "$KS" --ks-pass "pass:$PASS" --ks-key-alias korb \
  --out "$OUT/korb.apk" "$OUT/aligned.apk"
apksigner verify "$OUT/korb.apk"
cp "$OUT/korb.apk" ../download/korb.apk
echo "Fertig: $(pwd)/$OUT/korb.apk (kopiert nach download/korb.apk)"
