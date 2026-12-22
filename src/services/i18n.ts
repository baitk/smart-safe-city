// i18n Localization Engine: Russian (default), Kyrgyz, English

export type Language = 'ru' | 'ky' | 'en';

export const translations = {
  ru: {
    systemTitle: 'Безопасный город',
    systemSubtitle: 'Единая цифровая платформа мониторинга и безопасности',
    demoModeBadge: 'Демо-данные',
    statusNormal: 'Все системы в норме',
    nav: {
      dashboard: 'Главная панель',
      map: 'Интерактивная карта',
      incidents: 'Инциденты и ЧС',
      cameras: 'Видеонаблюдение',
      sensors: 'IoT Датчики',
      traffic: 'Дорожная обстановка',
      lighting: 'Умное освещение',
      ai: 'ИИ Аналитика',
      emergency: 'Службы реагирования',
      citizens: 'Портал граждан',
      notifications: 'Уведомления',
      reports: 'Отчеты и аналитика',
      users: 'Пользователи и роли',
      settings: 'Настройки и интеграции',
    },
    actions: {
      create: 'Создать',
      save: 'Сохранить',
      cancel: 'Отмена',
      edit: 'Редактировать',
      delete: 'Удалить',
      exportCsv: 'Экспорт в CSV',
      print: 'Печать отчета',
      filter: 'Фильтр',
      search: 'Поиск...',
      assign: 'Назначить',
      close: 'Закрыть',
      resolve: 'Решить',
      details: 'Подробнее',
      refresh: 'Обновить',
      resetData: 'Сбросить демо-данные',
    },
    metrics: {
      activeIncidents: 'Активных инцидентов',
      criticalAlerts: 'Критических тревог',
      camerasOnline: 'Камер онлайн',
      sensorsTotal: 'IoT датчиков',
      trafficIndex: 'Индекс пробок',
      lightingEfficiency: 'Эффективность освещения',
      avgReactionTime: 'Ср. время реакции',
      citizenCalls: 'Обращений за сутки',
    },
    severity: {
      critical: 'Критический',
      high: 'Высокий',
      medium: 'Средний',
      low: 'Низкий',
    },
    roles: {
      admin: 'Администратор',
      dispatcher: 'Диспетчер',
      operator: 'Оператор',
      analyst: 'Аналитик',
      citizen: 'Гражданин',
    }
  },
  ky: {
    systemTitle: 'Коопсуз шаар',
    systemSubtitle: 'Шаардык коопсуздуктун жана мониторингдин бирдиктүү санариптик платформасы',
    demoModeBadge: 'Демо-маалыматтар',
    statusNormal: 'Бардык системалар калыпта',
    nav: {
      dashboard: 'Башкы панель',
      map: 'Интерактивдүү карта',
      incidents: 'Окуялар жана ӨК',
      cameras: 'Видеокөзөмөл',
      sensors: 'IoT Сенсорлор',
      traffic: 'Жол кыймылы',
      lighting: 'Акылдуу жарыктандыруу',
      ai: 'ЖИ Аналитикасы',
      emergency: 'Ыкчам кызматтар',
      citizens: 'Жарандардын порталы',
      notifications: 'Билдирүүлөр',
      reports: 'Отчеттор жана талдоо',
      users: 'Колдонуучулар жана ролдор',
      settings: 'Жөндөөлөр жана интеграция',
    },
    actions: {
      create: 'Түзүү',
      save: 'Сактоо',
      cancel: 'Жокко чыгаруу',
      edit: 'Өзгөртүү',
      delete: 'Өчүрүү',
      exportCsv: 'CSV форматына экспорт',
      print: 'Басып чыгаруу',
      filter: 'Чыпкалоо',
      search: 'Издөө...',
      assign: 'Дайындоо',
      close: 'Жабуу',
      resolve: 'Чечүү',
      details: 'Толугураак',
      refresh: 'Жаңылоо',
      resetData: 'Демо маалыматтарды баштапкы абалга кайтаруу',
    },
    metrics: {
      activeIncidents: 'Активдүү окуялар',
      criticalAlerts: 'Критикалык коңгуроолор',
      camerasOnline: 'Онлайн камералар',
      sensorsTotal: 'IoT сенсорлор',
      trafficIndex: 'Тыгын индекси',
      lightingEfficiency: 'Жарыктандыруу натыйжалуулугу',
      avgReactionTime: 'Орточо аракет убактысы',
      citizenCalls: 'Сутка ичиндеги кайрылуулар',
    },
    severity: {
      critical: 'Критикалык',
      high: 'Жогорку',
      medium: 'Орточо',
      low: 'Төмөн',
    },
    roles: {
      admin: 'Администратор',
      dispatcher: 'Диспетчер',
      operator: 'Оператор',
      analyst: 'Аналитик',
      citizen: 'Жаран',
    }
  },
  en: {
    systemTitle: 'Smart Safe City',
    systemSubtitle: 'Unified Digital Platform for Situation Monitoring and Safety',
    demoModeBadge: 'Demo Data',
    statusNormal: 'All systems operational',
    nav: {
      dashboard: 'Dashboard',
      map: 'Interactive Map',
      incidents: 'Incidents & CAD',
      cameras: 'Surveillance Video',
      sensors: 'IoT Sensors',
      traffic: 'Traffic & Transit',
      lighting: 'Smart Lighting',
      ai: 'AI Intelligence',
      emergency: 'Emergency Units',
      citizens: 'Citizen Portal',
      notifications: 'Notifications',
      reports: 'Reports & Analytics',
      users: 'Users & Roles',
      settings: 'Settings & Integrations',
    },
    actions: {
      create: 'Create',
      save: 'Save',
      cancel: 'Cancel',
      edit: 'Edit',
      delete: 'Delete',
      exportCsv: 'Export to CSV',
      print: 'Print Report',
      filter: 'Filter',
      search: 'Search...',
      assign: 'Assign',
      close: 'Close',
      resolve: 'Resolve',
      details: 'Details',
      refresh: 'Refresh',
      resetData: 'Reset Demo Data',
    },
    metrics: {
      activeIncidents: 'Active Incidents',
      criticalAlerts: 'Critical Alerts',
      camerasOnline: 'Cameras Online',
      sensorsTotal: 'IoT Sensors',
      trafficIndex: 'Traffic Index',
      lightingEfficiency: 'Lighting Efficiency',
      avgReactionTime: 'Avg Reaction Time',
      citizenCalls: '24h Citizen Calls',
    },
    severity: {
      critical: 'Critical',
      high: 'High',
      medium: 'Medium',
      low: 'Low',
    },
    roles: {
      admin: 'Administrator',
      dispatcher: 'Dispatcher',
      operator: 'Operator',
      analyst: 'Analyst',
      citizen: 'Citizen',
    }
  }
};

export function t(lang: Language, path: string): string {
  const parts = path.split('.');
  let current: any = translations[lang] || translations.ru;
  for (const part of parts) {
    if (current && typeof current === 'object' && part in current) {
      current = current[part];
    } else {
      return path;
    }
  }
  return typeof current === 'string' ? current : path;
}
