<p align="center">
  <a href="README.md"><img src="https://img.shields.io/badge/Language-🇬🇧%20English-334155?style=for-the-badge" alt="English"></a>
  <a href="README.ru.md"><img src="https://img.shields.io/badge/Язык-🇷🇺%20Русский-10b981?style=for-the-badge" alt="Русский"></a>
</p>

# GitHub Radar (`bb-plugin-github-radar`)

**Настраиваемый радар свежих open-source проектов на GitHub с обучением вкусу для [BB](https://getbb.app).**

Находите интересные бесплатные проекты и ранние релизы **до того, как они наберут тысячи звёзд** — по вашим собственным правилам отбора.

![GitHub Radar — Лента находок](screenshots/radar-grid.jpg)

## Возможности

- **Гибкие правила отбора (вкладка `⚙️ Настройки`):** диапазон звёзд (`minStars`–`maxStars`), минимум форков, свежесть (`days`), количество карточек, сортировка (*Вкус + свежесть*, *Обновление*, *Звёзды*, *Форки*), фильтр *«только с релизами»*, приоритетные теги и минус-слова.
- **Обучение вашему вкусу:** кнопки **Избранное / В контент**, **Механика / Форк** и **Мимо** формируют локальный профиль (`~/.bb/github-radar/taste.json`) и поднимают интересные темы выше.
- **Отслеживаемые аккаунты GitHub (`👤 Свои`):** следите за новыми репозиториями, форками и релизами своих аккаунтов и любимых разработчиков в отдельной вкладке.
- **Разбор с AI в 1 клик (`💬 В чат`):** мгновенно создаёт новый тред BB с карточкой репозитория для анализа механик и идей.
- **Публикация в Telegram:** пересылка через Telegram Share или автопостинг в ваш канал в 1 клик в связке с [`bb-plugin-blind-vault`](https://github.com/TuriaArt/bb-plugin-blind-vault) без засвета токена бота.
- **Двуязычный интерфейс (RU / EN)** · Панель в меню BB + виджет Bento + CLI (`bb github-radar`).

## Скриншоты

| Настройки и правила отбора | Отслеживаемые аккаунты |
|---|---|
| ![Настройки](screenshots/radar-settings.jpg) | ![Отслеживаемые аккаунты](screenshots/radar-watched.jpg) |

## Установка

```bash
bb plugin install git:https://github.com/TuriaArt/bb-plugin-github-radar.git
```

## Лицензия

MIT © 2026 [TuriaArt](https://github.com/TuriaArt)
