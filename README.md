# Фикбук+

Неофициальный Android-клиент для [ficbook.net](https://ficbook.net) с тёмной темой Material 3.

## Что умеет

- Удобная читалка: настройки шрифта, размера, межстрочного интервала
- Два режима чтения — прокрутка и постраничный
- Навигация жестами между главами
- Запоминание позиции чтения по каждой главе
- Карточки произведений с обложкой, главами, комментариями, коллекциями
- Принудительная тёмная тема, убрана реклама и лишние элементы сайта
- Открытие ссылок ficbook из браузера и мессенджеров
- Автоматическая проверка обновлений при запуске

## Технически

Android-приложение на Kotlin + GeckoView (Firefox). Стили и логика читалки реализованы как MV2 WebExtension, которое инжектируется в страницы ficbook.net.

Читалка основана на userscript [Ficbook Material 3 Dark Reader](https://greasyfork.org/ru/scripts/598198-ficbook-material-3-dark-reader) от Qeeew.

## Требования

- Android 8.0+
- Архитектуры: arm64-v8a, armeabi-v7a

## Сборка

Без keystore.properties debug использует стандартную debug-подпись и отдельный applicationId com.ficbook.app.debug. Для подписанного release нужны storeFile, storePassword, keyAlias, keyPassword в локальном keystore.properties. Без полного набора release остаётся неподписанным. Секреты и ключи не коммитятся.

```bash
./gradlew assembleRelease
```


## Проверки без сборки Android

Нужен Node.js 22+. Установить зависимости: npm ci; браузеры: npx playwright install firefox chromium; запустить проверки: npm test.

В Windows Chromium-тесты используют Google Chrome из стандартной папки Program Files; на остальных платформах — Chromium Playwright. Для зависимостей вне репозитория FICBOOK_TEST_DEPS указывает путь к node_modules.

npm test не запускает Gradle, не создаёт APK, не выполняет установку или деплой. Kotlin проверяется только по синтаксису и условиям в исходниках. Android-потоки требуют отдельного теста на устройстве.

Verified App Links требуют assetlinks.json на ficbook.net. Пока открытие ссылок можно разрешить вручную в системных настройках приложения. Загрузка произведений отключена; комментарии открываются на сайте; picker поддерживает файлы, но не папки.
