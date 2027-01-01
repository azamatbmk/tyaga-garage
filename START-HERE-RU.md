# ТЯГА — быстрый запуск

В PowerShell откройте папку проекта. Для локальной демонстрации выполните

```powershell
npm ci
npm ci --prefix backend
npm ci --prefix frontend
$env:GARAGE_PERSIST = "0"
npm run dev
```

Откройте [ТЯГУ](http://localhost:3000). Тестовый диспетчер — `u-senior-dispatcher`, пароль — `tyaga-demo`. Остановите серверы сочетанием Ctrl+C. Данные в этом режиме существуют до остановки API.

[Требования к Node.js, настройка PostgreSQL, рабочий запуск и тесты](README.md).
