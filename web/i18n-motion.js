(() => {
  const dictionary = {
    en: {
      'Никнейм (напр. DrNykterstein)': 'Username (e.g. DrNykterstein)',
      'Найти': 'Find',
      'Лаборатория': 'Lab',
      'Создать партию или расставить FEN': 'Create a game or set up a FEN',
      'Быстро': 'Quick',
      'Стандартно': 'Standard',
      'Глубоко': 'Deep',
      'ПАРТИИ ИГРОКА': 'PLAYER GAMES',
      'ВВЕДИТЕ НИКНЕЙМ ИЛИ PGN': 'ENTER USERNAME OR PGN',
      'ОБЗОР ПАРТИИ': 'GAME REVIEW',
      'Анализировать': 'Analyze',
      'Стоп': 'Stop',
      'Белые': 'White',
      'Чёрные': 'Black',
      'ВСТАВИТЬ PGN ПАРТИИ': 'IMPORT GAME PGN',
      'Закрыть': 'Close',
      'Загрузить и анализировать': 'Load & analyze',
      '<Пример партии>': '<Demo game>',
      'Вставить PGN': 'Paste PGN',
      'Перевернуть': 'Flip',
      'Видео': 'Video',
      'Скопировано': 'Copied',
      'В начало (Home)': 'Start (Home)',
      'Назад': 'Back',
      'Вперёд': 'Next',
      'В конец (End)': 'End',
      'Скопировать PGN партии': 'Copy game PGN',
      'Скачать PNG текущей позиции': 'Save position PNG',
      'Записать видео партии (WebM)': 'Record game video (WebM)',
      'Перевернуть доску (F)': 'Flip board (F)',
      'Платформа': 'Platform',
      'Язык': 'Language',
      'Режим анализа': 'Analysis mode',
      'Выберите партию, загрузите PGN или откройте пример для разбора ходов, точности и ошибок в Stockfish 19 Full NNUE.':
        'Pick a game, paste PGN, or load the demo game for Stockfish 19 Full NNUE classification and accuracy.',
      'Начальная позиция. Выберите ход в списке или на графике.':
        'Starting position. Pick a move in the table or evaluation graph.',
      'Загрузка...': 'Loading...',
      'Партии не найдены': 'No games found',
      'Ошибка загрузки': 'Loading error',
      'Анализ Stockfish 19...': 'Analyzing Stockfish 19...',
      'Теория': 'Book',
      'Неточность': 'Inaccuracy',
      'Ошибка': 'Mistake',
      'Упущение': 'Miss',
      'Зевок': 'Blunder',
      'Блестящий': 'Brilliant',
      'Замечательный': 'Great',
      'Лучший': 'Best',
      'Отличный': 'Excellent',
      'Хороший': 'Good',
    },
  };

  const ATTR_KEYS = {
    placeholder: 'ruPlaceholder',
    title: 'ruTitle',
    'aria-label': 'ruAriaLabel',
  };

  const DYNAMIC_IDS = new Set([
    'gamesStatus',
    'topName',
    'bottomName',
    'topRating',
    'bottomRating',
    'gameMetaTop',
    'progressNums',
    'evalTop',
    'evalBottom',
    'accWhite',
    'accBlack',
    'reviewEmptyText',
  ]);

  function translateString(text, lang) {
    if (!text) return text;
    if (lang === 'ru') {
      if (text === 'ENTER USERNAME OR PGN') return 'ВВЕДИТЕ НИКНЕЙМ ИЛИ PGN';
      if (text === 'Loading...') return 'Загрузка...';
      if (text === 'No games found') return 'Партии не найдены';
      return text;
    }
    let out = text;
    for (const [ru, en] of Object.entries(dictionary.en)) {
      out = out.split(ru).join(en);
    }
    return out
      .replace(/Найдено:\s*(\d+)/g, 'Found: $1')
      .replace(/Видео\s*(\d+)\/(\d+)/g, 'Video $1/$2');
  }

  function applyTranslation(lang) {
    const targetLang = lang || document.getElementById('langSelect')?.value || 'ru';
    document.querySelectorAll('body *').forEach((node) => {
      if (!node.dataset) return;
      if (node.children.length === 0 && node.textContent.trim()) {
        if (DYNAMIC_IDS.has(node.id)) {
          const translated = translateString(node.textContent, targetLang);
          if (node.textContent !== translated) node.textContent = translated;
        } else {
          if (node.dataset.ruText === undefined) node.dataset.ruText = node.textContent;
          const translated = translateString(node.dataset.ruText, targetLang);
          if (node.textContent !== translated) node.textContent = translated;
        }
      }
      for (const [attr, dataKey] of Object.entries(ATTR_KEYS)) {
        if (!node.hasAttribute(attr)) continue;
        if (node.dataset[dataKey] === undefined) node.dataset[dataKey] = node.getAttribute(attr);
        const translatedAttr = translateString(node.dataset[dataKey], targetLang);
        if (node.getAttribute(attr) !== translatedAttr) node.setAttribute(attr, translatedAttr);
      }
    });
    document.documentElement.lang = targetLang;
  }

  window.__chessReviewTranslate = applyTranslation;

  document.addEventListener('DOMContentLoaded', () => {
    const select = document.getElementById('langSelect');
    if (!select) return;
    applyTranslation(select.value);
    select.addEventListener('change', () => applyTranslation(select.value));
  });
})();
