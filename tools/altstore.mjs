// Opis apki dla AltStore. Dzięki niemu AltStore sam widzi, że jest nowa wersja.
// Użycie: node tools/altstore.mjs <właściciel/repo> <wersja> <numer> <plik.ipa> <tag> > altstore.json
import { statSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const CAMERA = 'Do zdjęć posiłków i skanowania kodów kreskowych.';
export const HEALTH = 'Do kroków i snu na ekranie Dziś.';

export function source({ repo, version, build, size, tag, date }) {
  const [owner, name] = repo.split('/');
  const site = `https://${owner}.github.io/${name}`;
  const icon = `https://raw.githubusercontent.com/${repo}/main/app/icons/icon-512.png`;
  return {
    name: 'Passa',
    iconURL: icon,
    website: site,
    tintColor: '#0A8055',
    apps: [{
      name: 'Passa',
      bundleIdentifier: 'pl.passa.app',
      developerName: owner,
      localizedDescription: 'Nawyki, trening, jedzenie i sen w jednym miejscu.',
      iconURL: icon,
      tintColor: '#0A8055',
      category: 'lifestyle',
      versions: [{
        version, buildVersion: build, date,
        localizedDescription: 'Nowa wersja apki.',
        downloadURL: `https://github.com/${repo}/releases/download/${tag}/Passa.ipa`,
        size, minOSVersion: '17.0',
      }],
      // AltStore porównuje to z plikiem .ipa i odmawia instalacji, gdy coś się nie zgadza.
      appPermissions: { entitlements: [], privacy: { NSCameraUsageDescription: CAMERA, NSHealthShareUsageDescription: HEALTH } },
    }],
    news: [],
  };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [repo, version, build, ipa, tag] = process.argv.slice(2);
  console.log(JSON.stringify(source({ repo, version, build, tag, size: statSync(ipa).size, date: new Date().toISOString() }), null, 2));
}
