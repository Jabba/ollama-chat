# node signaling-server.mjs
# serve . -l 3000

pkill electron
rm -rf node_modules/.cache
# npm start --no-sandbox
npx electron . \
  --no-sandbox \
  --disable-setuid-sandbox \
  --password-store=basic \
  --user-data-dir=/tmp/electron-test



