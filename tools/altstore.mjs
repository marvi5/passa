// Opis apki dla AltStore. Dzięki niemu AltStore sam widzi, że jest nowa wersja.
// Użycie: node tools/altstore.mjs <właściciel/repo> <wersja> <numer> <plik.ipa> <tag> > altstore.json
import { statSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const CAMERA = 'Do zdjęć posiłków i skanowania kodów kreskowych.';

export function source({ repo, version, build, size, tag, date }) {
  const [owner, name] = repo.split('/');
  const site = `https://${owner}.github.io/${name}`;
  return {
    name: 'Passa',
    iconURL: `${site}/icons/icon-512.png`,
    website: site,
    tintColor: '#0A8055',
    apps: [{
      name: 'Passa',
      bundleIdentifier: 'pl.passa.app',
      developerName: owner,
      localizedDescription: 'Nawyki, trening, jedzenie i sen w jednym miejscu.',
      iconURL: `${site}/icons/icon-512.png`,
      tintColor: '#0A8055',
      category: 'lifestyle',
      versions: [{
        version, buildVersion: build, date,
        localizedDescription: 'Nowa wersja apki.',
        downloadURL: `https://github.com/${repo}/releases/download/${tag}/Passa.ipa`,
        size, minOSVersion: '17.0',
      }],
      // AltStore porównuje to z plikiem .ipa i odmawia instalacji, gdy coś się nie zgadza.
      appPermissions: { entitlements: [], privacy: { NSCameraUsageDescription: CAMERA } },
    }],
    news: [],
  };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [repo, version, build, ipa, tag] = process.argv.slice(2);
  console.log(JSON.stringify(source({ repo, version, build, tag, size: statSync(ipa).size, date: new Date().toISOString() }), null, 2));
}
