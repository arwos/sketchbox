# QA F06 — Кроссплатформенная сборка и выпуск

## Планируемые проверки артефактов

- Полный Go/Vite build с embedded UI и migrations на Linux, macOS и Windows.
- Проверить native run каждой сборки, loopback binding, data directory и отсутствие runtime-зависимости от Node.
- Собрать .deb через deb-builder, перечислить payload и подтвердить наличие binary/assets/migrations/safe config и отсутствие секретов.
- Собрать Podman image, проверить конфигурацию Compose и payload образа.

## Планируемые runtime-проверки

- Запустить Podman Compose в disposable-среде, создать страницу и подтвердить сохранение после перезапуска контейнера.
- Установить .deb в disposable Linux-среде и запустить приложение; не выводить runtime acceptance только из сборки пакета.

## Команды и результаты

Команды будут добавлены после реализации F06. На этапе планирования сборки и runtime-проверки не выполнялись.
