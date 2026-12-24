import { PositionTrainer } from '../components/PositionTrainer';
import { useI18n } from '../i18n';
import { POSITIONS } from '../train/positions';

/** "Jogue a posição": vantagens para converter e planos para seguir, contra o motor na força máxima. */
export default function PositionsPage() {
  const { t } = useI18n();
  return (
    <PositionTrainer
      title={t('positions.title')}
      help={t('positions.help')}
      path="/treinar/posicoes"
      store="position"
      activity="drills"
      groups={(['convert', 'hold'] as const).map((goal) => ({ title: t(`positions.group.${goal}`), items: POSITIONS.filter((item) => item.goal === goal) }))}
      note={(item) => t(item.fen.split(' ')[1] === 'w' ? 'positions.white' : 'positions.black', { n: item.maxMoves })}
    />
  );
}
