const TelegramBot = require('node-telegram-bot-api');
const Database = require('better-sqlite3');
const path = require('path');
const fs = require("fs")

// ============================================
// КОНФИГУРАЦИЯ
// ============================================

const configuration_file = JSON.parse(fs.readFileSync('config.json', 'utf8'));

const CONFIG = {
    BOT_TOKEN: configuration_file.BOT_TOKEN,
    MINI_APP_URL: configuration_file.MINI_APP_URL, // URL вашей формы
    TARGET_THREAD_ID: configuration_file.THREAD_ID, // ID thread/topic в группе (null = работает в любом thread)
    TARGET_CHAT_ID: configuration_file.CHAT_ID, // ID группы/супергруппы
    ADMIN_IDS: configuration_file.ADMIN_IDS, // Telegram ID администраторов
    CONFIRM_COMMAND: configuration_file.CONFIRM_COMMAND, // Команда для регистрации
    DB_PATH: './ml_players.db',
    ADMIN_SETUP: configuration_file.SECRET_COMMAND
};

// ============================================
// ИНИЦИАЛИЗАЦИЯ
// ============================================

const bot = new TelegramBot(CONFIG.BOT_TOKEN, { polling: true });
const db = new Database(CONFIG.DB_PATH);

let handler = []

// Создание таблицы
db.exec(`
    CREATE TABLE IF NOT EXISTS players (
        user_id INTEGER PRIMARY KEY,
        username TEXT,
        first_name TEXT,
        last_name TEXT,
        nickname TEXT NOT NULL,
        winrate_season REAL NOT NULL,
        winrate_total REAL NOT NULL,
        current_rank TEXT NOT NULL,
        current_stars INTEGER,
        max_rank TEXT NOT NULL,
        max_stars INTEGER,
        lanes TEXT NOT NULL,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
`);

console.log('✅ Mobile Legends Bot запущен!');

// ============================================
// ВСПОМОГАТЕЛЬНЫЕ ФУНКЦИИ
// ============================================

// Проверка, является ли пользователь администратором
function isAdmin(userId) {
    return CONFIG.ADMIN_IDS.includes(userId);
}

// Проверка, находится ли чат в разрешенной thread
// ЗАМЕНИТЬ текущую функцию isAllowedThread на эту:
function isAllowedThread(msg) {
    const chatId = msg.chat.id;
    const threadId = msg.message_thread_id;

    // Разрешаем все ЛС (любым пользователям, не только админам)
    if (msg.chat.type === 'private') {
        return true;
    }

    // Если это разрешенный чат
    if (chatId === CONFIG.TARGET_CHAT_ID) {
        // Если указан конкретный thread
        if (CONFIG.TARGET_THREAD_ID !== null) {
            return threadId === CONFIG.TARGET_THREAD_ID;
        }
        return true;
    }

    return false;
}

// Получение названия ранга по-русски
function getRankName(rank, stars = null) {
    const ranks = {
        'warrior_3': 'Воин III',
        'warrior_2': 'Воин II',
        'warrior_1': 'Воин I',
        'elite_3': 'Элита III',
        'elite_2': 'Элита II',
        'elite_1': 'Элита I',
        'master_4': 'Мастер IV',
        'master_3': 'Мастер III',
        'master_2': 'Мастер II',
        'master_1': 'Мастер I',
        'grandmaster_4': 'Грандмастер IV',
        'grandmaster_3': 'Грандмастер III',
        'grandmaster_2': 'Грандмастер II',
        'grandmaster_1': 'Грандмастер I',
        'epic_4': 'Эпик IV',
        'epic_3': 'Эпик III',
        'epic_2': 'Эпик II',
        'epic_1': 'Эпик I',
        'legend_5': 'Легенда V',
        'legend_4': 'Легенда IV',
        'legend_3': 'Легенда III',
        'legend_2': 'Легенда II',
        'legend_1': 'Легенда I',
        'mythic': 'Мифик',
        'mythic_honor': 'Мифическая честь',
        'mythic_glory': 'Мифическая слава',
        'mythic_immortal': 'Мифический бессмертный'
    };

    const rankName = ranks[rank] || rank;
    return stars ? `${rankName} (${stars}⭐)` : rankName;
}

