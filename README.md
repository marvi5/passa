# Passa

Jedno miejsce na nawyki, trening, jedzenie, sen i plany. Apka webowa (PWA) na iPhone'a: dodaje się ją do ekranu początkowego, działa na pełnym ekranie i, poza funkcjami AI i bazą produktów, bez internetu.

## Na telefon

- **Apka natywna** (za darmo, przez AltStore): `ios/INSTRUKCJA.md`.
- **Wersja webowa:** otwórz w Safari adres z GitHub Pages i wybierz Udostępnij → **Do ekranu początkowego**. Bez okienka na ekranie blokady i powiadomień.

Obie aktualizują się same po każdej publikacji. Dane zostają w telefonie i są osobne dla każdej wersji. Przenosi się je plikiem: Progres → ustawienia → Zapisz kopię.

## Gemini

Trener, posiłki, etykiety i plan ze zrzutów domyślnie korzystają ze zwykłej aplikacji Gemini, ChatGPT albo Claude: Passa kopiuje pytanie, a z wklejonej odpowiedzi wprowadza zmiany. Bez klucza i bez limitów API. Można też włączyć API Gemini. Klucz z https://aistudio.google.com/apikey wkleja się w zakładce Trener. Zostaje w telefonie i nie trafia do kopii zapasowej. Do Google idą wtedy zdjęcia, wpisy i dane potrzebne trenerowi. Nie wpisuj klucza do kodu.

## Zasady

- **Passa:** codzienny nawyk jest zaliczony, gdy odhaczone są wszystkie pory dnia. „Raz na X dni” liczy się od ostatniego razu. Dzień kończy się o 3:00 w nocy.
- **Siatka treningów:** zielony = był, czerwony = opuszczony, niebieski = ważny powód (choroba, wyjazd, np. pogrzeb), szary = zaplanowany, prawie czarny = nic nie było w planie. Niebieski nie zrywa passy. „Nie idę na trening” liczy się jako opuszczony. Czerwone liczą się od dnia startu nawyku Trening.
- **Ciężar:** najpierw rosną powtórzenia do górnej granicy, a gdy wszystkie serie ją osiągną, rośnie ciężar. Po nocce lub śnie krótszym niż 5,5 h apka proponuje 10% mniej.
- **Kalorie:** wzór Mifflina-St Jeora × tryb życia ± cel + ruch z danego dnia. Apka nie ustawi celu poniżej bezpiecznej granicy, a poniżej 18 lat nie ustawi redukcji. To szacunki, a nie porada medyczna.
- **Ekran blokady:** apka webowa nie ma własnego okienka na ekranie blokady, więc przerwa jest „utworem” w odtwarzaczu, a przycisk „następny” to „zrobione”.

## Praca nad kodem

Wymaga tylko Node.js, bez instalowania paczek.

- `npm start` – podgląd pod http://localhost:5173
- http://localhost:5173/telefon – Passa w ramce iPhone'a: ekran blokady, dzwonek, powiadomienia i uwagi do wyglądu (zapisują się w `prywatne/uwagi.json`)
- `npm test` – testy logiki

- `npm run build` – gotowa wersja w `dist/` z numerem i sumami kontrolnymi

Wysłanie zmian w `app/` na GitHuba publikuje nowe ekrany (`.github/workflows/strona.yml`), a zmian w `ios/` buduje nową apkę (`iphone.yml`). Folder `prywatne/` nie jest wysyłany.

| Plik w `app/js` | Rola |
|---|---|
| `logic.js`, `packs.js` | passy, pominięcia, zestawy, popędzanie |
| `training.js`, `nutrition.js`, `day.js` | trening, makro, sen i zmiany dnia |
| `barcode.js`, `scan.js` | czytnik kodów kreskowych i aparat |
| `ai.js`, `coach.js` | połączenie z Gemini i to, co trener wie i może zmienić |
| `lock.js` | licznik na ekranie blokady |
| `store.js` | zapis w telefonie, kopia, wczytywanie danych z pliku |
| `*-view.js`, `screens.js`, `forms.js`, `app.js` | ekrany i obsługa kliknięć |
