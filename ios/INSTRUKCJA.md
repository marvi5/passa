# Passa na iPhone'a, za darmo

Potrzebne: iPhone z iOS 17.4 lub nowszym, kabel na pierwszy raz i komputer z Windowsem.

Jeśli komputer ma tylko zwykłe, prostokątne USB-A, do kabla z końcówką USB-C potrzebna jest przejściówka **USB-A (wtyk) na USB-C (gniazdo) z przesyłem danych** albo kabel USB-A z końcówką pasującą do iPhone'a.

## 1. GitHub: tu powstaje apka

1. Na https://github.com/new wpisz nazwę `passa`, wybierz **Public** i kliknij **Create repository**. Prywatny projekt nie może za darmo wystawiać aktualizacji.
2. Po wysłaniu plików wejdź w **Settings → Pages** i w polu **Source** wybierz **GitHub Actions**. To jednorazowe.

Plan treningowy, historia i cele nie są częścią projektu. Leżą w folderze `prywatne/`, którego git nie wysyła.

## 2. AltStore: on wgrywa apkę

iTunes i AltServer muszą być zainstalowane na komputerze.

1. Znajdź AltServer w menu Start, kliknij prawym → **Uruchom jako administrator**. Zezwól na sieci prywatne. Ikona pojawi się przy zegarze.
2. Podłącz iPhone'a, odblokuj go i stuknij **Zaufaj**.
3. W iTunes zaloguj się Apple ID i przy telefonie włącz synchronizację przez **Wi-Fi**.
4. Kliknij ikonę AltServera → **Install AltStore** → Twój iPhone. Wpisz Apple ID i hasło. AltStore podaje, że trafiają tylko do Apple, ale bezpieczniej założyć do tego osobne Apple ID.
5. Na telefonie: Ustawienia → Ogólne → VPN i zarządzanie urządzeniem → Twój Apple ID → **Zaufaj**.
6. Ustawienia → Prywatność i ochrona → **Tryb dewelopera** → włącz. Telefon uruchomi się ponownie.

Gdy logowanie nie działa, pomoc AltStore radzi odinstalować iTunes ze sklepu i zainstalować iTunes oraz iCloud ze strony Apple: https://faq.altstore.io.

## 3. Wgranie Passy

1. Na iPhonie otwórz w Safari ten adres, wstawiając swoją nazwę z GitHuba: `altstore://source?url=https://github.com/NAZWA/passa/releases/latest/download/altstore.json`. AltStore zapyta, czy dodać źródło.
2. W AltStore znajdź **Passa** i stuknij **FREE**. Komputer z AltServerem musi być włączony i w tej samej sieci.
3. Jeśli AltStore zapyta o rozszerzenia (App Extensions), **zostaw je**. To okienko na ekranie blokady.

Gdyby źródło nie działało: pobierz `Passa.ipa` z zakładki **Releases** na GitHubie i w AltStore wybierz **My Apps → +**.

## 4. Jak przychodzą aktualizacje

- **Ekrany, plan, trener, poprawki:** apka pobiera je sama i włącza przy następnym otwarciu. Sprawdza, czy pliki są całe, a gdy nowa wersja nie ruszy, wraca do poprzedniej.
- **Okienko na ekranie blokady i powiadomienia:** to część natywna, więc AltStore pokaże aktualizację, a Ty stukasz **Update**.
- **Co 7 dni** apkę z darmowego konta trzeba odświeżyć. AltStore próbuje robić to sam, gdy AltServer działa na komputerze w tej samej sieci. Ręcznie: **My Apps → Refresh All**.

## 5. Twoje dane na telefonie

Wyślij sobie plik `prywatne/passa-moje-dane.json` (np. mailem do siebie), zapisz go w Plikach, a potem w Passie: Progres → ustawienia → **Wczytaj z pliku**. Dołoży plan, historię i cele, a odhaczone nawyki zostaną.