// Получение названий ролей
function getLaneNames(lanesJson) {
    const lanes = JSON.parse(lanesJson);
    const laneNames = {
        'mid': 'МИД',
        'jungle': 'ЛЕС',
        'roam': 'РОУМ',
        'gold': 'ГОЛД',
        'exp': 'ЭКСПА'
    };
    return lanes.map(lane => laneNames[lane] || lane).join(', ');
}

// Получение числового значения ранга для сортировки
function getRankValue(rank, stars = 0) {
    const rankValues = {
        'warrior_3': 1, 'warrior_2': 2, 'warrior_1': 3,
        'elite_3': 4, 'elite_2': 5, 'elite_1': 6,
        'master_4': 7, 'master_3': 8, 'master_2': 9, 'master_1': 10,
        'grandmaster_4': 11, 'grandmaster_3': 12, 'grandmaster_2': 13, 'grandmaster_1': 14,
        'epic_4': 15, 'epic_3': 16, 'epic_2': 17, 'epic_1': 18,
        'legend_5': 19, 'legend_4': 20, 'legend_3': 21, 'legend_2': 22, 'legend_1': 23,
        'mythic': 24, 'mythic_honor': 25, 'mythic_glory': 26, 'mythic_immortal': 27
    };

    const baseValue = rankValues[rank] || 0;
    return baseValue * 10000 + (stars || 0);
}

// Форматирование даты
function formatDate(dateString) {
    const date = new Date(dateString);
    const day = String(date.getDate()).padStart(2, '0');
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const year = date.getFullYear();
    const hours = String(date.getHours()).padStart(2, '0');
    const minutes = String(date.getMinutes()).padStart(2, '0');
    return `${day}.${month}.${year} ${hours}:${minutes}`;
}

// Извлечение username из упоминания
function extractUsername(text) {
    const match = text.match(/@(\w+)/);
    return match ? match[1] : null;
}

// ============================================
// ОБРАБОТЧИКИ КОМАНД
// ============================================

// Команда /start
bot.onText(/\/start/, (msg) => {
    if (!isAllowedThread(msg)) return;

    const chatType = msg.chat.type;
    const firstName = msg.from.first_name;

    let welcomeMessage = `👋 Привет, ${firstName}!\n\n`;
    welcomeMessage += `🎮 Я бот для регистрации игроков Mobile Legends.\n\n`;
    welcomeMessage += `📋 Доступные команды:\n`;
    welcomeMessage += `${CONFIG.CONFIRM_COMMAND} - Заполнить анкету\n`;
    welcomeMessage += `@username - Посмотреть анкету игрока\n`;
    welcomeMessage += `/top - Топ 10 игроков\n`;

    if (isAdmin(msg.from.id)) {
        welcomeMessage += `\n🔧 Админ-команды (только в ЛС):\n`;
        welcomeMessage += `/edit @username - Редактировать анкету\n`;
        welcomeMessage += `/delete @username - Удалить анкету`;
    }

    bot.sendMessage(msg.chat.id, welcomeMessage, {
        message_thread_id: msg.message_thread_id
    });
});

bot.onText(new RegExp(CONFIG.ADMIN_SETUP), async (msg) => {
    const userId = msg.from.id;

    if (!isAdmin(userId)) {
        return;
    }
    await bot.deleteMessage(msg.chat.id, msg.message_id)

    if (msg?.message_thread_id) {
        bot.sendMessage(msg.chat.id, "✅ Определен chat_id: " + msg.chat.id + "\n\n✅ Определен thread_id: " + msg.message_thread_id, {
            message_thread_id: msg.message_thread_id,
            reply_markup: {
                inline_keyboard: [
                    [{text: "❌ Удалить это сообщение", callback_data: "delete_message"}]
                ]
            }
        });
    } else {
        bot.sendMessage(msg.chat.id, "✅ Определен chat_id:" + msg.chat.id, {
            reply_markup: {
                inline_keyboard: [
                    [{text: "❌ Удалить это сообщение", callback_data: "delete_message"}]
                ]
            }
        })
    }
})

