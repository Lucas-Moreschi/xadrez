import { lazy, StrictMode, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { HashRouter, Route, Routes } from 'react-router-dom';
import './styles/app.css';
import './styles/sala.css';
import './styles/cartas.css';
import './styles/celular.css';
import { Loading } from './components/Loading';
import { Rescue } from './components/Rescue';
import { Shell } from './components/Shell';
import { Lost } from './pages/Lost';
import { startAutoSync } from './account/sync';
import { SettingsProvider } from './storage/settings';
import { startUpdates } from './update';

// Cada tela só é baixada quando a pessoa entra nela: a primeira abertura traz só a moldura.
const AnalysisBoard = lazy(() => import('./pages/AnalysisBoard').then((page) => ({ default: page.AnalysisBoard })));
const GameViewer = lazy(() => import('./pages/GameViewer').then((page) => ({ default: page.GameViewer })));
const Games = lazy(() => import('./pages/Games').then((page) => ({ default: page.Games })));
const Play = lazy(() => import('./pages/Play').then((page) => ({ default: page.Play })));
const Settings = lazy(() => import('./pages/Settings').then((page) => ({ default: page.Settings })));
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
const Drill = lazy(() => import('./pages/Drill'));
const GuessMove = lazy(() => import('./pages/GuessMove'));
const Account = lazy(() => import('./pages/Account'));
const Onboarding = lazy(() => import('./pages/Onboarding'));
const Home = lazy(() => import('./pages/Home'));
const Profile = lazy(() => import('./pages/Profile'));
const Evolve = lazy(() => import('./pages/Evolve'));

startUpdates();

// Com conta, o progresso vai e volta do servidor sozinho.
startAutoSync();

// HashRouter (endereços com #) funciona em qualquer hospedagem estática, sem configurar redirecionamento.
// Sem HTTPS o navegador não deixa entrar na conta nem instalar o app.
if (window.location.protocol === 'http:' && !/^(localhost|127\.0\.0\.1|\[::1\]|.*\.localhost)$/.test(window.location.hostname) && window.location.port === '') {
  window.location.replace(window.location.href.replace(/^http:/, 'https:'));
}

// A tela pedida não chegou. Se o servidor responde, é que saiu versão nova e o arquivo mudou de nome: recarrega, uma vez só.
// Sem internet, recarregar só pioraria: fica o aviso com o botão de tentar de novo.
window.addEventListener('vite:preloadError', () => {
  const last = Number(sessionStorage.getItem('xadrez.recarga') ?? 0);
  if (Date.now() - last < 30_000) return;
  fetch('./manifest.webmanifest', { cache: 'no-store' }).then((answer) => {
    if (!answer.ok) return;
    sessionStorage.setItem('xadrez.recarga', String(Date.now()));
    window.location.reload();
  }, () => undefined);
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <SettingsProvider>
      <HashRouter>
        <Shell>
          <Rescue>
          <Suspense fallback={<Loading />}>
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
            <Route path="/treinar/solto" element={<Drill kind="solto" />} />
            <Route path="/treinar/capturar" element={<Drill kind="capturar" />} />
            <Route path="/treinar/ameaca" element={<Drill kind="ameaca" />} />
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
            <Route path="*" element={<Lost />} />
          </Routes>
          </Suspense>
          </Rescue>
        </Shell>
      </HashRouter>
    </SettingsProvider>
  </StrictMode>,
);
