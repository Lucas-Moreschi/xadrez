import { lazy, StrictMode, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { HashRouter, Route, Routes } from 'react-router-dom';
import { registerSW } from 'virtual:pwa-register';
import './styles/app.css';
import './styles/sala.css';
import './styles/cartas.css';
import { Rescue } from './components/Rescue';
import { Shell } from './components/Shell';
import { AnalysisBoard } from './pages/AnalysisBoard';
import { GameViewer } from './pages/GameViewer';
import { Games } from './pages/Games';
import { Play } from './pages/Play';
import { Settings } from './pages/Settings';
import { startAutoSync } from './account/sync';
import { SettingsProvider } from './storage/settings';

// As áreas grandes (lições, treinos) só são baixadas quando o usuário entra nelas.
const Learn = lazy(() => import('./pages/Learn'));
const Lesson = lazy(() => import('./pages/Lesson'));
const Placement = lazy(() => import('./pages/Placement'));
const Train = lazy(() => import('./pages/Train'));
const Puzzles = lazy(() => import('./pages/Puzzles'));
const PuzzleRush = lazy(() => import('./pages/PuzzleRush'));
const Mistakes = lazy(() => import('./pages/Mistakes'));
const Endgames = lazy(() => import('./pages/Endgames'));
const Positions = lazy(() => import('./pages/Positions'));
const Openings = lazy(() => import('./pages/Openings'));
const Vision = lazy(() => import('./pages/Vision'));
const Calculation = lazy(() => import('./pages/Calculation'));
const GuessMove = lazy(() => import('./pages/GuessMove'));
const Account = lazy(() => import('./pages/Account'));
const Onboarding = lazy(() => import('./pages/Onboarding'));
const Home = lazy(() => import('./pages/Home'));
const Profile = lazy(() => import('./pages/Profile'));
const Evolve = lazy(() => import('./pages/Evolve'));

// Instala o service worker: é ele que deixa o app abrir e jogar sem internet.
registerSW({ immediate: true });

// Com conta, o progresso vai e volta do servidor sozinho.
startAutoSync();

// HashRouter (endereços com #) funciona em qualquer hospedagem estática, sem configurar redirecionamento.
// Sem HTTPS o navegador não deixa entrar na conta nem instalar o app.
if (window.location.protocol === 'http:' && !/^(localhost|127\.0\.0\.1|\[::1\]|.*\.localhost)$/.test(window.location.hostname) && window.location.port === '') {
  window.location.replace(window.location.href.replace(/^http:/, 'https:'));
}

// Saiu versão nova com o app aberto: a tela pedida não existe mais com o nome antigo. Recarrega uma vez, em vez de mostrar nada.
window.addEventListener('vite:preloadError', (event) => {
  const last = Number(sessionStorage.getItem('xadrez.recarga') ?? 0);
  if (Date.now() - last < 30_000) return;
  event.preventDefault();
  sessionStorage.setItem('xadrez.recarga', String(Date.now()));
  window.location.reload();
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <SettingsProvider>
      <HashRouter>
        <Shell>
          <Rescue>
          <Suspense fallback={null}>
          <Routes>
            <Route path="/" element={<Home />} />
            <Route path="/bem-vindo" element={<Onboarding />} />
            <Route path="/evoluir" element={<Evolve />} />
            <Route path="/perfil" element={<Profile />} />
            <Route path="/conta" element={<Account />} />
            <Route path="/treinar/erros" element={<Mistakes />} />
            <Route path="/treinar/finais" element={<Endgames />} />
            <Route path="/treinar/finais/:id" element={<Endgames />} />
            <Route path="/treinar/posicoes" element={<Positions />} />
            <Route path="/treinar/posicoes/:id" element={<Positions />} />
            <Route path="/treinar/aberturas" element={<Openings />} />
            <Route path="/treinar/aberturas/:id" element={<Openings />} />
            <Route path="/treinar/visao" element={<Vision />} />
            <Route path="/treinar/calculo" element={<Calculation />} />
            <Route path="/treinar/adivinhe" element={<GuessMove />} />
            <Route path="/treinar/adivinhe/:id" element={<GuessMove />} />
            <Route path="/aprender" element={<Learn />} />
            <Route path="/aprender/nivelamento" element={<Placement />} />
            <Route path="/aprender/:lessonId" element={<Lesson />} />
            <Route path="/treinar" element={<Train />} />
            <Route path="/treinar/problemas" element={<Puzzles />} />
            <Route path="/treinar/corrida/:minutes" element={<PuzzleRush />} />
            <Route path="/jogar" element={<Play />} />
            <Route path="/analise" element={<AnalysisBoard />} />
            <Route path="/partidas" element={<Games />} />
            <Route path="/partidas/:id" element={<GameViewer />} />
            <Route path="/ajustes" element={<Settings />} />
          </Routes>
          </Suspense>
          </Rescue>
        </Shell>
      </HashRouter>
    </SettingsProvider>
  </StrictMode>,
);