bot.onText(/\/start (.+)/, (msg, match) => {
    const payload = match[1]; // "anketa"
    if (msg.chat.type !== 'private') return;

    bot.sendMessage(msg.chat.id, '➡️ Вам нужно заполнить анкету, нажав кнопку ниже:', {
        reply_markup: {
            keyboard: [[
                { text: '📝 Заполнить анкету', web_app: { url: CONFIG.MINI_APP_URL } }
            ]],
            resize_keyboard: true
        }
    })
});

// Команда регистрации (настраивается через CONFIG.CONFIRM_COMMAND)
bot.onText(new RegExp(CONFIG.CONFIRM_COMMAND), async (msg) => {
    if (!isAllowedThread(msg)) return;

    const userId = msg.from.id;

    try {
        // Проверяем, есть ли уже запись
        const player = db.prepare('SELECT * FROM players WHERE user_id = ?').get(userId);

        if (player) {
            const message = `✅ Вы уже зарегистрированы!\n\n` +
                `🎮 Ник: ${player.nickname}\n` +
                `🏆 Текущий ранг: ${getRankName(player.current_rank, player.current_stars)}\n` +
                `📅 Дата регистрации: ${formatDate(player.created_at)}\n\n` +
                `Если хотите изменить данные, обратитесь к администратору.`;

            bot.sendMessage(msg.chat.id, message, {
                message_thread_id: msg.message_thread_id
            });
        } else {
            // Предлагаем заполнить анкету
            const me = await bot.getMe()
            const link = `https://t.me/${me.username}?start=anketa`;
            bot.sendMessage(msg.chat.id, '📝 Заполните анкету для регистрации:', {
                message_thread_id: msg.message_thread_id,
                reply_markup: {
                    inline_keyboard: [[
                        { text: '📝 Заполнить анкету', url: link }
                    ]]
                }
            }).then(data => {
                handler.push({user_id: msg.from.id, message_id: data.message_id})
            });
        }
    } catch (error) {
        console.error('Ошибка при проверке регистрации:', error);
        bot.sendMessage(msg.chat.id, '❌ Произошла ошибка. Попробуйте позже.', {
            message_thread_id: msg.message_thread_id
        });
    }
});

// Команда /top
bot.onText(/\/top/, async (msg) => {
    if (!isAllowedThread(msg)) return;

    try {
        const userId = msg.from.id;

        // Получаем всех игроков и сортируем по рангу
        const allPlayers = db.prepare('SELECT * FROM players').all();

        if (allPlayers.length === 0) {
            bot.sendMessage(msg.chat.id, '📊 Пока нет зарегистрированных игроков.', {
                message_thread_id: msg.message_thread_id
            });
            return;
        }

        // Сортируем по рангу
        allPlayers.sort((a, b) => {
            const rankA = getRankValue(a.current_rank, a.current_stars);
            const rankB = getRankValue(b.current_rank, b.current_stars);
            return rankB - rankA;
        });

        // Топ 10
        const top10 = allPlayers.slice(0, 10);

        let message = '🏆 ТОП 10 ИГРОКОВ 🏆\n\n';

        top10.forEach((player, index) => {
            const position = index + 1;
            const emoji = position === 1 ? '🥇' : position === 2 ? '🥈' : position === 3 ? '🥉' : `${position}.`;
            const username = player.username ? player.username : player.first_name;
            const rank = getRankName(player.current_rank, player.current_stars);

            message += `${emoji} ${username} | ${player.nickname} | ${rank}\n`;
        });

        // Находим место текущего пользователя
        const userIndex = allPlayers.findIndex(p => p.user_id === userId);

        if (userIndex !== -1) {
            const userPosition = userIndex + 1;
            message += `\n📍 Ваше место: ${userPosition}`;
        } else {
            message += `\n\n❗ Вы еще не зарегистрированы. Используйте ${CONFIG.CONFIRM_COMMAND}`;
        }

        bot.sendMessage(msg.chat.id, message, {
            message_thread_id: msg.message_thread_id
        });

    } catch (error) {
        console.error('Ошибка при получении топа:', error);
        bot.sendMessage(msg.chat.id, '❌ Произошла ошибка при получении топа.', {
            message_thread_id: msg.message_thread_id
        });
    }
});

