import { createRoot } from 'react-dom/client'
import { Landing, RoomRoute, RouteMessage } from './lobby'
import './table.css'

function pageFor(path: string) {
  if (path === '/') return <Landing />
  const match = /^\/room\/([^/]+)\/?$/.exec(path)
  if (match) {
    try {
      const code = decodeURIComponent(match[1])
      return <RoomRoute code={code} key={code} />
    } catch {
      return <RouteMessage message="Некорректная ссылка приглашения" />
    }
  }
  return <RouteMessage message="Страница не найдена" />
}

createRoot(document.getElementById('root')!).render(<div className="shell">
  <header className="site-header">
    <a href="/" className="brand"><span className="brand-mark" aria-hidden="true">♠</span>Карточная</a>
    <span className="header-note">Игры для друзей</span>
  </header>
  {pageFor(window.location.pathname)}
</div>)
