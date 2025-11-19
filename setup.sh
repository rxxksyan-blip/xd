#!/bin/bash

echo "🚀 Установка зависимостей для Telegram бота..."

# Обновляем пакеты
apt-get update

# Устанавливаем системные зависимости для better-sqlite3
apt-get install -y \
    python3 \
    make \
    g++ \
    pkg-config

# Устанавливаем Node.js зависимости
npm install

echo "✅ Все зависимости установлены!"
echo "🎮 Запускаем бота: npm start"