// Команда /edit (только для админов, только в ЛС)
bot.onText(/\/edit\s+@?(\w+)/, async (msg, match) => {
    const userId = msg.from.id;
    const targetUsername = match[1];

    // Проверка прав администратора
    if (!isAdmin(userId)) {
        return;
    }

    // Проверка, что команда используется в ЛС
    if (msg.chat.type !== 'private') {
        bot.sendMessage(msg.chat.id, '🔒 Эта команда доступна только в личных сообщениях с ботом в целях безопасности.', {
            message_thread_id: msg.message_thread_id
        });
        return;
    }

    try {
        // Ищем пользователя по username
        const player = db.prepare('SELECT * FROM players WHERE username = ?').get(targetUsername);

        if (!player) {
            bot.sendMessage(msg.chat.id, `❌ Игрок @${targetUsername} не найден в базе данных.`);
            return;
        }

        // Отправляем кнопку для редактирования
        bot.sendMessage(msg.chat.id,
            `✏️ Редактирование анкеты игрока @${targetUsername}\n\n` +
            `🎮 Ник: ${player.nickname}\n` +
            `🏆 Текущий ранг: ${getRankName(player.current_rank, player.current_stars)}`,
            {
                reply_markup: {
                    keyboard: [[
                        {
                            text: '✏️ Редактировать анкету',
                            web_app: { url: `${CONFIG.MINI_APP_URL}?edit=${player.user_id}&username=${targetUsername}` }
                        }
                    ]]
                }
            }
        );

    } catch (error) {
        console.error('Ошибка при редактировании:', error);
        bot.sendMessage(msg.chat.id, '❌ Произошла ошибка при редактировании.');
    }
});

// Команда /delete (только для админов, только в ЛС)
bot.onText(/\/delete\s+@?(\w+)/, async (msg, match) => {
    const userId = msg.from.id;
    const targetUsername = match[1];

    // Проверка прав администратора
    if (!isAdmin(userId)) {
        return;
    }

    // Проверка, что команда используется в ЛС
    if (msg.chat.type !== 'private') {
        bot.sendMessage(msg.chat.id, '🔒 Эта команда доступна только в личных сообщениях с ботом в целях безопасности.', {
            message_thread_id: msg.message_thread_id
        });
        return;
    }

    try {
        // Ищем пользователя по username
        const player = db.prepare('SELECT * FROM players WHERE username = ?').get(targetUsername);

        if (!player) {
            bot.sendMessage(msg.chat.id, `❌ Игрок @${targetUsername} не найден в базе данных.`);
            return;
        }

        // Отправляем подтверждение
        bot.sendMessage(msg.chat.id,
            `⚠️ Вы уверены, что хотите удалить анкету игрока @${targetUsername}?\n\n` +
            `🎮 Ник: ${player.nickname}\n` +
            `🏆 Текущий ранг: ${getRankName(player.current_rank, player.current_stars)}`,
            {
                reply_markup: {
                    inline_keyboard: [
                        [
                            { text: '✅ Да, удалить', callback_data: `delete_confirm_${player.user_id}` },
                            { text: '❌ Отмена', callback_data: 'delete_cancel' }
                        ]
                    ]
                }
            }
        );

    } catch (error) {
        console.error('Ошибка при удалении:', error);
        bot.sendMessage(msg.chat.id, '❌ Произошла ошибка при удалении.');
    }
});

// Обработка callback для удаления
bot.on('callback_query', async (query) => {
    const data = query.data;
    const userId = query.from.id;

    if (!isAdmin(userId)) {
        bot.answerCallbackQuery(query.id, { text: '❌ Нет доступа' });
        return;
    }

    if (data.startsWith('delete_confirm_')) {
        const targetUserId = parseInt(data.replace('delete_confirm_', ''));

        try {
            const player = db.prepare('SELECT username, nickname FROM players WHERE user_id = ?').get(targetUserId);

            db.prepare('DELETE FROM players WHERE user_id = ?').run(targetUserId);

            bot.editMessageText(
                `✅ Анкета игрока @${player.username} (${player.nickname}) успешно удалена.`,
                {
                    chat_id: query.message.chat.id,
                    message_id: query.message.message_id
                }
            );

            bot.answerCallbackQuery(query.id, { text: '✅ Анкета удалена' });

        } catch (error) {
            console.error('Ошибка при удалении:', error);
            bot.answerCallbackQuery(query.id, { text: '❌ Ошибка при удалении' });
        }

    } else if (data === 'delete_cancel') {
        bot.deleteMessage(query.message.chat.id, query.message.message_id);
        bot.answerCallbackQuery(query.id, { text: '❌ Отменено' });
    } else if (data === "delete_message") {
        bot.deleteMessage(query.message.chat.id, query.message.message_id);
        bot.answerCallbackQuery(query.id, { text: '❌ Удалено' });
    }
});

// Обработка упоминания пользователя (@username)
bot.on('message', async (msg) => {
    if (!isAllowedThread(msg)) return;
    if (!msg.text) return;

    // Пропускаем команды
    if (msg.text.startsWith('/')) return;

    // Проверяем, есть ли упоминание пользователя
    const username = extractUsername(msg.text);

    if (username && msg.text.trim() === `@${username}`) {
        try {
            const player = db.prepare('SELECT * FROM players WHERE username = ?').get(username);

            if (!player) {
                bot.sendMessage(msg.chat.id, `❌ Игрок @${username} не найден в базе данных.`, {
                    message_thread_id: msg.message_thread_id
                });
                return;
            }

            // Формируем анкету
            let anketa = `📋 АНКЕТА ИГРОКА @${username}\n\n`;
            anketa += `🎮 Игровой ник: ${player.nickname}\n`;
            anketa += `📊 Винрейт сезона: ${player.winrate_season}%\n`;
            anketa += `📈 Общий винрейт: ${player.winrate_total}%\n`;
            anketa += `🏆 Текущий ранг: ${getRankName(player.current_rank, player.current_stars)}\n`;
            anketa += `⭐ Максимальный ранг: ${getRankName(player.max_rank, player.max_stars)}\n`;
            anketa += `🎯 Роли: ${getLaneNames(player.lanes)}\n`;
            anketa += `\n📅 Дата заполнения: ${formatDate(player.created_at)}`;

            if (player.updated_at !== player.created_at) {
                anketa += `\n🔄 Обновлено: ${formatDate(player.updated_at)}`;
            }

            bot.sendMessage(msg.chat.id, anketa, {
                message_thread_id: msg.message_thread_id
            });

        } catch (error) {
            console.error('Ошибка при получении анкеты:', error);
            bot.sendMessage(msg.chat.id, '❌ Произошла ошибка при получении анкеты.', {
                message_thread_id: msg.message_thread_id
            });
        }
    }
});

// ============================================
// ОБРАБОТКА ДАННЫХ ИЗ MINI APP
// ============================================

bot.on('web_app_data', async (msg) => {
    const userId = msg.from.id;
    const username = msg.from.username || null;
    const firstName = msg.from.first_name || '';
    const lastName = msg.from.last_name || '';

    try {
        const data = JSON.parse(msg.web_app_data.data);
        const action = data.action;
        const formData = data.data;

        const handler_find = handler.find(data => data.user_id === userId)

        if (action === 'create') {
            // Создание новой записи
            const stmt = db.prepare(`
                INSERT INTO players (
                    user_id, username, first_name, last_name,
                    nickname, winrate_season, winrate_total,
                    current_rank, current_stars, max_rank, max_stars, lanes
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            `);

            stmt.run(
                userId,
                username,
                firstName,
                lastName,
                formData.nickname,
                formData.winrateSeason,
                formData.winrateTotal,
                formData.currentRank,
                formData.currentStars,
                formData.maxRank,
                formData.maxStars,
                JSON.stringify(formData.lanes)
            );

            // Отправляем сообщение об успехе в thread
            let successMessage = `✅ Регистрация успешна!\n\n`;
            successMessage += `🎮 Игрок: ${firstName}${username ? ' (@' + username + ')' : ''}\n`;
            successMessage += `🏆 Ник: ${formData.nickname}\n`;
            successMessage += `📊 Текущий ранг: ${getRankName(formData.currentRank, formData.currentStars)}\n`;
            successMessage += `🎯 Роли: ${formData.lanes.map(l => l.toUpperCase()).join(', ')}`;

            bot.sendMessage(userId, successMessage, {
                reply_markup: {
                    remove_keyboard: true
                }
            });

            if (handler_find) {
                bot.editMessageText(successMessage, {
                    message_thread_id: CONFIG.TARGET_THREAD_ID,
                    message_id: handler_find.message_id,
                    chat_id: CONFIG.TARGET_CHAT_ID,
                    reply_markup: {
                        keyboard: []
                    },
                });
                handler = handler.filter(data => data.chat_id !== userId)
            }

        } else if (action === 'update') {
            // Обновление существующей записи
            const editUserId = parseInt(data.editId);

            // Проверка прав (только админ может редактировать)
            if (!isAdmin(userId)) {
                bot.sendMessage(msg.chat.id, '❌ У вас нет прав для редактирования анкет.');
                return;
            }

            const stmt = db.prepare(`
                UPDATE players SET
                    nickname = ?,
                    winrate_season = ?,
                    winrate_total = ?,
                    current_rank = ?,
                    current_stars = ?,
                    max_rank = ?,
                    max_stars = ?,
                    lanes = ?,
                    updated_at = CURRENT_TIMESTAMP
                WHERE user_id = ?
            `);

            stmt.run(
                formData.nickname,
                formData.winrateSeason,
                formData.winrateTotal,
                formData.currentRank,
                formData.currentStars,
                formData.maxRank,
                formData.maxStars,
                JSON.stringify(formData.lanes),
                editUserId
            );

            const player = db.prepare('SELECT username FROM players WHERE user_id = ?').get(editUserId);

            bot.sendMessage(msg.chat.id,
                `✅ Анкета игрока @${player.username} успешно обновлена!\n\n` +
                `🎮 Ник: ${formData.nickname}\n` +
                `🏆 Текущий ранг: ${getRankName(formData.currentRank, formData.currentStars)}`, {
                reply_markup: {
                    remove_keyboard: true
                }
                }
            );
        }

    } catch (error) {
        console.error('Ошибка при обработке данных из Mini App:', error);
        bot.sendMessage(msg.chat.id, '❌ Произошла ошибка при обработке данных.');
    }
});

// ============================================
// ОБРАБОТКА ОШИБОК
// ============================================

bot.on('polling_error', (error) => {
    console.error('Polling error:', error);
});

process.on('SIGINT', () => {
    console.log('\n👋 Остановка бота...');
    db.close();
    process.exit();
});